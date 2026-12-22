import React, { useEffect, useRef, useState } from 'react';
import type { PerfSession } from '../game/perfSession';

/** Small label while a recording or speed test runs. The speed test also blocks taps on the game. */
export const PerfStatus: React.FC<{ session: PerfSession }> = ({ session }) => {
  const textRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const update = () => {
      if (textRef.current) textRef.current.textContent = session.getStatus();
    };
    update();
    const intervalId = window.setInterval(update, 500);
    return () => window.clearInterval(intervalId);
  }, [session]);

  return (
    <div
      data-testid="perf-status"
      className={`fixed inset-0 z-50 flex items-end justify-center pb-24 ${
        session.kind === 'test' ? 'touch-none' : 'pointer-events-none'
      }`}
    >
      <span
        ref={textRef}
        role="status"
        className="rounded-full bg-[#06304f]/80 px-4 py-2 text-sm font-semibold text-white tabular-nums"
      />
    </div>
  );
};

/** Shows a finished report with ways to send it on */
export const PerfReportDialog: React.FC<{ report: string; onClose: () => void }> = ({ report, onClose }) => {
  const [copied, setCopied] = useState(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const textRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    closeBtnRef.current?.focus();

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
      onClose();
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(report);
      setCopied(true);
    } catch {
      // No clipboard access: select the text so it can be copied by hand
      textRef.current?.select();
    }
  };

  const handleShare = () => {
    // Rejects when the share sheet is dismissed, which needs no reaction
    void navigator.share({ text: report }).catch(() => {});
  };

  const buttonClass =
    'aero-btn-glass flex-1 cursor-pointer rounded-full py-2.5 px-4 text-sm font-semibold text-[#064a7d] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0872be]';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#063864]/32 px-4 pointer-events-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="perf-report-title"
      onClick={handleBackdropClick}
    >
      <div
        ref={dialogRef}
        className="liquid-glass-panel w-full max-w-md rounded-3xl p-5 text-[#064270]"
      >
        <h2 id="perf-report-title" className="font-display text-xl font-bold text-[#053b66]">
          Performance report
        </h2>
        <textarea
          ref={textRef}
          readOnly
          value={report}
          data-testid="perf-report"
          className="aero-scroll mt-3 h-64 w-full resize-none rounded-xl border border-white/90 bg-white/65 p-3 font-mono text-[11px] leading-relaxed text-[#053b66]"
        />
        <div className="mt-4 flex gap-2.5">
          <button type="button" onClick={() => void handleCopy()} className={buttonClass}>
            {copied ? 'Copied' : 'Copy'}
          </button>
          {typeof navigator.share === 'function' && (
            <button type="button" onClick={handleShare} className={buttonClass}>
              Share
            </button>
          )}
          <button ref={closeBtnRef} type="button" onClick={onClose} className={buttonClass}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
