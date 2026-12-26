import React from 'react';
import { getUnlockedModes, type ProgressState } from '../game/bubbleEngine';
import { MODE_LABELS, ModeIcon } from './ModeIcon';

interface PopperSwitchProps {
  progress: ProgressState;
  /** The upgrades menu covers this corner while it is open */
  hidden: boolean;
  onCycle: () => void;
}

/** Shows the popper in use; every tap moves on to the next one the player owns. */
export const PopperSwitch: React.FC<PopperSwitchProps> = ({ progress, hidden, onCycle }) => {
  const unlocked = getUnlockedModes(progress.modes);
  // Nothing to switch between until the first popper is bought
  if (unlocked.length < 2) return null;
  const current = progress.equippedMode;

  return (
    <div
      style={{
        marginBottom: 'env(safe-area-inset-bottom, 0px)',
        marginRight: 'env(safe-area-inset-right, 0px)',
      }}
      className={`fixed right-3 sm:right-5 bottom-4 sm:bottom-5 z-20 transition-opacity duration-200 ${
        hidden ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <button
        type="button"
        data-testid="popper-switch"
        data-mode={current}
        tabIndex={hidden ? -1 : 0}
        aria-label={`Popper: ${MODE_LABELS[current]}. Switch to the next one (S)`}
        title="Switch popper (S)"
        // On press, not on click: a second finger gets no click while the first one holds Rapid
        onPointerDown={(e) => {
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          onCycle();
        }}
        onClick={(e) => {
          e.currentTarget.blur();
          // Keyboard and screen reader activation comes without a press
          if (e.detail === 0) onCycle();
        }}
        className="liquid-glass-tray flex h-[72px] w-[72px] cursor-pointer touch-none flex-col items-center justify-center rounded-full text-[#054678] transition-transform duration-150 active:scale-[0.94] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0878c8]"
      >
        <span key={current} className="popper-switch-in flex flex-col items-center">
          <ModeIcon id={current} className="h-7 w-7" />
          <span className="text-[11px] font-bold leading-tight">{MODE_LABELS[current]}</span>
        </span>
        <span className="mt-1 flex gap-1" aria-hidden="true">
          {unlocked.map((id) => (
            <span
              key={id}
              className={`h-1.5 w-1.5 rounded-full ${id === current ? 'bg-[#0878c8]' : 'bg-[#0878c8]/30'}`}
            />
          ))}
        </span>
      </button>
    </div>
  );
};
