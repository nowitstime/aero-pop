export type FrameClockRequest =
  | { type: 'canvas'; canvas: OffscreenCanvas }
  | { type: 'frame'; bitmap: ImageBitmap }
  | { type: 'tickDone' }
  | { type: 'run'; running: boolean };

export interface ScreenCounts {
  /** Screen refreshes since the clock started */
  refreshes: number;
  /** Refreshes that had a new picture ready */
  shown: number;
}

export type FrameClockReply = { type: 'tick'; at: number } & ScreenCounts;

export interface FrameClock {
  kind: 'page' | 'worker';
  /** Draw here, then call present() */
  ctx: CanvasRenderingContext2D;
  /** Sets the picture size in device pixels; clears the canvas and resets its state */
  resize(width: number, height: number): void;
  /** Puts what was drawn on screen */
  present(): void;
  /** Puts a finished picture on screen instead of what was drawn in ctx */
  presentBitmap(bitmap: ImageBitmap): void;
  /** Null when the page itself is the clock and cannot know */
  getScreenCounts(): ScreenCounts | null;
  start(): void;
  stop(): void;
  dispose(): void;
}

const PAGE_CLOCK_KEY = 'aero_pop_page_clock';
/** Silent checks in a row, one a second, before the worker clock counts as broken */
const MAX_SILENT_CHECKS = 4;

let framesDrawn = 0;
let lastDrawnAt = 0;
let longestGap = 0;

function countFrame(): void {
  const now = performance.now();
  const gap = now - lastDrawnAt;
  // Longer gaps are pauses or a hidden tab, not slow frames
  if (gap < 1000) longestGap = Math.max(longestGap, gap);
  lastDrawnAt = now;
  framesDrawn += 1;
}

/** Pictures the game has put on screen since it opened */
export function getFramesDrawn(): number {
  return framesDrawn;
}

/** Longest wait between two pictures, in ms, since this was last asked */
export function getLongestFrameGap(): number {
  const gap = longestGap;
  longestGap = 0;
  return gap;
}

/**
 * Chrome on Android holds a page's own frames to 60 a second even on 120 Hz screens, but not those
 * of a worker that owns the canvas. Other browsers have no such limit, so they keep the plain clock.
 * Adding ?clock=worker or ?clock=page to the address forces one for testing.
 */
function wantsWorkerClock(): boolean {
  if (
    typeof Worker === 'undefined' ||
    typeof OffscreenCanvas === 'undefined' ||
    !('transferControlToOffscreen' in HTMLCanvasElement.prototype)
  ) {
    return false;
  }
  const forced = new URLSearchParams(window.location.search).get('clock');
  if (forced === 'worker') return true;
  if (forced === 'page') return false;
  try {
    if (window.sessionStorage.getItem(PAGE_CLOCK_KEY) === '1') return false;
  } catch {
    // Without storage a broken worker clock could not be remembered, so stay on the safe one
    return false;
  }
  return /Android/.test(navigator.userAgent) && /Chrome\//.test(navigator.userAgent);
}

function createPageClock(canvas: HTMLCanvasElement, onFrame: (now: number) => void): FrameClock | null {
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  let rafId = 0;
  const tick = (now: number) => {
    rafId = window.requestAnimationFrame(tick);
    onFrame(now);
  };
  const stop = () => {
    window.cancelAnimationFrame(rafId);
    rafId = 0;
  };
  return {
    kind: 'page',
    ctx,
    resize(width, height) {
      canvas.width = width;
      canvas.height = height;
    },
    present() {
      countFrame();
    },
    presentBitmap(bitmap) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      countFrame();
    },
    getScreenCounts: () => null,
    start() {
      if (rafId === 0) rafId = window.requestAnimationFrame(tick);
    },
    stop,
    dispose: stop,
  };
}

function createWorkerClock(
  canvas: HTMLCanvasElement,
  onFrame: (now: number) => void,
  onBroken: () => void
): FrameClock | null {
  const surface = new OffscreenCanvas(1, 1);
  // Same drawing calls as a page canvas; only the TypeScript types differ
  const ctx = surface.getContext('2d') as unknown as CanvasRenderingContext2D | null;
  if (!ctx) return null;

  let worker: Worker;
  try {
    worker = new Worker(new URL('./frameClock.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    return null;
  }
  const send = (message: FrameClockRequest, transfer: Transferable[] = []) =>
    worker.postMessage(message, transfer);

  let running = false;
  let counts: ScreenCounts = { refreshes: 0, shown: 0 };
  let ticked = false;
  let silentChecks = 0;
  let broken = false;
  const fail = () => {
    if (broken) return;
    broken = true;
    onBroken();
  };

  worker.onmessage = ({ data }: MessageEvent<FrameClockReply>) => {
    ticked = true;
    counts = data;
    try {
      if (running) onFrame(data.at - performance.timeOrigin);
    } finally {
      send({ type: 'tickDone' });
    }
  };
  worker.onerror = fail;

  // A canvas cannot be taken back from a worker, so a clock that never ticks needs a fresh page
  const watchdog = window.setInterval(() => {
    silentChecks = running && !ticked && !document.hidden ? silentChecks + 1 : 0;
    if (silentChecks >= MAX_SILENT_CHECKS) fail();
  }, 1000);

  const offscreen = canvas.transferControlToOffscreen();
  send({ type: 'canvas', canvas: offscreen }, [offscreen]);

  return {
    kind: 'worker',
    ctx,
    resize(width, height) {
      surface.width = width;
      surface.height = height;
    },
    present() {
      countFrame();
      const bitmap = surface.transferToImageBitmap();
      send({ type: 'frame', bitmap }, [bitmap]);
    },
    presentBitmap(bitmap) {
      countFrame();
      send({ type: 'frame', bitmap }, [bitmap]);
    },
    getScreenCounts: () => counts,
    start() {
      if (running) return;
      running = true;
      send({ type: 'run', running });
    },
    stop() {
      if (!running) return;
      running = false;
      send({ type: 'run', running });
    },
    dispose() {
      running = false;
      window.clearInterval(watchdog);
      worker.terminate();
    },
  };
}

/** `beforeReload` runs when the worker clock fails and the page reloads onto the plain clock */
export function createFrameClock(
  canvas: HTMLCanvasElement,
  onFrame: (now: number) => void,
  beforeReload: () => void
): FrameClock | null {
  if (wantsWorkerClock()) {
    const clock = createWorkerClock(canvas, onFrame, () => {
      beforeReload();
      try {
        window.sessionStorage.setItem(PAGE_CLOCK_KEY, '1');
        window.location.reload();
      } catch {
        // Reloading without the note would only fail again
      }
    });
    if (clock) return clock;
  }
  return createPageClock(canvas, onFrame);
}
