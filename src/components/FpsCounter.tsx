import React, { useEffect, useRef } from 'react';
import { getLongestFrameGap, getFramesDrawn } from '../game/frameClock';

const REFRESH_MS = 500;

/** Live rate of the game's own pictures, plus the longest gap between two so short stutters show up */
export const FpsCounter: React.FC = () => {
  const textRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    let lastFrames = getFramesDrawn();
    let lastTime = performance.now();
    getLongestFrameGap();

    const intervalId = window.setInterval(() => {
      const now = performance.now();
      const frames = getFramesDrawn();
      const fps = Math.round(((frames - lastFrames) * 1000) / (now - lastTime));
      const slowest = Math.round(getLongestFrameGap());
      lastFrames = frames;
      lastTime = now;
      // Written straight to the page so measuring never re-renders the game UI
      if (textRef.current) {
        textRef.current.textContent = fps > 0 ? `${fps} FPS · slowest ${slowest} ms` : 'Paused';
      }
    }, REFRESH_MS);
    return () => window.clearInterval(intervalId);
  }, []);

  return (
    <div
      data-testid="fps-counter"
      style={{ marginTop: 'env(safe-area-inset-top, 0px)' }}
      className="pointer-events-none fixed top-[84px] right-4 sm:right-6 sm:top-[66px] z-50 rounded-md bg-[#06304f]/75 px-2 py-1 font-mono text-xs font-semibold text-white tabular-nums"
    >
      <span ref={textRef}>Measuring…</span>
    </div>
  );
};
