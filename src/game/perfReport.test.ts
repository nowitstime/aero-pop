import assert from 'node:assert/strict';
import test from 'node:test';
import { describePlay, type FrameSample } from './perfReport';

function makeFrames(start: number, count: number, gap: number, afterPause: boolean): FrameSample[] {
  return Array.from({ length: count }, (_, i) => ({
    at: start + i * gap,
    waitMs: 1,
    simMs: 0.1,
    drawMs: 1,
    presentMs: 0.2,
    bubbles: 70,
    droplets: 100,
    afterPause: afterPause && i === 0,
    screen: null,
  }));
}

test('the play report finds the slow stretch and ignores time spent paused', () => {
  const report = describePlay([
    ...makeFrames(0, 1000, 8, true),
    ...makeFrames(60_000, 500, 10, true),
  ]);
  assert.match(report, /FPS every 5 s, newest last: 125 125 100\*/);
  assert.match(report, /Worst 5 s \(\*\): 100\.0 fps/);
  assert.match(report, /over 50: 0/);
});
