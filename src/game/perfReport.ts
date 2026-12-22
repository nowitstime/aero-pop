import type { ScreenCounts } from './frameClock';

export interface FrameSample {
  /** Time of the screen refresh this frame was made for */
  at: number;
  /** Wait between that refresh and the start of work */
  waitMs: number;
  simMs: number;
  drawMs: number;
  presentMs: number;
  bubbles: number;
  droplets: number;
  /** First frame after a pause, so the time before it is not a stutter */
  afterPause?: boolean;
  /** Running totals from the clock, null when it cannot know them */
  screen: ScreenCounts | null;
}

export interface PerfRun {
  name: string;
  samples: FrameSample[];
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
}

function ms(value: number): string {
  return value.toFixed(1);
}

/** Median and 95th percentile, "2.1/4.0" */
function spread(values: number[]): string {
  const sorted = [...values].sort((a, b) => a - b);
  return `${ms(percentile(sorted, 0.5))}/${ms(percentile(sorted, 0.95))}`;
}

interface FrameGap {
  ms: number;
  before: FrameSample;
  after: FrameSample;
}

function getGaps(samples: FrameSample[]): FrameGap[] {
  const gaps: FrameGap[] = [];
  for (let i = 1; i < samples.length; i++) {
    if (samples[i].afterPause) continue;
    gaps.push({ ms: samples[i].at - samples[i - 1].at, before: samples[i - 1], after: samples[i] });
  }
  return gaps;
}

function getSeconds(gaps: number[]): number {
  return gaps.reduce((a, b) => a + b, 0) / 1000;
}

const WINDOW_MS = 5000;

/** Play cut into stretches of five seconds, leaving out pauses */
function splitIntoWindows(samples: FrameSample[]): FrameSample[][] {
  const windows: FrameSample[][] = [];
  let current: FrameSample[] = [];
  for (const sample of samples) {
    if (current.length > 0 && (sample.afterPause || sample.at - current[0].at >= WINDOW_MS)) {
      windows.push(current);
      // The new stretch starts where the last one ended, or the gap between them would be lost
      current = sample.afterPause ? [] : [current[current.length - 1]];
    }
    current.push(sample);
  }
  if (current.length > 0) windows.push(current);
  // Too short to give a fair rate
  return windows.filter((w) => w[w.length - 1].at - w[0].at >= 1000);
}

function getWindowFps(window: FrameSample[]): number {
  return ((window.length - 1) * 1000) / (window[window.length - 1].at - window[0].at);
}

/** Frame rate over time, then the details of the worst stretch */
export function describePlay(samples: FrameSample[]): string {
  const windows = splitIntoWindows(samples);
  if (windows.length === 0) return 'Too little play to report on yet';
  const worst = windows.reduce((a, b) => (getWindowFps(b) < getWindowFps(a) ? b : a));
  const rates = windows.map((w) => Math.round(getWindowFps(w)) + (w === worst ? '*' : ''));
  return [
    summarizeRun({ name: 'All', samples }),
    `FPS every 5 s, newest last: ${rates.join(' ')}`,
    summarizeRun({ name: 'Worst 5 s (*)', samples: worst }),
    describeStutters(samples),
  ].join('\n');
}

export function summarizeRun(run: PerfRun): string {
  const { samples } = run;
  if (samples.length < 2) return `${run.name}: too few frames`;
  const gaps = getGaps(samples).map((g) => g.ms);
  const seconds = getSeconds(gaps);
  if (seconds <= 0) return `${run.name}: too few frames`;
  const parts = [
    `${run.name}: ${(gaps.length / seconds).toFixed(1)} fps`,
    `gap ${spread(gaps)} max ${ms(gaps.reduce((a, b) => Math.max(a, b), 0))}`,
    `sim ${spread(samples.map((s) => s.simMs))}`,
    `draw ${spread(samples.map((s) => s.drawMs))}`,
    `present ${spread(samples.map((s) => s.presentMs))}`,
    `wait ${spread(samples.map((s) => s.waitMs))}`,
  ];
  const mean = (values: number[]) => Math.round(values.reduce((a, b) => a + b, 0) / values.length);
  parts.push(`${mean(samples.map((s) => s.bubbles))} bubbles, ${mean(samples.map((s) => s.droplets))} droplets`);
  const screenStart = samples[0].screen;
  const screenEnd = samples[samples.length - 1].screen;
  if (screenStart && screenEnd) {
    const refreshes = screenEnd.refreshes - screenStart.refreshes;
    const shown = screenEnd.shown - screenStart.shown;
    parts.push(`screen ${(refreshes / seconds).toFixed(1)}Hz, shown ${(shown / seconds).toFixed(1)}/s`);
  }
  return parts.join(' | ');
}

/** How many frame gaps fall in each band, then the slowest frames with what was going on */
export function describeStutters(samples: FrameSample[]): string {
  const gaps = getGaps(samples);
  const bands: [string, number, number][] = [
    ['up to 9.5', 0, 9.5],
    ['9.5-13', 9.5, 13],
    ['13-18', 13, 18],
    ['18-27', 18, 27],
    ['27-50', 27, 50],
    ['over 50', 50, Infinity],
  ];
  const counts = bands.map(
    ([label, from, to]) => `${label}: ${gaps.filter((g) => g.ms > from && g.ms <= to).length}`
  );
  const start = samples[0]?.at ?? 0;
  const slowest = [...gaps]
    .sort((a, b) => b.ms - a.ms)
    .slice(0, 12)
    .map(
      ({ ms: gap, before, after }) =>
        `  ${((after.at - start) / 1000).toFixed(2)}s gap ${ms(gap)} | frame before: sim ${ms(before.simMs)} draw ${ms(before.drawMs)} present ${ms(before.presentMs)} wait ${ms(before.waitMs)} | bubbles ${before.bubbles} droplets ${before.droplets}`
    );
  return [`Gaps in ms: ${counts.join(', ')}`, 'Slowest:', ...slowest].join('\n');
}
