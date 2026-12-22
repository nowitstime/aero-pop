import React, { useEffect, useRef } from 'react';

const REFRESH_MS = 500;

/** Live frame rate, plus the longest single frame since the last refresh so short stutters show up */
export const FpsCounter: React.FC = () => {
  const textRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    let rafId = 0;
    let last = 0;
    let frames = 0;
    let elapsed = 0;
    let slowest = 0;

    const tick = (now: number) => {
      rafId = window.requestAnimationFrame(tick);
      const dt = now - last;
      const isFirst = last === 0;
      last = now;
      // The gap after switching tabs or apps is not a slow frame
      if (isFirst || document.hidden || dt > 1000) return;
      frames += 1;
      elapsed += dt;
      slowest = Math.max(slowest, dt);
      if (elapsed < REFRESH_MS) return;
      // Written straight to the page so measuring never re-renders the game UI
      if (textRef.current) {
        textRef.current.textContent = `${Math.round((frames * 1000) / elapsed)} FPS · slowest ${Math.round(slowest)} ms`;
      }
      frames = 0;
      elapsed = 0;
      slowest = 0;
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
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
