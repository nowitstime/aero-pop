import { createInitialWorld, popBubbleAt, stepWorld, type BubbleWorld, type Rng } from './bubbleEngine';
import { renderBubbleWorld } from './bubbleRenderer';
import type { FrameClock, ScreenCounts } from './frameClock';
import { describeStutters, summarizeRun, type FrameSample, type PerfRun } from './perfReport';
import { createWebglProbe, type WebglProbe } from './webglProbe';

const RECORD_MS = 20_000;
const WARM_UP_MS = 700;
const SCENE_MS = 2500;
/** Slow enough for the sky to stay crowded between taps */
const POP_EVERY_MS = 1200;

export interface PerfSession {
  kind: 'record' | 'test';
  /** Label for the person while it runs */
  getStatus(): string;
}

/** Collects the frames of normal play for a while */
export interface PlayRecording extends PerfSession {
  kind: 'record';
  /** Returns the report once enough has been recorded */
  add(sample: FrameSample, clock: FrameClock): string | null;
}

/** Plays a fixed late-game scene, drawn in different ways, without touching the real game */
export interface SpeedTest extends PerfSession {
  kind: 'test';
  /** Draws the next frame; returns the report after the last scene */
  frame(now: number, clock: FrameClock, dpr: number): string | null;
  dispose(): void;
}

function describeDevice(clock: FrameClock, width: number, height: number, dpr: number, gpuName: string): string {
  const installed = window.matchMedia('(display-mode: standalone)').matches;
  return [
    `Build ${__APP_BUILD_ID__}, clock ${clock.kind}, ${installed ? 'installed app' : 'browser tab'}`,
    `World ${width}x${height}, drawn at ${dpr}x, screen ratio ${window.devicePixelRatio}, cores ${navigator.hardwareConcurrency}`,
    `GPU ${gpuName}`,
    navigator.userAgent,
    'Pairs are median/95th percentile in ms',
  ].join('\n');
}

export function createPlayRecording(world: BubbleWorld, dpr: number): PlayRecording {
  const samples: FrameSample[] = [];
  let startedAt = 0;
  let lastAt = 0;
  let screenStart: ScreenCounts | null = null;
  return {
    kind: 'record',
    getStatus: () =>
      `Recording · ${Math.max(0, Math.ceil((RECORD_MS - (lastAt - startedAt)) / 1000))} s left · keep playing`,
    add(sample, clock) {
      if (samples.length === 0) {
        startedAt = sample.at;
        screenStart = clock.getScreenCounts();
      }
      lastAt = sample.at;
      samples.push(sample);
      if (sample.at - startedAt < RECORD_MS) return null;
      const run: PerfRun = { name: 'Play', samples, screenStart, screenEnd: clock.getScreenCounts() };
      const probe = createWebglProbe();
      const gpuName = probe?.gpuName ?? 'unknown';
      probe?.dispose();
      return [
        'Aero Pop play recording',
        describeDevice(clock, world.width, world.height, dpr, gpuName),
        summarizeRun(run),
        describeStutters(samples),
      ].join('\n');
    },
  };
}

/** Repeatable random numbers, so every phone and every scene gets the same bubbles */
function createSeededRng(seed: number): Rng {
  let state = seed;
  return () => {
    state = (state * 16807) % 2147483647;
    return (state - 1) / 2147483646;
  };
}

interface Scene {
  name: string;
  hideMenus?: boolean;
  draw(ctx: FrameClock, world: BubbleWorld, dpr: number): void;
}

const EFFECT_LAYERS = ['droplets', 'rings', 'cues', 'arcs', 'waves', 'rapidBeams'] as const;

function drawWorld(clock: FrameClock, world: BubbleWorld, dpr: number): void {
  clock.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  renderBubbleWorld(clock.ctx, world, { hoveredBubbleId: null, pointerPos: null, reducedMotion: false });
}

