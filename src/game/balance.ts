import type {
  AnyUpgradeId,
  Bubble,
  EquipModeId,
  ModeLevels,
  PassiveUpgradeId,
  ProgressState,
  Rng,
  UnlockableModeId,
  UpgradeConfig,
  UpgradeLevels,
} from './types';

export const PASSIVE_UPGRADE_CONFIGS: Record<PassiveUpgradeId, UpgradeConfig> = {
  flow: {
    id: 'flow',
    name: 'Bubble Flow',
    baseCost: 10,
    growth: 1.46,
    maxLevel: 30,
  },
  value: {
    id: 'value',
    name: 'Pop Value',
    baseCost: 16,
    growth: 1.54,
    maxLevel: 30,
  },
  power: {
    id: 'power',
    name: 'Pop Power',
    baseCost: 22,
    growth: 1.56,
    maxLevel: 25,
  },
  rarity: {
    id: 'rarity',
    name: 'Prism Rarity',
    baseCost: 24,
    growth: 1.52,
    maxLevel: 25,
  },
  pins: {
    id: 'pins',
    name: 'Ceiling Spikes',
    baseCost: 30,
    growth: 1.55,
    maxLevel: 20,
  },
};

export const MODE_CONFIGS: Record<UnlockableModeId, UpgradeConfig> = {
  rapid: {
    id: 'rapid',
    name: 'Rapid',
    baseCost: 45,
    growth: 1.56,
    maxLevel: 20,
  },
  splash: {
    id: 'splash',
    name: 'Splash',
    baseCost: 75,
    growth: 1.58,
    maxLevel: 20,
  },
  chain: {
    id: 'chain',
    name: 'Chain',
    baseCost: 110,
    growth: 1.6,
    maxLevel: 20,
  },
};

export const PASSIVE_UPGRADE_ORDER: PassiveUpgradeId[] = [
  'flow',
  'value',
  'power',
  'rarity',
  'pins',
];
export const EQUIP_MODE_ORDER: EquipModeId[] = ['tap', 'rapid', 'splash', 'chain'];

export const PIN_LENGTH_PX = 38;
export const PIN_HALF_BASE_PX = 8.5;

export function formatCompactNumber(value: number): string {
  const n = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
  if (n < 10_000) return n.toLocaleString();
  if (n < 1_000_000) {
    const k = n / 1_000;
    return `${k >= 100 ? Math.round(k) : k.toFixed(1).replace(/\.0$/, '')}K`;
  }
  if (n < 1_000_000_000) {
    const m = n / 1_000_000;
    return `${m >= 100 ? Math.round(m) : m.toFixed(2).replace(/\.?0+$/, '')}M`;
  }
  const b = n / 1_000_000_000;
  return `${b >= 100 ? Math.round(b) : b.toFixed(2).replace(/\.?0+$/, '')}B`;
}

export function getUpgradeConfig(id: AnyUpgradeId): UpgradeConfig {
  if (id === 'flow' || id === 'value' || id === 'power' || id === 'rarity' || id === 'pins') {
    return PASSIVE_UPGRADE_CONFIGS[id];
  }
  return MODE_CONFIGS[id];
}

export function getUpgradeCost(id: AnyUpgradeId, currentLevel: number): number {
  const cfg = getUpgradeConfig(id);
  const safeLv = Math.max(0, Math.floor(currentLevel));
  return Math.round(cfg.baseCost * Math.pow(cfg.growth, safeLv));
}

export function isUpgradeMaxed(id: AnyUpgradeId, currentLevel: number): boolean {
  return currentLevel >= getUpgradeConfig(id).maxLevel;
}

/** Exponentially compounding Value multiplier: calm at start (1.0x -> 1.22x), massive at Lv 30 (~390x) */
export function getValueMultiplier(valueLevel: number): number {
  const lv = Math.max(0, Math.floor(valueLevel));
  if (lv === 0) return 1;
  const raw = Math.pow(1.22, lv);
  return raw < 10 ? Number(raw.toFixed(2)) : raw < 100 ? Number(raw.toFixed(1)) : Math.round(raw);
}

/** Pop damage per hit: 1 at Lv 0, scales smoothly to 69 at Lv 25 for shattering endgame megacrystals */
export function getPopDamage(powerLevel: number): number {
  const lv = Math.max(0, Math.floor(powerLevel));
  return 1 + lv + Math.floor(lv * lv * 0.07);
}

