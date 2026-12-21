import React from 'react';
import { formatCompactNumber } from '../game/bubbleEngine';

interface AeroTitleOverlayProps {
  savedPopped: number;
  canInstall?: boolean;
  onStart: () => void;
  onInstall?: () => void;
}

export const AeroTitleOverlay: React.FC<AeroTitleOverlayProps> = ({
  savedPopped,
  canInstall = false,
  onStart,
  onInstall,
}) => {
  return (
    <div
      style={{
        paddingTop: 'calc(env(safe-area-inset-top, 0px) + 2rem)',
        paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 2rem)',
      }}
      className="fixed inset-0 z-20 flex flex-col items-center justify-between px-6 sm:py-12 pointer-events-none"
    >
      {/* Upper calm-sky title lockup & primary Start CTA */}
      <div className="mt-4 sm:mt-8 flex flex-col items-center text-center pointer-events-auto">
        <div
          className="relative flex items-center justify-center mb-5"
          aria-label="Aero Pop"
        >
          <svg
            viewBox="0 0 460 116"
            className="w-[300px] sm:w-[420px] h-auto overflow-visible drop-shadow-[0_10px_22px_rgba(4,72,130,0.34)]"
            role="img"
            aria-label="Aero Pop"
          >
            <defs>
              {/* Glossy glass bubble emblem gradient */}
              <radialGradient id="titleOrbBody" cx="35%" cy="28%" r="72%">
                <stop offset="0%" stopColor="#ffffff" stopOpacity="0.96" />
                <stop offset="28%" stopColor="#c9f4ff" stopOpacity="0.52" />
                <stop offset="68%" stopColor="#28b8f2" stopOpacity="0.48" />
                <stop offset="92%" stopColor="#94f2ff" stopOpacity="0.88" />
                <stop offset="100%" stopColor="#ffffff" stopOpacity="0.95" />
              </radialGradient>
              <radialGradient id="titleOrbCaustic" cx="62%" cy="76%" r="52%">
                <stop offset="0%" stopColor="#a8ffbe" stopOpacity="0.82" />
                <stop offset="55%" stopColor="#4be3f7" stopOpacity="0.25" />
                <stop offset="100%" stopColor="#4be3f7" stopOpacity="0" />
              </radialGradient>
              <linearGradient id="titleOrbGloss" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
                <stop offset="100%" stopColor="#ffffff" stopOpacity="0.06" />
              </linearGradient>
              <linearGradient id="titleTextFill" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#ffffff" />
                <stop offset="52%" stopColor="#eefbff" />
                <stop offset="100%" stopColor="#c8f0ff" />
              </linearGradient>
            </defs>

            {/* Decorative glassy bubble emblem on the left */}
            <g transform="translate(56, 58)">
              <circle r="37" fill="url(#titleOrbBody)" stroke="#ffffff" strokeWidth="2.2" />
              <circle r="35.5" fill="url(#titleOrbCaustic)" />
              <ellipse cx="-10" cy="-16" rx="17" ry="10" transform="rotate(-28 -10 -16)" fill="url(#titleOrbGloss)" />
              <circle cx="-16" cy="-14" r="4.5" fill="#ffffff" fillOpacity="0.95" />
              <circle cx="15" cy="-18" r="3" fill="#ffffff" fillOpacity="0.72" />
              <path
                d="M -18 22 A 28 28 0 0 0 22 16"
                fill="none"
                stroke="#d6ffe2"
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeOpacity="0.78"
              />
            </g>

            {/* Clean sunlit Frutiger Aero display wordmark */}
            <text
              x="114"
              y="77"
              fill="url(#titleTextFill)"
              stroke="#0864a8"
              strokeWidth="6"
              strokeLinejoin="round"
              style={{
                fontFamily: 'Outfit, "Segoe UI", sans-serif',
                fontSize: '64px',
                fontWeight: 700,
                letterSpacing: '-0.02em',
                paintOrder: 'stroke fill',
              }}
            >
              Aero Pop
            </text>
          </svg>
        </div>

        <button
          type="button"
          data-start="true"
          onClick={(e) => {
            e.currentTarget.blur();
            onStart();
          }}
          className="aero-btn-primary cursor-pointer rounded-full px-10 py-3.5 text-lg font-semibold text-white tracking-tight whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-white/90"
          style={{ textShadow: '0 1px 3px rgba(3, 56, 102, 0.55)' }}
        >
          {savedPopped > 0 ? 'Continue' : 'Play'}
        </button>

        {canInstall && onInstall && (
          <button
            type="button"
            data-testid="pwa-install-btn"
            onClick={(e) => {
              e.currentTarget.blur();
              onInstall();
            }}
            className="aero-btn-glass mt-3 cursor-pointer rounded-full px-5 py-2 text-xs font-semibold text-[#064a7d] tracking-wide whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            Install App
          </button>
        )}

        {savedPopped > 0 && (
          <p
            title={savedPopped.toLocaleString()}
            className="mt-3 text-sm font-bold text-white tabular-nums"
            style={{
              WebkitTextStroke: '2.4px rgba(6, 72, 128, 0.82)',
              paintOrder: 'stroke fill',
              textShadow: '0 1px 6px rgba(4, 58, 104, 0.65)',
            }}
          >
            {formatCompactNumber(savedPopped)} popped
          </p>
        )}
      </div>

      {/* Single flat, borderless control hint along the bottom safe margin */}
      <p
        className="text-center text-balance text-xs sm:text-sm font-semibold text-white tracking-wide"
        style={{
          WebkitTextStroke: '2.4px rgba(10, 68, 28, 0.82)',
          paintOrder: 'stroke fill',
          textShadow: '0 1px 6px rgba(6, 48, 20, 0.65)',
        }}
      >
        Click or Drag to Pop · U Menu · M Mute · P Pause
      </p>
    </div>
  );
};
