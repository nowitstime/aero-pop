import React, { useEffect, useRef } from 'react';
import {
  FEVER_METER_FULL,
  getFeverMultiplier,
  getFeverSeconds,
  getStreakMultiplier,
  getTapMultiplier,
  type BubbleWorld,
} from '../game/bubbleEngine';

interface BoostMeterProps {
  worldRef: React.RefObject<BubbleWorld | null>;
  showStreak: boolean;
  showFever: boolean;
  showTap: boolean;
  paused: boolean;
}

/** Same pace as the pop counter; the bar glides between updates in CSS */
const REFRESH_MS = 100;

const LABEL_STYLE: React.CSSProperties = {
  WebkitTextStroke: '2.2px rgba(6, 74, 130, 0.78)',
  paintOrder: 'stroke fill',
  textShadow: '0 1px 4px rgba(4, 52, 98, 0.55)',
};

/**
 * Pop Streak bonus, Tap multiplier and Bubble Fever meter under the tier bar.
 * Writes to the DOM directly, because they change far more often than React state should, and only a
 * few times a second: every page update costs time the game needs for its own frames.
 */
export const BoostMeter: React.FC<BoostMeterProps> = ({ worldRef, showStreak, showFever, showTap, paused }) => {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const fillRef = useRef<HTMLDivElement | null>(null);
  const streakRef = useRef<HTMLSpanElement | null>(null);
  const tapRef = useRef<HTMLSpanElement | null>(null);
  const feverRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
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
      const feverState = inFever ? 'on' : 'off';
      if (root.dataset.fever !== feverState) root.dataset.fever = feverState;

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

      const tapMult = getTapMultiplier(world.modes.tap, world.tapPace);
      setText(tapRef.current, `Tap ×${tapMult < 10 ? tapMult.toFixed(1) : Math.round(tapMult)}`);
      if (tapRef.current) tapRef.current.style.opacity = tapMult >= 1.05 ? '1' : '0.6';
    };
    sync();
    if (paused) return;
    const intervalId = window.setInterval(sync, REFRESH_MS);
    return () => window.clearInterval(intervalId);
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
              className="fever-meter-fill h-full w-full rounded-full will-change-transform transition-transform duration-100 ease-linear"
              style={{ transform: 'scaleX(0)' }}
            />
          </div>
          <span
            ref={feverRef}
            className="will-change-transform group-data-[fever=on]:text-[#ffe9a3]"
            style={LABEL_STYLE}
          >
            Fever
          </span>
        </>
      )}
      {showTap && <span ref={tapRef} data-testid="tap-label" className="will-change-transform" style={LABEL_STYLE} />}
      {showStreak && <span ref={streakRef} data-testid="streak-label" className="will-change-transform" style={LABEL_STYLE} />}
    </div>
  );
};