/**
 * Multi-hit Crystal-Core HP range scaled relative to player Pop Power so endgame crystals
 * always require multiple hits and maintain meaningful HP variance.
 */
export function getCrystalHpRange(
  powerLevel: number,
  tierLevel: number
): { minHp: number; maxHp: number } {
  const powerAnchor = Math.max(1, getPopDamage(powerLevel));
  const minHp = Math.max(2, Math.round(powerAnchor * 1.35 + 1));
  const maxHp = Math.max(
    minHp + 1,
    Math.round(powerAnchor * 2.4 + 2 + Math.min(20, Math.max(1, tierLevel)) * 0.25)
  );
  return { minHp, maxHp };
}

/** Reworked Rapid fire rate: calm 1.8/s at Lv 1 -> wild 26/s storm at Lv 20 */
export function getRapidFireRate(level: number): number {
  const lv = Math.max(0, Math.min(MODE_CONFIGS.rapid.maxLevel, Math.floor(level)));
  if (lv === 0) return 0;
  const raw = 1.8 + (lv - 1) * 0.62 + Math.pow(lv - 1, 1.52) * 0.14;
  return Number(Math.min(26, raw).toFixed(1));
}

/** Reworked Rapid sweeping aura radius around cursor/finger */
export function getRapidReach(level: number): number {
  const lv = Math.max(1, Math.min(MODE_CONFIGS.rapid.maxLevel, Math.floor(level)));
  return Math.round(46 + (lv - 1) * 5.8);
}

/** Simultaneous beams fired per Rapid tick at high levels */
export function getRapidBeams(level: number): number {
  if (level >= 14) return 3;
  if (level >= 7) return 2;
  return 1;
}

/** Expanding Splash wave radius: 92px at Lv 1 -> massive 340px screen wave at Lv 20 */
export function getSplashRadius(level: number): number {
  const lv = Math.max(1, Math.min(MODE_CONFIGS.splash.maxLevel, Math.floor(level)));
  return Math.round(92 + (lv - 1) * 13);
}

/** Max bubbles popped per Splash wave */
export function getSplashMaxHits(level: number): number {
  const lv = Math.max(1, Math.min(MODE_CONFIGS.splash.maxLevel, Math.floor(level)));
  return Math.min(24, 2 + lv + Math.floor(lv / 4));
}

/** Splash spawns a glowing echo aftershock wave at Lv 8+ */
export function hasSplashEcho(level: number): boolean {
  return level >= 8;
}

/** Prism Chain jump count per branch: 2 hops at Lv 1 -> 18 hops at Lv 20 */
export function getChainTargets(level: number): number {
  const lv = Math.max(1, Math.min(MODE_CONFIGS.chain.maxLevel, Math.floor(level)));
  return Math.min(18, 1 + Math.round(lv * 0.88));
}

/** Parallel forking Prism Chain branches at mid/endgame */
export function getChainBranches(level: number): number {
  if (level >= 13) return 3;
  if (level >= 6) return 2;
  return 1;
}

export function getChainJumpRange(level: number): number {
  const lv = Math.max(1, Math.min(MODE_CONFIGS.chain.maxLevel, Math.floor(level)));
  return Math.round(210 + (lv - 1) * 11);
}

export function getLevelTarget(level: number): number {
  const safeLevel = Math.max(1, Math.floor(level));
  if (safeLevel === 1) return 12;
  if (safeLevel === 2) return 28;
  if (safeLevel === 3) return 60;
  return Math.round(48 * Math.pow(1.48, safeLevel - 2));
}

export function getBubblePayout(bubble: Bubble, valueLevel: number): number {
  const mult = getValueMultiplier(valueLevel);
  return Math.max(1, Math.round(bubble.baseValue * mult));
}

export function computeLevelFromTotal(totalPopped: number): {
  level: number;
  popsInLevel: number;
  levelTarget: number;
} {
  const cleanTotal = Number.isFinite(totalPopped) ? Math.max(0, Math.floor(totalPopped)) : 0;
  let remaining = cleanTotal;
  let level = 1;
  let target = getLevelTarget(level);

  while (target > 0 && Number.isFinite(target) && remaining >= target) {
    remaining -= target;
    level += 1;
    target = getLevelTarget(level);
  }

  return {
    level,
    popsInLevel: remaining,
    levelTarget: Number.isFinite(target) && target > 0 ? target : Math.max(1, remaining),
  };
}

