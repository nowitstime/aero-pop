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
}

export interface PerfRun {
  name: string;
  samples: FrameSample[];
  screenStart: ScreenCounts | null;
  screenEnd: ScreenCounts | null;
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

function getGaps(samples: FrameSample[]): number[] {
  const gaps: number[] = [];
  for (let i = 1; i < samples.length; i++) gaps.push(samples[i].at - samples[i - 1].at);
  return gaps;
}

export function summarizeRun(run: PerfRun): string {
  const { samples, screenStart, screenEnd } = run;
  if (samples.length < 2) return `${run.name}: too few frames`;
  const gaps = getGaps(samples);
  const seconds = (samples[samples.length - 1].at - samples[0].at) / 1000;
  if (seconds <= 0) return `${run.name}: too few frames`;
  const parts = [
    `${run.name}: ${((samples.length - 1) / seconds).toFixed(1)} fps`,
    `gap ${spread(gaps)} max ${ms(Math.max(...gaps))}`,
    `sim ${spread(samples.map((s) => s.simMs))}`,
    `draw ${spread(samples.map((s) => s.drawMs))}`,
    `present ${spread(samples.map((s) => s.presentMs))}`,
    `wait ${spread(samples.map((s) => s.waitMs))}`,
  ];
  const mean = (values: number[]) => Math.round(values.reduce((a, b) => a + b, 0) / values.length);
  parts.push(`${mean(samples.map((s) => s.bubbles))} bubbles, ${mean(samples.map((s) => s.droplets))} droplets`);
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
    ([label, from, to]) => `${label}: ${gaps.filter((g) => g > from && g <= to).length}`
  );
  const start = samples[0]?.at ?? 0;
  const slowest = gaps
    .map((gap, i) => ({ gap, before: samples[i], after: samples[i + 1] }))
    .sort((a, b) => b.gap - a.gap)
    .slice(0, 12)
    .map(
      ({ gap, before, after }) =>
        `  ${((after.at - start) / 1000).toFixed(2)}s gap ${ms(gap)} | frame before: sim ${ms(before.simMs)} draw ${ms(before.drawMs)} present ${ms(before.presentMs)} wait ${ms(before.waitMs)} | bubbles ${before.bubbles} droplets ${before.droplets}`
    );
  return [`Gaps in ms: ${counts.join(', ')}`, 'Slowest:', ...slowest].join('\n');
}
