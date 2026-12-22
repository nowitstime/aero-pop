import React, { useEffect, useRef, useState } from 'react';

const GITHUB_URL = 'https://github.com/nowitstime';

/** Players often tap fast to buy the last upgrade, so taps right after opening are ignored */
const TAP_GUARD_MS = 600;

interface ThankYouModalProps {
  onClose: () => void;
}

/** Shown once every upgrade is maxed */
export const ThankYouModal: React.FC<ThankYouModalProps> = ({ onClose }) => {
  const [ready, setReady] = useState(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    closeBtnRef.current?.focus();
    const timeoutId = window.setTimeout(() => setReady(true), TAP_GUARD_MS);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const focusable = Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>('a[href], button') ?? []
      );
      if (focusable.length === 0) return;
      e.preventDefault();
      const index = focusable.indexOf(document.activeElement as HTMLElement);
      const step = e.shiftKey ? -1 : 1;
      focusable[(Math.max(index, 0) + step + focusable.length) % focusable.length].focus();
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timeoutId);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#063864]/32 px-4 pointer-events-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="thanks-title"
      aria-describedby="thanks-message"
      data-testid="thanks-modal"
      onClick={(e) => {
        if (ready && e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className={`thanks-panel aero-scroll liquid-glass-panel max-h-[calc(100dvh-24px)] w-full max-w-sm overflow-y-auto rounded-3xl p-6 text-center text-[#064270] ${
          ready ? '' : 'pointer-events-none'
        }`}
      >
        <svg viewBox="0 0 96 96" className="mx-auto h-24 w-24" fill="none" aria-hidden="true">
          <defs>
            <radialGradient id="thanksOrb" cx="36%" cy="28%" r="74%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
              <stop offset="34%" stopColor="#c9f4ff" stopOpacity="0.75" />
              <stop offset="76%" stopColor="#3cc0f4" stopOpacity="0.7" />
              <stop offset="100%" stopColor="#b8f6ff" />
            </radialGradient>
            <linearGradient id="thanksHeart" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ffb3d6" />
              <stop offset="100%" stopColor="#f0569c" />
            </linearGradient>
          </defs>
          <circle cx="48" cy="48" r="42" fill="url(#thanksOrb)" stroke="#ffffff" strokeWidth="2.5" />
          <path
            d="M48 69C33 58.5 27 51.5 27 43C27 36.5 31.8 32 37.4 32C41.8 32 45.8 34.4 48 38.4C50.2 34.4 54.2 32 58.6 32C64.2 32 69 36.5 69 43C69 51.5 63 58.5 48 69Z"
            fill="url(#thanksHeart)"
            stroke="#ffffff"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <ellipse
            cx="34"
            cy="21"
            rx="15"
            ry="7"
            transform="rotate(-28 34 21)"
            fill="#ffffff"
            fillOpacity="0.8"
          />
        </svg>

        <h2
          id="thanks-title"
          className="font-display mt-3 text-2xl font-bold tracking-tight text-[#053b66]"
        >
          Thank you for playing!
        </h2>
        <div id="thanks-message" className="mt-2 space-y-2 text-[15px] leading-relaxed">
          <p>You maxed out every single upgrade. I really appreciate you playing my game.</p>
          <p>I make more games each week, and you can find them on my GitHub.</p>
        </div>

        <div className="mt-5 flex flex-col gap-2.5">
          <a
            href={GITHUB_URL}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="thanks-github"
            className="aero-btn-primary flex w-full items-center justify-center gap-2 rounded-full px-5 py-2.5 text-base font-semibold text-white whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0872be]"
            style={{ textShadow: '0 1px 2px rgba(3, 56, 102, 0.5)' }}
          >
            <svg viewBox="0 0 16 16" className="h-5 w-5" fill="currentColor" aria-hidden="true">
              <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
            </svg>
            More games on GitHub
          </a>
          <button
            ref={closeBtnRef}
            type="button"
            data-testid="thanks-close"
            onClick={onClose}
            className="aero-btn-glass w-full cursor-pointer rounded-full px-4 py-2.5 text-sm font-semibold text-[#064a7d] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0872be]"
          >
            Keep popping
          </button>
        </div>
      </div>
    </div>
  );
};