const SCENES: Scene[] = [
  { name: 'Everything', draw: drawWorld },
  { name: 'Menus hidden', hideMenus: true, draw: drawWorld },
  { name: 'No bubbles', draw: (clock, world, dpr) => drawWorld(clock, { ...world, bubbles: [] }, dpr) },
  {
    name: 'No effects',
    draw(clock, world, dpr) {
      const bare = { ...world };
      for (const layer of EFFECT_LAYERS) bare[layer] = [];
      drawWorld(clock, bare, dpr);
    },
  },
  {
    // Same scene squeezed into a quarter of the pixels: tells pixel cost from drawing-call cost
    name: 'Quarter pixels',
    draw(clock, world, dpr) {
      clock.ctx.setTransform(1, 0, 0, 1, 0, 0);
      clock.ctx.clearRect(0, 0, world.width * dpr, world.height * dpr);
      drawWorld(clock, world, dpr / 2);
    },
  },
  {
    name: 'Empty sky',
    draw(clock, world, dpr) {
      clock.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      clock.ctx.clearRect(0, 0, world.width, world.height);
    },
  },
];
const WEBGL_SCENE = 'WebGL sprites';

export function createSpeedTest(width: number, height: number): SpeedTest {
  let rng = createSeededRng(5);
  // About the run Jack reported lag in
  const fullSky = createInitialWorld(
    width,
    height,
    {
      pops: 0,
      totalPopped: 9e7,
      upgrades: { flow: 24, value: 22, fresh: 20, power: 21, rarity: 19, pins: 14, streak: 0, bounty: 0, fever: 0 },
      modes: { rapid: 13, splash: 11, chain: 11 },
      equippedMode: 'chain',
    },
    rng
  );
  // Let the sky fill up before the first scene
  for (let i = 0; i < 1200; i++) stepWorld(fullSky, 1 / 60, rng, false, false);
  let world = fullSky;

  const probe: WebglProbe | null = createWebglProbe();
  const sceneCount = SCENES.length + (probe ? 1 : 0);
  const reports: string[] = [];
  let sceneIndex = 0;
  let sceneStart = 0;
  let lastNow = 0;
  let nextPop = 0;
  let samples: FrameSample[] = [];
  let screenStart: ScreenCounts | null = null;

  const setMenusHidden = (hidden: boolean) => {
    document.body.classList.toggle('perf-hide-menus', hidden);
  };

  return {
    kind: 'test',
    getStatus: () => `Speed test · ${Math.min(sceneIndex + 1, sceneCount)} of ${sceneCount}`,
    frame(now, clock, dpr) {
      const start = performance.now();
      if (sceneStart === 0) {
        sceneStart = now;
        lastNow = now;
        // Every scene replays the same moments, so only the drawing differs
        world = structuredClone(fullSky);
        rng = createSeededRng(9);
        nextPop = now + WARM_UP_MS / 2;
        setMenusHidden(Boolean(SCENES[sceneIndex]?.hideMenus));
      }
      stepWorld(world, (now - lastNow) / 1000, rng, true, false);
      lastNow = now;
      if (now >= nextPop) {
        nextPop = now + POP_EVERY_MS;
        const onScreen = world.bubbles.filter((b) => b.y > 80 && b.y < height - 40);
        const target = onScreen[Math.floor(rng() * onScreen.length)];
        if (target) popBubbleAt(world, target.x, target.y, rng);
      }

      const scene = SCENES[sceneIndex];
      const simDone = performance.now();
      let drawDone: number;
      if (scene || !probe) {
        scene?.draw(clock, world, dpr);
        drawDone = performance.now();
        clock.present();
      } else {
        const bitmap = probe.draw(world, Math.round(width * dpr), Math.round(height * dpr));
        drawDone = performance.now();
        clock.presentBitmap(bitmap);
      }

      if (now - sceneStart >= WARM_UP_MS) {
        if (samples.length === 0) screenStart = clock.getScreenCounts();
        samples.push({
          at: now,
          waitMs: start - now,
          simMs: simDone - start,
          drawMs: drawDone - simDone,
          presentMs: performance.now() - drawDone,
          bubbles: world.bubbles.length,
          droplets: world.droplets.filter((p) => p.active).length,
        });
      }
      if (now - sceneStart < WARM_UP_MS + SCENE_MS) return null;

      reports.push(
        summarizeRun({
          name: scene?.name ?? WEBGL_SCENE,
          samples,
          screenStart,
          screenEnd: clock.getScreenCounts(),
        })
      );
      sceneIndex += 1;
      sceneStart = 0;
      samples = [];
      if (sceneIndex < sceneCount) return null;
      return [
        'Aero Pop speed test',
        describeDevice(clock, width, height, dpr, probe?.gpuName ?? 'no WebGL'),
        ...reports,
      ].join('\n');
    },
    dispose() {
      setMenusHidden(false);
      probe?.dispose();
    },
  };
}
