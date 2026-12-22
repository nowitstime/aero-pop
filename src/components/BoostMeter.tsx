import React, { useEffect, useRef } from 'react';
import {
  FEVER_METER_FULL,
  getFeverMultiplier,
  getFeverSeconds,
  getStreakMultiplier,
  type BubbleWorld,
} from '../game/bubbleEngine';

interface BoostMeterProps {
  worldRef: React.RefObject<BubbleWorld | null>;
  showStreak: boolean;
  showFever: boolean;
  paused: boolean;
}

const LABEL_STYLE: React.CSSProperties = {
  WebkitTextStroke: '2.2px rgba(6, 74, 130, 0.78)',
  paintOrder: 'stroke fill',
  textShadow: '0 1px 4px rgba(4, 52, 98, 0.55)',
};

/**
 * Pop Streak bonus and Bubble Fever meter under the tier bar.
 * Writes to the DOM directly each frame, because both change far more often than React state should.
 */
export const BoostMeter: React.FC<BoostMeterProps> = ({ worldRef, showStreak, showFever, paused }) => {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const fillRef = useRef<HTMLDivElement | null>(null);
  const streakRef = useRef<HTMLSpanElement | null>(null);
  const feverRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    let rafId = 0;
    const setText = (el: HTMLElement | null, text: string) => {
      if (el && el.textContent !== text) el.textContent = text;
    };
    const sync = () => {
      const world = worldRef.current;
      const root = rootRef.current;
      if (!world || !root) return;

      const { streak, fever } = world.upgrades;
      const feverDuration = getFeverSeconds(fever);
      const inFever = world.feverLeft > 0 && feverDuration > 0;
      root.dataset.fever = inFever ? 'on' : 'off';

      const fill = inFever
        ? world.feverLeft / feverDuration
        : world.feverMeter / FEVER_METER_FULL;
      if (fillRef.current) {
        fillRef.current.style.transform = `scaleX(${Math.max(0, Math.min(1, fill)).toFixed(3)})`;
      }
      setText(feverRef.current, inFever ? `Fever ×${getFeverMultiplier(fever)}` : 'Fever');

      const bonus = Math.round((getStreakMultiplier(streak, world.streakHits) - 1) * 100);
      setText(streakRef.current, `Streak +${bonus}%`);
      if (streakRef.current) streakRef.current.style.opacity = bonus > 0 ? '1' : '0.6';
    };
    sync();
    if (paused) return;
    const frame = () => {
      rafId = window.requestAnimationFrame(frame);
      sync();
    };
    rafId = window.requestAnimationFrame(frame);
    return () => window.cancelAnimationFrame(rafId);
  }, [worldRef, paused]);

  return (
    <div
      ref={rootRef}
      data-testid="boost-meter"
      data-fever="off"
      className="group mt-1 flex items-center gap-2 text-xs font-bold text-white tabular-nums tracking-wide whitespace-nowrap"
    >
      {showFever && (
        <>
          <div className="aero-meter-shell h-2.5 w-20 overflow-hidden rounded-full p-[1.5px]">
            <div
              ref={fillRef}
              className="fever-meter-fill h-full w-full rounded-full"
              style={{ transform: 'scaleX(0)' }}
            />
          </div>
          <span
            ref={feverRef}
            className="group-data-[fever=on]:text-[#ffe9a3]"
            style={LABEL_STYLE}
          >
            Fever
          </span>
        </>
      )}
      {showStreak && <span ref={streakRef} data-testid="streak-label" style={LABEL_STYLE} />}
    </div>
  );
};
