import type {
  AnyUpgradeId,
  Bubble,
  EquipModeId,
  ModeLevels,
  PassiveUpgradeId,
  ProgressState,
  Rng,
  UpgradeConfig,
  UpgradeLevels,
} from './types';

export const PASSIVE_UPGRADE_CONFIGS: Record<PassiveUpgradeId, UpgradeConfig> = {
  flow: {
    id: 'flow',
    name: 'Bubble Flow',
    baseCost: 12,
    growth: 1.64,
    maxLevel: 30,
  },
  value: {
    id: 'value',
    name: 'Pop Value',
    baseCost: 22,
    growth: 1.73,
    maxLevel: 30,
  },
  fresh: {
    id: 'fresh',
    name: 'Fresh Catch',
    baseCost: 32,
    growth: 1.7,
    maxLevel: 20,
  },
  power: {
    id: 'power',
    name: 'Pop Power',
    baseCost: 42,
    growth: 1.68,
    maxLevel: 25,
  },
  rarity: {
    id: 'rarity',
    name: 'Prism Rarity',
    baseCost: 48,
    growth: 1.72,
    maxLevel: 25,
  },
  pins: {
    id: 'pins',
    name: 'Sky Spikes',
    baseCost: 45,
    growth: 1.74,
    maxLevel: 20,
  },
  spikeBonus: {
    id: 'spikeBonus',
    name: 'Spike Bonus',
    baseCost: 900,
    growth: 2,
    maxLevel: 15,
  },
  streak: {
    id: 'streak',
    name: 'Pop Streak',
    baseCost: 400,
    growth: 2,
    maxLevel: 20,
  },
  bounty: {
    id: 'bounty',
    name: 'Boss Bounty',
    baseCost: 1500,
    growth: 2.3,
    maxLevel: 15,
  },
  fever: {
    id: 'fever',
    name: 'Bubble Fever',
    baseCost: 25000,
    growth: 1.95,
    maxLevel: 15,
  },
};

export const MODE_CONFIGS: Record<EquipModeId, UpgradeConfig> = {
  tap: {
    id: 'tap',
    name: 'Tap',
    baseCost: 250,
    growth: 1.8,
    maxLevel: 20,
  },
  rapid: {
    id: 'rapid',
    name: 'Rapid',
    baseCost: 190,
    growth: 1.76,
    maxLevel: 20,
  },
  chain: {
    id: 'chain',
    name: 'Chain',
    baseCost: 2400,
    growth: 1.8,
    maxLevel: 20,
  },
};

export const PASSIVE_UPGRADE_ORDER: PassiveUpgradeId[] = [
  'flow',
  'value',
  'fresh',
  'power',
  'rarity',
  'pins',
  'spikeBonus',
  'streak',
  'bounty',
  'fever',
];
export const EQUIP_MODE_ORDER: EquipModeId[] = ['tap', 'rapid', 'chain'];

/** Poppers the player can use, in the order the switch button goes through them */
export function getUnlockedModes(modes: ModeLevels): EquipModeId[] {
  return EQUIP_MODE_ORDER.filter((id) => id === 'tap' || modes[id] > 0);
}

export function getNextMode(modes: ModeLevels, current: EquipModeId): EquipModeId {
  const unlocked = getUnlockedModes(modes);
  return unlocked[(unlocked.indexOf(current) + 1) % unlocked.length];
}

export const CRYSTAL_UNLOCK_RARITY_LEVEL = 3;
export const BOSS_UNLOCK_RARITY_LEVEL = 5;

export function formatCompactNumber(value: number): string {
  const n = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
  if (n < 10_000) return n.toLocaleString();
  // Switch units where rounding would otherwise print "1000K" / "1000M"
  if (n < 999_500) {
    const k = n / 1_000;
    return `${k >= 100 ? Math.round(k) : k.toFixed(1).replace(/\.0$/, '')}K`;
  }
  if (n < 999_500_000) {
    const m = n / 1_000_000;
    return `${m >= 100 ? Math.round(m) : m.toFixed(2).replace(/\.?0+$/, '')}M`;
  }
  const b = n / 1_000_000_000;
  return `${b >= 100 ? Math.round(b) : b.toFixed(2).replace(/\.?0+$/, '')}B`;
}

