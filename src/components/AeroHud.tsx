import React from 'react';
import { formatCompactNumber, type BubbleWorld, type ProgressState } from '../game/bubbleEngine';
import { BoostMeter } from './BoostMeter';

interface AeroHudProps {
  worldRef: React.RefObject<BubbleWorld | null>;
  progress: ProgressState;
  pulseKey: number;
  muted: boolean;
  paused: boolean;
  onToggleMute: () => void;
  onTogglePause: () => void;
}

export const AeroHud: React.FC<AeroHudProps> = ({
  worldRef,
  progress,
  pulseKey,
  muted,
  paused,
  onToggleMute,
  onTogglePause,
}) => {
  const pct = Math.round(progress.ratio * 100);
  const showStreak = progress.upgrades.streak > 0;
  const showTap = progress.equippedMode === 'tap' && progress.modes.tap > 0;
  const showFever = progress.upgrades.fever > 0;

  return (
    <div
      style={{
        paddingTop: 'env(safe-area-inset-top, 0px)',
        left: 'env(safe-area-inset-left, 0px)',
        right: 'env(safe-area-inset-right, 0px)',
      }}
      className="fixed top-3.5 sm:top-5 z-20 pointer-events-none px-4 sm:px-6"
    >
      <div className="relative mx-auto flex max-w-6xl items-start justify-between gap-3 sm:justify-center">
        {/* Minimalist Liquid Glass currency + Tier progress cluster */}
        <div className="flex flex-col items-start sm:items-center">
          <div
            key={pulseKey}
            className={`flex flex-col items-start sm:items-center ${pulseKey > 0 ? 'animate-aero-pulse' : ''}`}
            data-testid="hud-progress-cluster"
            data-pop-count={progress.pops}
            data-total-popped={progress.totalPopped}
            data-level={progress.level}
            data-progress={pct}
          >
            <div className="flex items-baseline gap-2">
              {/* Own layer: it changes constantly and must not repaint the rest */}
              <span
                data-testid="pop-count"
                className="will-change-transform font-display text-4xl sm:text-5xl font-bold leading-none text-white tabular-nums tracking-tight"
                style={{
                  WebkitTextStroke: '1.5px rgba(8, 84, 146, 0.54)',
                  paintOrder: 'stroke fill',
                  textShadow:
                    '0 3px 14px rgba(4, 62, 114, 0.36), 0 1px 2px rgba(4, 62, 114, 0.5)',
                }}
              >
                {formatCompactNumber(progress.pops)}
              </span>
              <span
                className="text-xs sm:text-sm font-bold text-white/95 tracking-wide"
                style={{
                  WebkitTextStroke: '2px rgba(6, 74, 130, 0.72)',
                  paintOrder: 'stroke fill',
                }}
              >
                pops
              </span>
            </div>

            {/* Glossy Liquid Glass progress bar */}
            <div
              role="progressbar"
              aria-label="Tier progress"
              aria-valuemin={0}
              aria-valuemax={progress.levelTarget}
              aria-valuenow={progress.popsInLevel}
              className="aero-meter-shell mt-1.5 h-3 w-44 sm:w-68 overflow-hidden rounded-full p-[2px]"
            >
              <div
                className="aero-meter-fill h-full w-full rounded-full"
                style={{
                  transform: `scaleX(${Math.max(0.015, progress.ratio)})`,
                  opacity: progress.popsInLevel === 0 ? 0.45 : 1,
                }}
              />
            </div>

            {/* Clean unboxed typographic metadata */}
            <div
              className="mt-1 flex items-center gap-2 text-xs font-bold text-white tabular-nums tracking-wide"
              style={{
                WebkitTextStroke: '2.2px rgba(6, 74, 130, 0.78)',
                paintOrder: 'stroke fill',
                textShadow: '0 1px 4px rgba(4, 52, 98, 0.55)',
              }}
            >
              <span>Tier {progress.level}</span>
              <span aria-hidden="true" className="opacity-85">
                ·
              </span>
              <span>
                {formatCompactNumber(progress.popsInLevel)} / {formatCompactNumber(progress.levelTarget)}
              </span>
            </div>
          </div>
          {(showStreak || showFever || showTap) && (
            <BoostMeter
              worldRef={worldRef}
              showStreak={showStreak}
              showFever={showFever}
              showTap={showTap}
              paused={paused}
            />
          )}
        </div>

        {/* Compact top-right utility buttons (Mute [M], Pause [P]). Placed on their own, so a wide
            Fever / Tap / Streak line can't push them off a phone screen */}
        <div className="absolute right-0 top-0 flex items-center gap-2 pointer-events-auto">
          <button
            type="button"
            aria-label={muted ? 'Unmute sound (M)' : 'Mute sound (M)'}
            aria-pressed={muted}
            title={muted ? 'Unmute (M)' : 'Mute (M)'}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            className="aero-btn-glass flex h-11 w-11 sm:h-10 sm:w-10 cursor-pointer items-center justify-center rounded-xl text-[#07548c] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            {muted ? (
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden="true">
                <path
                  d="M4.5 9.5H8.2L13.5 5V19L8.2 14.5H4.5C3.95 14.5 3.5 14.05 3.5 13.5V10.5C3.5 9.95 3.95 9.5 4.5 9.5Z"
                  fill="currentColor"
                  fillOpacity="0.22"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinejoin="round"
                />
                <path
                  d="M16.5 9.5L21 14M21 9.5L16.5 14"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden="true">
                <path
                  d="M4.5 9.5H8.2L13.5 5V19L8.2 14.5H4.5C3.95 14.5 3.5 14.05 3.5 13.5V10.5C3.5 9.95 3.95 9.5 4.5 9.5Z"
                  fill="currentColor"
                  fillOpacity="0.24"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinejoin="round"
                />
                <path
                  d="M16.8 8.8C18.1 10.1 18.1 13.9 16.8 15.2M19.4 6.5C21.8 9 21.8 15 19.4 17.5"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                />
              </svg>
            )}
          </button>

          <button
            type="button"
            aria-label={paused ? 'Resume game (P)' : 'Pause game (P)'}
            aria-pressed={paused}
            title={paused ? 'Resume (P)' : 'Pause (P)'}
            onClick={(e) => {
              e.currentTarget.blur();
              onTogglePause();
            }}
            className="aero-btn-glass flex h-11 w-11 sm:h-10 sm:w-10 cursor-pointer items-center justify-center rounded-xl text-[#07548c] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            {paused ? (
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden="true">
                <path
                  d="M8 5.5L18.5 12L8 18.5V5.5Z"
                  fill="currentColor"
                  fillOpacity="0.28"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinejoin="round"
                />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden="true">
                <rect
                  x="6.5"
                  y="5.5"
                  width="4"
                  height="13"
                  rx="1.2"
                  fill="currentColor"
                  fillOpacity="0.25"
                  stroke="currentColor"
                  strokeWidth="1.9"
                />
                <rect
                  x="13.5"
                  y="5.5"
                  width="4"
                  height="13"
                  rx="1.2"
                  fill="currentColor"
                  fillOpacity="0.25"
                  stroke="currentColor"
                  strokeWidth="1.9"
                />
              </svg>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
