import React, { useEffect, useRef, useState } from 'react';
import { formatCompactNumber, type ProgressState } from '../game/bubbleEngine';
import type { PwaUpdateStatus } from '../pwa/pwaManager';

interface AeroPauseModalProps {
  progress: ProgressState;
  buildId: string;
  updateStatus: PwaUpdateStatus;
  showFps: boolean;
  onToggleFps: () => void;
  onStartSpeedTest: () => void;
  onShowPlayReport: () => void;
  onResume: () => void;
  onReset: () => void;
  onTitle: () => void;
  onCheckForUpdates: () => void;
  onApplyUpdate: () => void;
}

function getUpdateButtonLabel(status: PwaUpdateStatus): string {
  switch (status) {
    case 'checking':
      return 'Checking…';
    case 'up-to-date':
      return 'Up to date';
    case 'update-ready':
      return 'Update now';
    case 'updating':
      return 'Updating…';
    default:
      return 'Check Updates';
  }
}

export const AeroPauseModal: React.FC<AeroPauseModalProps> = ({
  progress,
  buildId,
  updateStatus,
  showFps,
  onToggleFps,
  onStartSpeedTest,
  onShowPlayReport,
  onResume,
  onReset,
  onTitle,
  onCheckForUpdates,
  onApplyUpdate,
}) => {
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [showDevTools, setShowDevTools] = useState(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const resumeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    resumeBtnRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const root = dialogRef.current;
      if (!root) return;
      const focusable = Array.from(
        root.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;

      if (e.shiftKey) {
        if (active === first || !root.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (active === last || !root.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleBackdropClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget) {
      setConfirmingReset(false);
      onResume();
    }
  };

  const handleResetClick = () => {
    if (!confirmingReset) {
      setConfirmingReset(true);
      return;
    }
    setConfirmingReset(false);
    onReset();
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#063864]/32 px-4 pointer-events-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pause-modal-title"
      onClick={handleBackdropClick}
    >
      <div
        ref={dialogRef}
        className="aero-scroll liquid-glass-panel max-h-[calc(100dvh-24px)] w-full max-w-sm overflow-y-auto rounded-3xl p-6 text-[#064270]"
      >
        <h2
          id="pause-modal-title"
          className="font-display text-2xl font-bold tracking-tight text-[#053b66] text-center"
        >
          Paused
        </h2>

        <div className="mt-5 grid grid-cols-3 gap-2.5">
          <div className="rounded-2xl bg-white/65 border border-white/90 px-1 py-3 text-center">
            <div className="text-[11px] font-medium text-[#1b6594]">Pops</div>
            <div className="font-display mt-0.5 text-lg sm:text-xl font-bold text-[#053b66] tabular-nums">
              {formatCompactNumber(progress.pops)}
            </div>
          </div>
          <div className="rounded-2xl bg-white/65 border border-white/90 px-1 py-3 text-center">
            <div className="text-[11px] font-medium text-[#1b6594]">Lifetime</div>
            <div className="font-display mt-0.5 text-lg sm:text-xl font-bold text-[#053b66] tabular-nums">
              {formatCompactNumber(progress.totalPopped)}
            </div>
          </div>
          <div className="rounded-2xl bg-white/65 border border-white/90 px-1 py-3 text-center">
            <div className="text-[11px] font-medium text-[#1b6594]">Tier</div>
            <div className="font-display mt-0.5 text-lg sm:text-xl font-bold text-[#053b66] tabular-nums">
              {progress.level}
            </div>
          </div>
        </div>

        <div className="mt-6 flex flex-col gap-2.5">
          <button
            ref={resumeBtnRef}
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              setConfirmingReset(false);
              onResume();
            }}
            className="aero-btn-primary w-full cursor-pointer rounded-full py-2.5 px-5 text-base font-semibold text-white whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0872be]"
            style={{ textShadow: '0 1px 2px rgba(3, 56, 102, 0.5)' }}
          >
            Resume
          </button>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleResetClick}
              onBlur={() => setConfirmingReset(false)}
              className={`cursor-pointer rounded-full py-2.5 px-4 text-sm font-semibold whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 ${
                confirmingReset
                  ? 'border border-amber-300 bg-amber-500/90 text-white shadow-sm focus-visible:ring-amber-600'
                  : 'aero-btn-glass text-[#064a7d] focus-visible:ring-[#0872be]'
              }`}
            >
              {confirmingReset ? 'Confirm Reset?' : 'Reset All'}
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                setConfirmingReset(false);
                onTitle();
              }}
              className="aero-btn-glass cursor-pointer rounded-full py-2.5 px-4 text-sm font-semibold text-[#064a7d] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0872be]"
            >
              Title Screen
            </button>
          </div>
        </div>

        <div className="mt-5 flex items-center justify-between gap-2 border-t border-white/60 pt-3.5 text-[11px] font-medium text-[#1b6594]">
          <div className="flex items-center gap-1">
            <span className="font-mono tabular-nums opacity-85" data-testid="build-id">
              Build {buildId}
            </span>
            <button
              type="button"
              data-testid="dev-toggle"
              aria-expanded={showDevTools}
              onClick={() => setShowDevTools((shown) => !shown)}
              className="cursor-pointer rounded px-2.5 py-2 opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0872be]"
            >
              Dev
            </button>
          </div>
          {updateStatus !== 'unsupported' && (
            <button
              type="button"
              data-testid="check-updates-btn"
              disabled={updateStatus === 'checking' || updateStatus === 'updating'}
              onClick={() => {
                if (updateStatus === 'update-ready') {
                  onApplyUpdate();
                } else {
                  onCheckForUpdates();
                }
              }}
              className={`rounded-full px-4 py-2.5 text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0872be] ${
                updateStatus === 'update-ready'
                  ? 'cursor-pointer bg-emerald-500/90 text-white hover:bg-emerald-500'
                  : updateStatus === 'checking' || updateStatus === 'updating'
                    ? 'cursor-wait bg-white/50 text-[#1b6594]/70'
                    : 'cursor-pointer bg-white/70 text-[#064a7d] hover:bg-white'
              }`}
            >
              {getUpdateButtonLabel(updateStatus)}
            </button>
          )}
        </div>

        {showDevTools && (
          <div className="mt-2 space-y-2.5">
            <button
              type="button"
              role="switch"
              aria-checked={showFps}
              data-testid="fps-toggle"
              onClick={onToggleFps}
              className="flex w-full cursor-pointer items-center justify-between rounded-full px-4 py-2.5 text-sm font-semibold text-[#064a7d] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0872be]"
            >
              Frame rate counter
              <span
                aria-hidden="true"
                className={`flex h-6 w-11 items-center rounded-full p-0.5 transition-colors ${
                  showFps ? 'bg-[#0e8fdc]' : 'bg-[#064a7d]/25'
                }`}
              >
                <span
                  className={`h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
                    showFps ? 'translate-x-5' : ''
                  }`}
                />
              </span>
            </button>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                data-testid="perf-test"
                onClick={onStartSpeedTest}
                className="aero-btn-glass cursor-pointer rounded-full py-2 px-3 text-xs font-semibold text-[#064a7d] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0872be]"
              >
                Speed test
              </button>
              <button
                type="button"
                data-testid="perf-record"
                onClick={onShowPlayReport}
                className="aero-btn-glass cursor-pointer rounded-full py-2 px-3 text-xs font-semibold text-[#064a7d] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0872be]"
              >
                Last 2 min report
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
