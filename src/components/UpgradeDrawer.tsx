import React from 'react';
import {
  BOSS_UNLOCK_RARITY_LEVEL,
  CRYSTAL_UNLOCK_RARITY_LEVEL,
  EQUIP_MODE_ORDER,
  formatCompactNumber,
  getBossBountySeconds,
  getChainBranches,
  getChainTargets,
  getCrystalSpawnChance,
  getFeverMultiplier,
  getFeverSeconds,
  getFreshCatchMaxBonus,
  getPopDamage,
  getRapidBeams,
  getRapidFireRate,
  getRapidReach,
  getSpikeBonusMultiplier,
  getSpikeCount,
  getSpikeRegrowSeconds,
  getSplashMaxHits,
  getSplashRadius,
  getStreakMaxBonus,
  getTargetBubbleCount,
  getUpgradeConfig,
  getUpgradeCost,
  getValueMultiplier,
  hasSplashEcho,
  isUpgradeMaxed,
  PASSIVE_UPGRADE_ORDER,
  type EquipModeId,
  type PassiveUpgradeId,
  type ProgressState,
  type UnlockableModeId,
} from '../game/bubbleEngine';

interface UpgradeDrawerProps {
  progress: ProgressState;
  worldSize: { width: number; height: number };
  open: boolean;
  onToggleOpen: () => void;
  onBuyPassive: (id: PassiveUpgradeId) => void;
  onSelectOrUnlockMode: (id: EquipModeId) => void;
  onUpgradeMode: (id: UnlockableModeId) => void;
}

