import React from 'react';
import type { EquipModeId } from '../game/bubbleEngine';

export const MODE_LABELS: Record<EquipModeId, string> = {
  tap: 'Tap',
  rapid: 'Rapid',
  chain: 'Chain',
};

export function ModeIcon({ id, className = 'h-5 w-5' }: { id: EquipModeId; className?: string }) {
  const stroke = '#0a66a8';
  const fill = '#58d4ff';

  if (id === 'tap') {
    return (
      <svg viewBox="0 0 24 24" className={`shrink-0 ${className}`} fill="none" aria-hidden="true">
        <circle
          cx="12"
          cy="12"
          r="6.5"
          fill={fill}
          fillOpacity="0.28"
          stroke={stroke}
          strokeWidth="1.8"
        />
        <circle cx="10" cy="10" r="1.4" fill="#ffffff" />
      </svg>
    );
  }
  if (id === 'rapid') {
    return (
      <svg
        viewBox="0 0 24 24"
        className={`shrink-0 ${className}`}
        fill="none"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="7.5" stroke={stroke} strokeWidth="1.5" strokeDasharray="4 2.5" />
        <circle cx="12" cy="12" r="2.6" fill={fill} fillOpacity="0.85" stroke={stroke} strokeWidth="1.4" />
        <path
          d="M12 2.5V5M12 19V21.5M2.5 12H5M19 12H21.5"
          stroke={stroke}
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  return (
    <svg
      viewBox="0 0 24 24"
      className={`shrink-0 ${className}`}
      fill="none"
      aria-hidden="true"
    >
      <circle cx="6.2" cy="16.8" r="2.5" fill={fill} fillOpacity="0.45" stroke={stroke} strokeWidth="1.5" />
      <circle cx="17.8" cy="7.2" r="2.5" fill={fill} fillOpacity="0.45" stroke={stroke} strokeWidth="1.5" />
      <path
        d="M8.3 15L11.7 11.4L13.2 13L15.8 9.1"
        stroke={stroke}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
