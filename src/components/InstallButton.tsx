import React, { useEffect, useRef, useState } from 'react';
import { getInstallHint } from '../pwa/installHint';

interface InstallButtonProps {
  /** The browser has an install prompt ready; otherwise the button explains how to install */
  canPrompt: boolean;
  onInstall: () => void;
}

export const InstallButton: React.FC<InstallButtonProps> = ({ canPrompt, onInstall }) => {
  const [hintOpen, setHintOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!hintOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setHintOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setHintOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [hintOpen]);

  return (
    <div
      ref={rootRef}
      style={{
        left: 'calc(env(safe-area-inset-left, 0px) + 1rem)',
        bottom: 'calc(env(safe-area-inset-bottom, 0px) + 1.25rem)',
      }}
      className="absolute pointer-events-auto"
    >
      <div role="status">
        {hintOpen && (
          <div
            data-testid="pwa-install-hint"
            className="liquid-glass-panel absolute bottom-full left-0 mb-3 w-60 rounded-2xl px-4 py-3 text-[#064270]"
          >
            <p className="font-display text-sm font-bold text-[#053b66]">Install Aero Pop</p>
            <p className="mt-1 text-xs font-medium leading-relaxed">
              {getInstallHint(navigator)}
            </p>
          </div>
        )}
      </div>
      <button
        type="button"
        data-testid="pwa-install-btn"
        aria-label="Install app"
        title="Install app"
        aria-expanded={canPrompt ? undefined : hintOpen}
        onClick={(e) => {
          e.currentTarget.blur();
          onInstall();
          setHintOpen(!canPrompt && !hintOpen);
        }}
        className="aero-btn-glass flex h-12 w-12 cursor-pointer items-center justify-center rounded-full text-[#0872be] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
      >
        <svg
          viewBox="0 0 24 24"
          className="h-6 w-6"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12 4v10.5M7.5 10.5 12 15l4.5-4.5M5 16.5V18a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-1.5" />
        </svg>
      </button>
    </div>
  );
};