export function getUpgradeConfig(id: AnyUpgradeId): UpgradeConfig {
  if (id !== 'tap' && id !== 'rapid' && id !== 'chain') {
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

/** True once every upgrade and every popper style is at its top level */
export function isEverythingMaxed(upgrades: UpgradeLevels, modes: ModeLevels): boolean {
  return (
    PASSIVE_UPGRADE_ORDER.every((id) => isUpgradeMaxed(id, upgrades[id])) &&
    EQUIP_MODE_ORDER.every((id) => isUpgradeMaxed(id, modes[id]))
  );
}

/**
 * Simulation-tuned compounding Value multiplier:
 * 1.16^lv with a crisp ×1.14 milestone bump every 10 levels (~127x at Lv 30).
 */
export function getValueMultiplier(valueLevel: number): number {
  const lv = Math.max(0, Math.floor(valueLevel));
  if (lv === 0) return 1;
  const milestone = Math.pow(1.14, Math.floor(lv / 10));
  const raw = Math.pow(1.16, lv) * milestone;
  return raw < 10 ? Number(raw.toFixed(2)) : raw < 100 ? Number(raw.toFixed(1)) : Math.round(raw);
}

/**
 * Fresh Catch bonus payout added at the very bottom near the hills (manual pops only):
 * 0 at Lv 0, +25% (1.25×) at Lv 1, scaling up to +249% (3.49×) at Lv 20.
 */
export function getFreshCatchMaxBonus(freshLevel: number): number {
  const lv = Math.max(0, Math.min(PASSIVE_UPGRADE_CONFIGS.fresh.maxLevel, Math.floor(freshLevel)));
  if (lv === 0) return 0;
  return Number((0.25 + (lv - 1) * 0.118).toFixed(2));
}

export function getFreshCatchMultiplier(
  bubbleY: number,
  worldHeight: number,
  freshLevel: number,
  isManual: boolean
): number {
  if (!isManual || freshLevel <= 0) return 1;
  const h = Math.max(1, worldHeight);
  const topBand = h * 0.28;
  const bottomBand = h * 0.92;
  const depthRatio = Math.max(0, Math.min(1, (bubbleY - topBand) / Math.max(1, bottomBand - topBand)));
  return 1 + getFreshCatchMaxBonus(freshLevel) * depthRatio;
}

/** Hits in a row that earn the full Pop Streak bonus */
export const STREAK_FULL_HITS = 50;
/** Seconds without a hit before the streak starts to drain */
export const STREAK_GRACE_SECONDS = 2.5;
export const STREAK_DRAIN_PER_SECOND = 20;
/** Share of the streak kept after a missed tap */
export const STREAK_MISS_KEEP = 2 / 3;
/** Rapid's auto-fire builds the streak like a steady tapper, however fast it shoots */
export const RAPID_STREAK_HITS_PER_SECOND = 2.5;

/** Largest Pop Streak income bonus: +2.5% per level, +50% at Lv 20 */
export function getStreakMaxBonus(streakLevel: number): number {
  const lv = Math.max(0, Math.min(PASSIVE_UPGRADE_CONFIGS.streak.maxLevel, Math.floor(streakLevel)));
  return lv * 0.025;
}

export function getStreakMultiplier(streakLevel: number, hits: number): number {
  return 1 + getStreakMaxBonus(streakLevel) * Math.max(0, Math.min(1, hits / STREAK_FULL_HITS));
}

/** Fever meter size. One hit adds 1, or up to 2 on a full streak. */
export const FEVER_METER_FULL = 260;

/** Payout multiplier while Bubble Fever runs: 2.1x at Lv 1 -> 3.5x at Lv 15 */
export function getFeverMultiplier(feverLevel: number): number {
  if (feverLevel <= 0) return 1;
  return Number((2 + Math.min(PASSIVE_UPGRADE_CONFIGS.fever.maxLevel, Math.floor(feverLevel)) * 0.1).toFixed(1));
}

/** Bubble Fever length: 6.3s at Lv 1 -> 10.5s at Lv 15 */
export function getFeverSeconds(feverLevel: number): number {
  if (feverLevel <= 0) return 0;
  return 6 + Math.min(PASSIVE_UPGRADE_CONFIGS.fever.maxLevel, Math.floor(feverLevel)) * 0.3;
}

/** Boss Bounty: a boss pays at least this many seconds of recent income */
export function getBossBountySeconds(bountyLevel: number): number {
  return Math.max(0, Math.min(PASSIVE_UPGRADE_CONFIGS.bounty.maxLevel, Math.floor(bountyLevel)));
}

/** Pop damage per hit: 1 at Lv 0, scales smoothly to 69 at Lv 25 for shattering endgame crystals & bosses */
export function getPopDamage(powerLevel: number): number {
  const lv = Math.max(0, Math.floor(powerLevel));
  return 1 + lv + Math.floor(lv * lv * 0.07);
}

/**
 * Crystal Orb spawn chance gated behind Prism Rarity Lv 3+:
 * 0% at Lv 0..2, starts rare (2.8%) at Lv 3, climbs smoothly to 16% at Lv 25.
 */
export function getCrystalSpawnChance(rarityLevel: number): number {
  const lv = Math.max(0, Math.floor(rarityLevel));
  if (lv < CRYSTAL_UNLOCK_RARITY_LEVEL) return 0;
  return Math.min(0.16, 0.028 + (lv - CRYSTAL_UNLOCK_RARITY_LEVEL) * 0.006);
}

/** Bubble Flow level that brings the first swift bubbles */
export const SWIFT_UNLOCK_FLOW_LEVEL = 5;
export const SWIFT_VALUE = 2;

/** Share of new bubbles that are swift: 4% at Flow Lv 5 -> 10% at Lv 30 */
export function getSwiftSpawnChance(flowLevel: number): number {
  const lv = Math.max(0, Math.floor(flowLevel));
  if (lv < SWIFT_UNLOCK_FLOW_LEVEL) return 0;
  return Math.min(0.1, 0.04 + (lv - SWIFT_UNLOCK_FLOW_LEVEL) * 0.0024);
}

/**
 * Swift bubbles shoot up out of the crowd, then coast: 7.3 times the usual speed at the bottom
 * of the screen, 2.8 times halfway up and 1.3 times at the top, where they are easy to tap.
 */
export function getSwiftSpeed(y: number, worldHeight: number): number {
  const depth = Math.max(0, Math.min(1, y / Math.max(1, worldHeight)));
  return 1.3 + 6 * depth * depth;
}

/** Prism Rarity level that brings the first shell bubbles */
export const SHELL_UNLOCK_RARITY_LEVEL = 7;
/** Shell bubbles pop high up, where Fresh Catch pays little, so this has to make up for that too */
export const SHELL_VALUE = 5;

/** Share of new bubbles that carry a shell: 3% at Rarity Lv 7 -> 6.6% at Lv 25 */
export function getShellSpawnChance(rarityLevel: number): number {
  const lv = Math.max(0, Math.floor(rarityLevel));
  if (lv < SHELL_UNLOCK_RARITY_LEVEL) return 0;
  return Math.min(0.066, 0.03 + (lv - SHELL_UNLOCK_RARITY_LEVEL) * 0.002);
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
  const minHp = Math.max(2, Math.round(powerAnchor * 1.45 + 1));
  const maxHp = Math.max(
    minHp + 1,
    Math.round(powerAnchor * 2.55 + 2 + Math.min(20, Math.max(1, tierLevel)) * 0.2)
  );
  return { minHp, maxHp };
}

export function isBossUnlocked(rarityLevel: number): boolean {
  return Math.max(0, Math.floor(rarityLevel)) >= BOSS_UNLOCK_RARITY_LEVEL;
}

export function getBossSpawnInterval(rarityLevel: number): number {
  const lv = Math.max(0, Math.floor(rarityLevel));
  return Math.max(30, 48 - Math.max(0, lv - BOSS_UNLOCK_RARITY_LEVEL) * 0.8);
}

export function getBossHp(powerLevel: number, rarityLevel: number): number {
  const dmg = Math.max(1, getPopDamage(powerLevel));
  const rarityFactor = Math.min(
    3.5,
    Math.max(0, Math.floor(rarityLevel) - BOSS_UNLOCK_RARITY_LEVEL) * 0.18
  );
  return Math.max(13, Math.round(dmg * (8.5 + rarityFactor * 1.5)));
}

/** Lifetime pops that bring the first Titan: about 5 minutes in, often before owning Rapid */
export const TITAN_UNLOCK_TOTAL_POPS = 700;
/** Seconds a Titan takes to drift up the whole screen, whatever the screen size */
export const TITAN_CROSSING_SECONDS = 70;
/** Seconds from unlocking Titans, or from opening the game, to the first one */
export const TITAN_FIRST_ARRIVAL = 20;
/** Seconds between one Titan leaving or shattering and the next arriving */
export const TITAN_SPAWN_INTERVAL = 80;
/**
 * Health of early Titans. It stays put while damage per hit grows, so the first one gets away
 * from tapping and the rematch falls to a few Rapid levels.
 */
export const TITAN_STARTING_HP = 1200;

export function isTitanUnlocked(totalPopped: number): boolean {
  return totalPopped >= TITAN_UNLOCK_TOTAL_POPS;
}

/**
 * Hits a Titan is scaled to survive: 74 up to Rarity Lv 6 -> 483 at Lv 25.
 * Grows with Rapid's fire rate at similar spending, so one steady hold takes about 20-30s.
 */
export function getTitanHits(rarityLevel: number): number {
  const past = Math.max(0, Math.floor(rarityLevel) - 6);
  return Math.round(74 + past * 12 + past * past * 0.5);
}

export function getTitanHp(powerLevel: number, rarityLevel: number): number {
  return Math.max(TITAN_STARTING_HP, getPopDamage(powerLevel) * getTitanHits(rarityLevel));
}

/** Titan jackpot before Value: twice the regular boss at Rarity Lv 0 -> 8 times from Lv 6 */
export function getTitanBaseValue(rarityLevel: number, powerLevel: number): number {
  const scale = Math.min(8, 2 + Math.max(0, Math.floor(rarityLevel)));
  return getBossBaseValue(rarityLevel, powerLevel) * scale;
}

/** Share of the jackpot paid for wearing a Titan all the way down without shattering it */
export const TITAN_ESCAPE_SHARE = 0.3;

/** A Titan pays at least this many seconds of recent income: 25 with no Boss Bounty -> 47.5 at Lv 15 */
export function getTitanPayoutSeconds(bountyLevel: number): number {
  return 25 + getBossBountySeconds(bountyLevel) * 1.5;
}

export function getBossBaseValue(rarityLevel: number, powerLevel: number): number {
  const rar = Math.max(BOSS_UNLOCK_RARITY_LEVEL, Math.floor(rarityLevel));
  const pow = Math.max(0, Math.floor(powerLevel));
  const spectrumAnchor = 4 + rar * 2.8 + Math.pow(rar, 1.45) * 0.8;
  return Math.max(30, Math.round(spectrumAnchor * (16 + Math.min(14, pow * 0.55))));
}

function clampSpikeLevel(pinsLevel: number): number {
  return Math.max(1, Math.min(PASSIVE_UPGRADE_CONFIGS.pins.maxLevel, Math.floor(pinsLevel)));
}

/** Levels at which another Sky Spike joins the sky */
const SPIKE_COUNT_LEVELS = [1, 3, 6, 10, 14, 18];

/** Sky Spike count: 1 at Lv 1 -> 6 at Lv 18 */
export function getSpikeCount(pinsLevel: number): number {
  return SPIKE_COUNT_LEVELS.filter((lv) => pinsLevel >= lv).length;
}

/** Star points per spike; each pierce uses one up */
export const SPIKE_TIP_COUNT = 4;

/**
 * Seconds a spike needs to regrow one spent tip: 4s at Lv 1 -> 0.82s at Lv 20.
 * This caps what spikes earn on their own at roughly half the sky.
 */
export function getSpikeRegrowSeconds(pinsLevel: number): number {
  return 4 * Math.pow(0.92, clampSpikeLevel(pinsLevel) - 1);
}

/** Fraction of a used-up tip regrown by every bubble the player pops: 0.3 at Lv 1 -> 0.6 at Lv 20 */
export function getSpikeChargePerPop(pinsLevel: number): number {
  return 0.3 + (clampSpikeLevel(pinsLevel) - 1) * 0.0158;
}

export function getSpikeReach(pinsLevel: number): number {
  return 25 + (clampSpikeLevel(pinsLevel) - 1) * 0.4;
}

/** Top sideways speed (px/s) while a spike lines up with a rising bubble */
export function getSpikeGlideSpeed(pinsLevel: number): number {
  return 60 + (clampSpikeLevel(pinsLevel) - 1) * 9;
}

export function getSpikeDamage(pinsLevel: number, powerLevel: number): number {
  const lv = Math.max(0, Math.floor(pinsLevel));
  return Math.max(1, Math.round(getPopDamage(powerLevel) * (0.8 + lv * 0.05)));
}

/** What a bubble popped by a gold spike tip pays: 2x at Lv 1 -> 12x at Lv 15 */
export function getSpikeBonusMultiplier(bonusLevel: number): number {
  const lv = Math.max(0, Math.min(PASSIVE_UPGRADE_CONFIGS.spikeBonus.maxLevel, Math.floor(bonusLevel)));
  return lv === 0 ? 1 : Number((2 + ((lv - 1) * 10) / 14).toFixed(1));
}

/** Seconds a tip stays gold, so the bonus needs steady popping */
export const GOLD_TIP_SECONDS = 1.5;

/**
 * Most tips per second Rapid can turn gold. Its rapid pops would otherwise keep nearly every
 * tip gold and stretch its late lead over Chain.
 */
export const RAPID_GOLD_TIPS_PER_SECOND = 5;

/** A gold tip also pops the nearest bubbles around its spike, at the same bonus */
export const GOLD_BURST_RADIUS = 90;
export const GOLD_BURST_HITS = 2;

/** Seconds of recent tapping that count toward the tapping pace */
export const TAP_PACE_SECONDS = 2.5;
/** Hits per second by hand that earn the full Tap multiplier */
export const TAP_FULL_PACE = 6;

/** Largest Tap multiplier: 2x at Lv 1 -> 21x at Lv 20 */
export function getTapMaxMultiplier(tapLevel: number): number {
  return 1 + Math.max(0, Math.min(MODE_CONFIGS.tap.maxLevel, Math.floor(tapLevel)));
}

/** Tap pays by effort: the multiplier follows how fast the player is landing taps */
export function getTapMultiplier(tapLevel: number, pace: number): number {
  const effort = Math.max(0, Math.min(1, pace / TAP_FULL_PACE));
  return 1 + (getTapMaxMultiplier(tapLevel) - 1) * effort;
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

/** Extra payout per jump, so the tail of a long chain is worth the most */
export const CHAIN_BONUS_PER_JUMP = 0.02;

/** What the nth bubble a chain jumps to pays, counting jumps across all forks */
export function getChainJumpMultiplier(jump: number): number {
  return 1 + Math.max(0, jump) * CHAIN_BONUS_PER_JUMP;
}

export function getLevelTarget(level: number): number {
  const safeLevel = Math.max(1, Math.floor(level));
  if (safeLevel === 1) return 15;
  if (safeLevel === 2) return 36;
  if (safeLevel === 3) return 80;
  return Math.round(62 * Math.pow(1.52, safeLevel - 2));
}

export function getBubblePayout(bubble: Bubble, valueLevel: number, freshMult = 1): number {
  const mult = getValueMultiplier(valueLevel);
  return Math.max(1, Math.round(bubble.baseValue * mult * Math.max(1, freshMult)));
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
 * Calm, unhurried start (5-8 bubbles at Lv 0) -> dense, exhilarating bubble storm (up to 92) at Lv 30.
 */
export function getTargetBubbleCount(width: number, height: number, flowLevel = 0): number {
  const area = Math.max(1, width * height);
  const base = Math.max(5, Math.min(8, Math.round(area / 170000)));
  const lv = Math.max(0, Math.floor(flowLevel));
  const bonus = Math.round(lv * 2.1 + lv * lv * 0.025);
  return Math.min(92, base + bonus);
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

  const prismChance = Math.min(0.86, 0.16 + (lv - 1) * 0.029);
  if (rng() > prismChance) {
    return { rarity: 0, baseValue: 1, hueStart: 196, hueSpan: 0, colorSpeed: 0 };
  }

  const maxSpectrum = Math.min(1, 0.2 + (lv - 1) * 0.034);
  const rarity = Math.min(1, 0.08 + Math.pow(rng(), 1.38) * (maxSpectrum - 0.08));
  const rarityScale = 2.8 + lv * 1.9 + Math.pow(lv, 1.48) * 0.5;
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