export function computeProgressState(
  pops: number,
  totalPopped: number,
  upgrades: UpgradeLevels,
  modes: ModeLevels,
  equippedMode: EquipModeId
): ProgressState {
  const cleanPops = Number.isFinite(pops) ? Math.max(0, Math.floor(pops)) : 0;
  const cleanTotal = Number.isFinite(totalPopped) ? Math.max(0, Math.floor(totalPopped)) : 0;
  const { level, popsInLevel, levelTarget } = computeLevelFromTotal(cleanTotal);

  return {
    pops: cleanPops,
    totalPopped: cleanTotal,
    level,
    popsInLevel,
    levelTarget,
    ratio: levelTarget > 0 ? Math.min(1, popsInLevel / levelTarget) : 0,
    upgrades: { ...upgrades },
    modes: { ...modes },
    equippedMode,
  };
}

/**
 * Calm, unhurried start (5-8 bubbles at Lv 0) -> dense, exhilarating bubble storm (up to 96) at Lv 30!
 */
export function getTargetBubbleCount(width: number, height: number, flowLevel = 0): number {
  const area = Math.max(1, width * height);
  const base = Math.max(5, Math.min(8, Math.round(area / 170000)));
  const lv = Math.max(0, Math.floor(flowLevel));
  const bonus = Math.round(lv * 2.1 + lv * lv * 0.042);
  return Math.min(96, base + bonus);
}

export function getBubbleLiveHue(bubble: Bubble, time: number): number {
  if (bubble.rarity <= 0 || bubble.hueSpan <= 0) {
    return bubble.hueStart;
  }
  if (bubble.rarity >= 0.72) {
    return (bubble.hueStart + time * bubble.colorSpeed * 42) % 360;
  }
  const wave = 0.5 + 0.5 * Math.sin(time * bubble.colorSpeed + bubble.colorPhase);
  return (bubble.hueStart + wave * bubble.hueSpan + 360) % 360;
}

export function rollBubbleSpectrum(
  rarityLevel: number,
  rng: Rng = Math.random
): {
  rarity: number;
  baseValue: number;
  hueStart: number;
  hueSpan: number;
  colorSpeed: number;
} {
  const lv = Math.max(0, Math.floor(rarityLevel));
  if (lv === 0) {
    return { rarity: 0, baseValue: 1, hueStart: 196, hueSpan: 0, colorSpeed: 0 };
  }

  const prismChance = Math.min(0.92, 0.22 + (lv - 1) * 0.032);
  if (rng() > prismChance) {
    return { rarity: 0, baseValue: 1, hueStart: 196, hueSpan: 0, colorSpeed: 0 };
  }

  const maxSpectrum = Math.min(1, 0.22 + (lv - 1) * 0.036);
  const rarity = Math.min(1, 0.08 + Math.pow(rng(), 1.38) * (maxSpectrum - 0.08));
  const rarityScale = 4 + lv * 2.8 + Math.pow(lv, 1.55) * 0.75;
  const baseValue = Math.max(2, Math.round(1 + Math.pow(rarity, 1.72) * rarityScale));

  let hueStart: number;
  let hueSpan: number;
  let colorSpeed: number;

  if (rarity < 0.34) {
    const t = (rarity - 0.08) / 0.26;
    hueStart = 165 - t * 48;
    hueSpan = 46 + t * 24;
    colorSpeed = 0.9 + rng() * 0.5;
  } else if (rarity < 0.62) {
    const t = (rarity - 0.34) / 0.28;
    hueStart = 48 - t * 44;
    hueSpan = 56 + t * 34;
    colorSpeed = 1.05 + rng() * 0.55;
  } else if (rarity < 0.72) {
    const t = (rarity - 0.62) / 0.1;
    hueStart = 330 - t * 48;
    hueSpan = 72 + t * 30;
    colorSpeed = 1.2 + rng() * 0.5;
  } else {
    hueStart = rng() * 360;
    hueSpan = 360;
    colorSpeed = 1.45 + rng() * 0.65;
  }

  return { rarity, baseValue, hueStart, hueSpan, colorSpeed };
}
