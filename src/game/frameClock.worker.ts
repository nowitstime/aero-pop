import type { FrameClockReply, FrameClockRequest } from './frameClock';

/**
 * Owns the visible canvas and the frame clock on Android Chrome. Every screen refresh it shows the
 * next finished picture and asks the page for the next one.
 */
interface WorkerScope {
  onmessage: ((event: MessageEvent<FrameClockRequest>) => void) | null;
  postMessage(message: FrameClockReply): void;
  requestAnimationFrame(callback: (now: number) => void): number;
}

const scope = self as unknown as WorkerScope;

/** Ticks the page may still be working on; a slow page gets fewer ticks instead of a backlog */
const MAX_PENDING_TICKS = 2;
/** One spare picture evens out small delays on the page; more would only add lag */
const MAX_QUEUED_FRAMES = 2;

let canvas: OffscreenCanvas | null = null;
let output: ImageBitmapRenderingContext | null = null;
const queue: ImageBitmap[] = [];
let running = false;
let scheduled = false;
let pendingTicks = 0;
let refreshes = 0;
let shown = 0;

function schedule(): void {
  if (scheduled || (!running && queue.length === 0)) return;
  scheduled = true;
  scope.requestAnimationFrame(onRefresh);
}

function onRefresh(now: number): void {
  scheduled = false;
  refreshes += 1;
  const bitmap = queue.shift();
  if (bitmap) {
    if (canvas && output) {
      if (canvas.width !== bitmap.width || canvas.height !== bitmap.height) {
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
      }
      output.transferFromImageBitmap(bitmap);
      shown += 1;
    } else {
      bitmap.close();
    }
  }
  if (running && pendingTicks < MAX_PENDING_TICKS) {
    pendingTicks += 1;
    // Workers count time from their own start, so send a time both sides agree on
    scope.postMessage({ type: 'tick', at: performance.timeOrigin + now, refreshes, shown });
  }
  schedule();
}

scope.onmessage = ({ data }) => {
  if (data.type === 'canvas') {
    canvas = data.canvas;
    output = canvas.getContext('bitmaprenderer');
  } else if (data.type === 'frame') {
    if (queue.length >= MAX_QUEUED_FRAMES) queue.shift()?.close();
    queue.push(data.bitmap);
  } else if (data.type === 'tickDone') {
    pendingTicks = Math.max(0, pendingTicks - 1);
  } else {
    running = data.running;
  }
  schedule();
};