function ModeIcon({ id, active }: { id: EquipModeId; active: boolean }) {
  const stroke = active ? '#ffffff' : '#0a66a8';
  const fill = active ? '#ffffff' : '#58d4ff';

  if (id === 'tap') {
    return (
      <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" aria-hidden="true">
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
        className={`h-5 w-5 shrink-0 ${active ? 'mode-icon-rapid' : ''}`}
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
  if (id === 'splash') {
    return (
      <svg
        viewBox="0 0 24 24"
        className={`h-5 w-5 shrink-0 ${active ? 'mode-icon-splash' : ''}`}
        fill="none"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="3.2" fill={fill} fillOpacity="0.48" stroke={stroke} strokeWidth="1.6" />
        <circle cx="12" cy="12" r="8" stroke={stroke} strokeWidth="1.5" strokeDasharray="3.5 2.5" />
      </svg>
    );
  }
  return (
    <svg
      viewBox="0 0 24 24"
      className={`h-5 w-5 shrink-0 ${active ? 'mode-icon-chain' : ''}`}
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

function PassiveIcon({ id }: { id: PassiveUpgradeId }) {
  if (id === 'flow') {
    return (
      <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" aria-hidden="true">
        <circle cx="9" cy="14.5" r="5" fill="#67d8ff" fillOpacity="0.36" stroke="#0a66a8" strokeWidth="1.6" />
        <circle cx="7.4" cy="12.8" r="1.2" fill="#ffffff" />
        <circle cx="16.5" cy="8.5" r="3.8" fill="#7ef0c8" fillOpacity="0.46" stroke="#0a66a8" strokeWidth="1.5" />
        <path
          d="M15 17.5V14M13.5 15.5L15 14L16.5 15.5"
          stroke="#0a66a8"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (id === 'value') {
    return (
      <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="7.5" fill="#ffe27a" fillOpacity="0.45" stroke="#0a66a8" strokeWidth="1.6" />
        <path
          d="M12 7.2L13.5 10.5L17 12L13.5 13.5L12 16.8L10.5 13.5L7 12L10.5 10.5L12 7.2Z"
          fill="#ffffff"
          stroke="#0a66a8"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (id === 'fresh') {
    return (
      <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" aria-hidden="true">
        <path
          d="M3 18.5C6.8 14.8 17.2 14.8 21 18.5"
          stroke="#15803d"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        <circle cx="12" cy="10.2" r="4.8" fill="#86efac" fillOpacity="0.55" stroke="#0a66a8" strokeWidth="1.6" />
        <circle cx="10.4" cy="8.6" r="1.2" fill="#ffffff" />
      </svg>
    );
  }
  if (id === 'power') {
    return (
      <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" aria-hidden="true">
        <path
          d="M12 4L18 12L12 20L6 12L12 4Z"
          fill="#7ee8ff"
          fillOpacity="0.48"
          stroke="#0a66a8"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <path d="M12 4L12 20M6 12L18 12" stroke="#ffffff" strokeWidth="1.2" strokeLinecap="round" />
      </svg>
    );
  }
  if (id === 'pins') {
    return (
      <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" aria-hidden="true">
        <path
          d="M12 1.8L14.2 9.8L22.2 12L14.2 14.2L12 22.2L9.8 14.2L1.8 12L9.8 9.8L12 1.8Z"
          fill="#a6ebff"
          stroke="#0a66a8"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
        <circle cx="12" cy="12" r="3.4" fill="#ffffff" stroke="#0a66a8" strokeWidth="1.2" />
      </svg>
    );
  }
  if (id === 'spikeBonus') {
    return (
      <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" aria-hidden="true">
        <path
          d="M12 1.8L14.2 9.8L22.2 12L14.2 14.2L12 22.2L9.8 14.2L1.8 12L9.8 9.8L12 1.8Z"
          fill="#ffc83d"
          stroke="#96540a"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
        <circle cx="12" cy="12" r="3.4" fill="#ffffff" stroke="#0a66a8" strokeWidth="1.2" />
      </svg>
    );
  }
  if (id === 'streak') {
    return (
      <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" aria-hidden="true">
        <circle cx="5.6" cy="17.4" r="2.6" fill="#a6ebff" stroke="#0a66a8" strokeWidth="1.4" />
        <circle cx="11" cy="12.4" r="3.4" fill="#7ef0c8" stroke="#0a66a8" strokeWidth="1.5" />
        <circle cx="17.6" cy="6.8" r="4.4" fill="#ffe27a" stroke="#0a66a8" strokeWidth="1.6" />
        <circle cx="16.2" cy="5.4" r="1.2" fill="#ffffff" />
      </svg>
    );
  }
  if (id === 'bounty') {
    return (
      <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" aria-hidden="true">
        <path
          d="M4 8L8.2 11.6L12 5.2L15.8 11.6L20 8L18.4 18H5.6L4 8Z"
          fill="#ffd76a"
          stroke="#0a66a8"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <path d="M7.6 15.2H16.4" stroke="#ffffff" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }
  if (id === 'fever') {
    return (
      <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="5" fill="#ffb84d" stroke="#0a66a8" strokeWidth="1.6" />
        <circle cx="10.4" cy="10.4" r="1.3" fill="#ffffff" />
        <path
          d="M12 2.4V4.6M12 19.4V21.6M2.4 12H4.6M19.4 12H21.6M5.2 5.2L6.8 6.8M17.2 17.2L18.8 18.8M18.8 5.2L17.2 6.8M6.8 17.2L5.2 18.8"
          stroke="#0a66a8"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="drawerPrismGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#65e5ff" />
          <stop offset="50%" stopColor="#ff96cf" />
          <stop offset="100%" stopColor="#ffd76a" />
        </linearGradient>
      </defs>
      <circle cx="12" cy="12" r="7.5" fill="url(#drawerPrismGrad)" fillOpacity="0.58" stroke="#0a66a8" strokeWidth="1.6" />
      <ellipse cx="9.5" cy="9" rx="2.3" ry="1.2" transform="rotate(-32 9.5 9)" fill="#ffffff" fillOpacity="0.92" />
    </svg>
  );
}

const MODE_LABELS: Record<EquipModeId, string> = {
  tap: 'Tap',
  rapid: 'Rapid',
  splash: 'Splash',
  chain: 'Chain',
};

function getModeSubtitle(id: EquipModeId, level: number): string {
  if (id === 'tap') return 'Crisp precision click popping';
  if (id === 'rapid') {
    const lv = Math.max(1, level);
    const beams = getRapidBeams(lv);
    return level === 0
      ? 'Hold & drag sweeping auto-lock aura'
      : `Hold & drag · ${getRapidFireRate(lv)}/s · ${getRapidReach(lv)}px${beams > 1 ? ` · ${beams} beams` : ''}`;
  }
  if (id === 'splash') {
    const lv = Math.max(1, level);
    return level === 0
      ? 'Expanding glass wave bursts nearby'
      : `${getSplashRadius(lv)}px wave · ${getSplashMaxHits(lv)} hits${hasSplashEcho(lv) ? ' · Echo' : ''}`;
  }
  const lv = Math.max(1, level);
  const branches = getChainBranches(lv);
  return level === 0
    ? 'Prism light arcs leap bubble-to-bubble'
    : `${getChainTargets(lv)} hops${branches > 1 ? ` · ${branches} forks` : ''} · jumps across sky`;
}

function getPassiveSummary(
  id: PassiveUpgradeId,
  level: number,
  maxLevel: number,
  worldSize: { width: number; height: number },
  rarityLevel: number,
  spikeLevel: number
): string {
  const isMax = level >= maxLevel;
  if (id === 'flow') {
    const cur = getTargetBubbleCount(worldSize.width, worldSize.height, level);
    const nxt = getTargetBubbleCount(worldSize.width, worldSize.height, level + 1);
    return isMax ? `${cur} sky density (Max)` : `${cur} → ${nxt} bubbles & faster drift`;
  }
  if (id === 'value') {
    const cur = getValueMultiplier(level);
    const nxt = getValueMultiplier(level + 1);
    return isMax ? `×${cur} pop value (Max)` : `×${cur} → ×${nxt} all payouts`;
  }
  if (id === 'fresh') {
    const cur = Number((1 + getFreshCatchMaxBonus(level)).toFixed(2));
    const nxt = Number((1 + getFreshCatchMaxBonus(level + 1)).toFixed(2));
    if (isMax) return `Up to ×${cur} low-sky bonus (Max)`;
    if (level === 0) return 'Bonus payout for popping low near hills';
    return `Up to ×${cur} → ×${nxt} low-sky bonus`;
  }
  if (id === 'power') {
    const cur = getPopDamage(level);
    const nxt = getPopDamage(level + 1);
    if (isMax) return `${cur} crystal & boss damage (Max)`;
    return rarityLevel < CRYSTAL_UNLOCK_RARITY_LEVEL
      ? `${cur} → ${nxt} dmg (Crystals at Rarity Lv ${CRYSTAL_UNLOCK_RARITY_LEVEL})`
      : `${cur} → ${nxt} hit dmg vs Crystals & Bosses`;
  }
  if (id === 'rarity') {
    if (isMax) {
      const pct = Math.round(getCrystalSpawnChance(level) * 100);
      return `Prism ${level} · ${pct}% Crystal + Bosses (Max)`;
    }
    if (level === 0) return 'Unlock nimble high-value Prism Jewels';
    if (level === CRYSTAL_UNLOCK_RARITY_LEVEL - 1) return 'Next: unlocks faceted Crystal Orbs!';
    if (level === BOSS_UNLOCK_RARITY_LEVEL - 1) return 'Next: unlocks Sovereign Boss Orbs!';
    const pct = (getCrystalSpawnChance(level) * 100).toFixed(1).replace(/\.0$/, '');
    return level >= CRYSTAL_UNLOCK_RARITY_LEVEL
      ? `Prism ${level} → ${level + 1} · ${pct}% Crystal Orbs`
      : `Prism ×${level} → ×${level + 1} spectrum value`;
  }
  if (id === 'spikeBonus') {
    if (spikeLevel === 0) return 'Gold tips pay extra (needs Sky Spikes)';
    if (level === 0) return 'Your pops turn spike tips gold for big pay';
    const cur = `×${getSpikeBonusMultiplier(level).toFixed(1)}`;
    return isMax
      ? `Gold tips pay ${cur} (Max)`
      : `Gold tips pay ${cur} → ×${getSpikeBonusMultiplier(level + 1).toFixed(1)}`;
  }
  if (id === 'streak') {
    const pct = (lv: number) => `${Number((getStreakMaxBonus(lv) * 100).toFixed(1))}%`;
    if (level === 0) return 'Hits in a row raise all income';
    return isMax ? `Up to +${pct(level)} income (Max)` : `Up to +${pct(level)} → +${pct(level + 1)} income`;
  }
  if (id === 'bounty') {
    if (rarityLevel < BOSS_UNLOCK_RARITY_LEVEL) {
      return `Bosses pay more (at Rarity Lv ${BOSS_UNLOCK_RARITY_LEVEL})`;
    }
    const cur = getBossBountySeconds(level);
    if (level === 0) return 'Bosses pay seconds of your income';
    return isMax ? `Bosses pay ${cur}s of income (Max)` : `Bosses pay ${cur}s → ${cur + 1}s of income`;
  }
  if (id === 'fever') {
    if (level === 0) return 'Hits fill a meter for a big payday';
    const cur = `×${getFeverMultiplier(level)} for ${getFeverSeconds(level).toFixed(1)}s`;
    return isMax ? `${cur} (Max)` : `${cur} → ×${getFeverMultiplier(level + 1)}`;
  }
  const count = getSpikeCount(level);
  const nextCount = getSpikeCount(level + 1);
  const label = `${count} spike${count === 1 ? '' : 's'}`;
  const regrow = `${getSpikeRegrowSeconds(level).toFixed(1)}s`;
  if (level === 0) return 'Pops high bubbles · your pops regrow its tips';
  if (isMax) return `${label} · tips regrow in ${regrow} (Max)`;
  return count === nextCount
    ? `${label} · tips regrow ${regrow} → ${getSpikeRegrowSeconds(level + 1).toFixed(1)}s`
    : `${count} → ${nextCount} spikes & faster regrowth`;
}

export const UpgradeDrawer: React.FC<UpgradeDrawerProps> = ({
  progress,
  worldSize,
  open,
  onToggleOpen,
  onBuyPassive,
  onSelectOrUnlockMode,
  onUpgradeMode,
}) => {
  let affordableCount = 0;
  for (const id of PASSIVE_UPGRADE_ORDER) {
    const lv = progress.upgrades[id];
    if (!isUpgradeMaxed(id, lv) && progress.pops >= getUpgradeCost(id, lv)) {
      affordableCount += 1;
    }
  }
  for (const modeId of EQUIP_MODE_ORDER) {
    if (modeId === 'tap') continue;
    const lv = progress.modes[modeId];
    if (!isUpgradeMaxed(modeId, lv) && progress.pops >= getUpgradeCost(modeId, lv)) {
      affordableCount += 1;
    }
  }

  return (
    <>
      {/* Floating Right-Edge Toggle Tab when drawer is closed — keeps 100% of sky & green hills open */}
      <div
        style={{ marginBottom: 'env(safe-area-inset-bottom, 0px)' }}
        className={`fixed right-3 sm:right-5 bottom-4 sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2 z-20 pointer-events-none transition-all duration-200 ${
          open ? 'opacity-0 translate-x-6 pointer-events-none' : 'opacity-100 translate-x-0'
        }`}
      >
        <button
          type="button"
          data-testid="drawer-toggle"
          aria-expanded={open}
          aria-label="Open upgrades and styles menu (U)"
          tabIndex={open ? -1 : 0}
          onClick={(e) => {
            e.currentTarget.blur();
            onToggleOpen();
          }}
          className="liquid-glass-tray pointer-events-auto flex cursor-pointer items-center gap-2 rounded-full px-4 py-2.5 text-xs sm:text-[13px] font-semibold text-[#054678] whitespace-nowrap transition-transform duration-150 hover:-translate-x-0.5 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0878c8]"
        >
          <svg viewBox="0 0 20 20" className="h-4 w-4 shrink-0 text-[#0a66a8]" fill="none" aria-hidden="true">
            <path
              d="M12.5 5.5L8 10L12.5 14.5"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <ModeIcon id={progress.equippedMode} active={false} />
          <span>Upgrades</span>
          {affordableCount > 0 && (
            <span className="flex items-center gap-1 font-display font-bold text-[#0574c4] tabular-nums">
              <span className="h-2 w-2 rounded-full bg-[#24c668]" aria-hidden="true" />
              {affordableCount}
            </span>
          )}
        </button>
      </div>

      {/* Non-blocking Right-Side Liquid Glass Slide-Out Drawer (keep popping bubbles on the left!) */}
      <aside
        role="region"
        aria-label="Upgrades and styles menu"
        aria-hidden={!open}
        data-testid="upgrade-drawer"
        data-open={open ? 'true' : 'false'}
        style={{
          marginTop: 'env(safe-area-inset-top, 0px)',
          marginBottom: 'env(safe-area-inset-bottom, 0px)',
        }}
        className={`liquid-glass-panel fixed top-[116px] sm:top-[96px] bottom-3 sm:bottom-4 right-3 sm:right-5 z-30 flex w-[calc(100vw-24px)] max-w-[336px] flex-col overflow-hidden rounded-3xl transition-all duration-200 ease-out ${
          open
            ? 'translate-x-0 opacity-100 visible pointer-events-auto'
            : 'translate-x-[112%] opacity-0 invisible pointer-events-none'
        }`}
      >
        {/* Drawer Header */}
        <div className="flex items-center justify-between gap-2 border-b border-white/70 px-4 py-3">
          <div className="flex items-baseline gap-2 min-w-0">
            <h2 className="font-display text-lg font-bold tracking-tight text-[#053b66] whitespace-nowrap">
              Upgrades
            </h2>
            {/* Own layer: this number changes constantly and must not repaint the whole panel */}
            <span className="font-display text-xs font-bold text-[#0d6aa8] tabular-nums whitespace-nowrap will-change-transform">
              {formatCompactNumber(progress.pops)} pops
            </span>
          </div>

          <button
            type="button"
            data-testid="drawer-close"
            tabIndex={open ? 0 : -1}
            aria-label="Close upgrades menu (U)"
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleOpen();
            }}
            className="aero-btn-glass flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-[#07548c] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0878c8]"
          >
            <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" aria-hidden="true">
              <path
                d="M7.5 5.5L12 10L7.5 14.5"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="aero-scroll flex-1 overflow-y-auto px-3 py-3 space-y-4">
          {/* Section 1: Popper Styles */}
          <section aria-label="Popper styles">
            <div className="mb-1.5 flex items-center justify-between px-1">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#156496]/85">
                Popper Styles
              </h3>
              <span className="text-[11px] font-semibold text-[#156496]/75">
                Active: {MODE_LABELS[progress.equippedMode]}
              </span>
            </div>

            <div className="flex flex-col gap-1.5">
              {EQUIP_MODE_ORDER.map((modeId) => {
                const isTap = modeId === 'tap';
                const cfg = isTap ? null : getUpgradeConfig(modeId);
                const level = isTap ? 1 : progress.modes[modeId];
                const unlocked = isTap || level > 0;
                const equipped = progress.equippedMode === modeId;
                const maxed = !isTap && isUpgradeMaxed(modeId, level);
                const cost = isTap ? 0 : getUpgradeCost(modeId, level);
                const canAfford = !isTap && !maxed && progress.pops >= cost;

                return (
                  <div
                    key={modeId}
                    data-testid={`mode-row-${modeId}`}
                    className={`flex items-center gap-2 rounded-2xl p-2 transition-colors ${
                      equipped
                        ? 'liquid-mode-active text-white'
                        : unlocked
                          ? 'liquid-mode-idle text-[#053b66]'
                          : 'liquid-upgrade-btn-locked text-[#0b4b78]/80'
                    }`}
                  >
                    {/* Equip / Select Main Area */}
                    <button
                      type="button"
                      disabled={!unlocked && !canAfford}
                      tabIndex={open ? 0 : -1}
                      data-testid={`mode-${modeId}`}
                      aria-pressed={equipped}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        onSelectOrUnlockMode(modeId);
                      }}
                      className={`flex min-w-0 flex-1 items-center gap-2.5 text-left focus-visible:outline-none ${
                        unlocked || canAfford ? 'cursor-pointer' : 'cursor-not-allowed'
                      }`}
                    >
                      <ModeIcon id={modeId} active={equipped} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[13px] font-bold leading-tight whitespace-nowrap">
                            {MODE_LABELS[modeId]}
                          </span>
                          {!isTap && unlocked && cfg && (
                            <span
                              className={`text-[10px] font-semibold tabular-nums whitespace-nowrap ${
                                equipped ? 'text-white/90' : 'text-[#156496]'
                              }`}
                            >
                              Lv {level}/{cfg.maxLevel}
                            </span>
                          )}
                        </div>
                        <p
                          className={`mt-0.5 truncate text-[11px] leading-tight ${
                            equipped ? 'text-white/90' : 'text-[#18608c]/85'
                          }`}
                        >
                          {getModeSubtitle(modeId, level)}
                        </p>
                      </div>
                    </button>

                    {/* Unlock / Upgrade Action Button */}
                    {!isTap && (
                      <button
                        type="button"
                        disabled={!canAfford}
                        tabIndex={open ? 0 : -1}
                        data-testid={`upgrade-${modeId}`}
                        data-level={level}
                        data-cost={cost}
                        onClick={(e) => {
                          e.currentTarget.blur();
                          onUpgradeMode(modeId);
                        }}
                        className={`shrink-0 rounded-xl px-2.5 py-1.5 font-display text-[11px] font-bold tabular-nums whitespace-nowrap transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0878c8] ${
                          maxed
                            ? equipped
                              ? 'bg-white/25 text-white cursor-default'
                              : 'bg-emerald-500/15 text-[#15803d] cursor-default'
                            : canAfford
                              ? equipped
                                ? 'bg-white text-[#0560a6] shadow-sm cursor-pointer hover:scale-[1.03] active:scale-[0.98]'
                                : 'liquid-upgrade-btn-ready text-[#055a9e] cursor-pointer hover:scale-[1.03] active:scale-[0.98]'
                              : equipped
                                ? 'bg-white/18 text-white/75 cursor-not-allowed'
                                : 'bg-white/40 text-[#185c87]/65 cursor-not-allowed'
                        }`}
                      >
                        {maxed
                          ? 'Max'
                          : unlocked
                            ? `+ ${formatCompactNumber(cost)}`
                            : formatCompactNumber(cost)}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Section 2: Core Upgrades */}
          <section aria-label="Core upgrades">
            <div className="mb-1.5 flex items-center justify-between px-1">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#156496]/85">
                Core Upgrades
              </h3>
            </div>

            <div className="flex flex-col gap-1.5">
              {PASSIVE_UPGRADE_ORDER.map((id) => {
                const cfg = getUpgradeConfig(id);
                const level = progress.upgrades[id];
                const maxed = isUpgradeMaxed(id, level);
                const cost = getUpgradeCost(id, level);
                const canAfford = !maxed && progress.pops >= cost;

                return (
                  <button
                    key={id}
                    type="button"
                    disabled={!canAfford}
                    tabIndex={open ? 0 : -1}
                    data-testid={`upgrade-${id}`}
                    data-level={level}
                    data-cost={cost}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onBuyPassive(id);
                    }}
                    className={`liquid-upgrade-btn flex w-full items-center gap-2.5 rounded-2xl p-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0878c8] ${
                      canAfford
                        ? 'liquid-upgrade-btn-ready cursor-pointer text-[#053b66]'
                        : 'liquid-upgrade-btn-locked cursor-not-allowed text-[#0b4b78]/76'
                    }`}
                  >
                    <PassiveIcon id={id} />

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[13px] font-bold leading-tight whitespace-nowrap">
                          {cfg.name}
                        </span>
                        <span className="text-[10px] font-semibold text-[#156496] tabular-nums whitespace-nowrap">
                          Lv {level}/{cfg.maxLevel}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-[11px] text-[#18608c]/85 tabular-nums leading-tight">
                        {getPassiveSummary(id, level, cfg.maxLevel, worldSize, progress.upgrades.rarity, progress.upgrades.pins)}
                      </p>
                    </div>

                    <span
                      className={`shrink-0 rounded-xl px-2.5 py-1 font-display text-xs font-bold tabular-nums whitespace-nowrap ${
                        maxed
                          ? 'text-[#15803d]'
                          : canAfford
                            ? 'bg-white/80 text-[#0560a6] shadow-xs'
                            : 'text-[#1a5f8a]/70'
                      }`}
                    >
                      {maxed ? 'Max' : formatCompactNumber(cost)}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      </aside>
    </>
  );
};
