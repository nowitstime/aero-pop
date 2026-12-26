import {
  computeLevelFromTotal,
  computeProgressState,
  FEVER_METER_FULL,
  getBossBaseValue,
  getBossBountySeconds,
  getFeverMultiplier,
  getFeverSeconds,
  getStreakMultiplier,
  RAPID_GOLD_TIPS_PER_SECOND,
  RAPID_STREAK_HITS_PER_SECOND,
  STREAK_DRAIN_PER_SECOND,
  STREAK_FULL_HITS,
  STREAK_GRACE_SECONDS,
  STREAK_MISS_KEEP,
  getBossHp,
  getBossSpawnInterval,
  getBubbleLiveHue,
  getBubblePayout,
  getChainBranches,
  getChainJumpMultiplier,
  getChainJumpRange,
  getChainTargets,
  getCrystalHpRange,
  getCrystalSpawnChance,
  getFreshCatchMultiplier,
  getPopDamage,
  getRapidBeams,
  getRapidFireRate,
  getRapidReach,
  getShellSpawnChance,
  getSpikeBonusMultiplier,
  GOLD_BURST_HITS,
  GOLD_BURST_RADIUS,
  GOLD_TIP_SECONDS,
  getSpikeChargePerPop,
  getSpikeCount,
  getSpikeDamage,
  getSpikeGlideSpeed,
  getSpikeReach,
  getSpikeRegrowSeconds,
  getSwiftSpawnChance,
  getSwiftSpeed,
  getTargetBubbleCount,
  getTapMultiplier,
  getTitanBaseValue,
  getTitanHp,
  getTitanPayoutSeconds,
  getUpgradeCost,
  isBossUnlocked,
  isTitanUnlocked,
  isUpgradeMaxed,
  MODE_CONFIGS,
  PASSIVE_UPGRADE_CONFIGS,
  rollBubbleSpectrum,
  SHELL_VALUE,
  SPIKE_TIP_COUNT,
  SWIFT_VALUE,
  TAP_PACE_SECONDS,
  TITAN_CROSSING_SECONDS,
  TITAN_ESCAPE_SHARE,
  TITAN_FIRST_ARRIVAL,
  TITAN_SPAWN_INTERVAL,
} from './balance';
import {
  createEmptyArc,
  createEmptyChainHop,
  createEmptyCue,
  createEmptyDroplet,
  createEmptyRapidBeam,
  createEmptyRing,
  enqueueChainHop,
  MAX_ARCS,
  MAX_CHAIN_QUEUE,
  MAX_CUES,
  MAX_DROPLETS,
  MAX_RAPID_BEAMS,
  MAX_RINGS,
  spawnChainArc,
  spawnCrackSparks,
  spawnPayoutCue,
  spawnPopEffects,
  spawnRapidBeam,
  spawnShellOpening,
  spawnTapRipple,
} from './effects';
import { sanitizeNonNegInt } from './storage';
import type {
  Bubble,
  BubbleKind,
  BubbleWorld,
  BuyUpgradeResult,
  EquipModeId,
  ModeLevels,
  PassiveUpgradeId,
  PopResult,
  ProgressState,
  Rng,
  SavedGameData,
  SkySpike,
  SoundEvent,
  StepResult,
  UpgradeLevels,
} from './types';

const HIT_PADDING_PX = 10;

function clampX(x: number, radius: number, width: number): number {
  const pad = Math.max(14, radius * 0.85);
  return Math.max(pad, Math.min(width - pad, x));
}

function getWorldLevel(world: BubbleWorld): number {
  if (world.cachedTotalPopped !== world.totalPopped) {
    world.cachedLevel = computeLevelFromTotal(world.totalPopped).level;
    world.cachedTotalPopped = world.totalPopped;
  }
  return world.cachedLevel;
}

export function getWorldSnapshot(world: BubbleWorld): ProgressState {
  const snap = computeProgressState(
    world.pops,
    world.totalPopped,
    world.upgrades,
    world.modes,
    world.equippedMode
  );
  world.cachedLevel = snap.level;
  world.cachedTotalPopped = world.totalPopped;
  return snap;
}

/**
 * Splits the upper sky into one patrol lane per Sky Spike, just beneath the HUD.
 * Existing spikes keep their position and tips when the count or window size changes.
 */
export function syncSpikes(world: BubbleWorld): void {
  const count = getSpikeCount(world.upgrades.pins);
  const reach = getSpikeReach(world.upgrades.pins);
  const laneWidth = world.width / Math.max(1, count);
  // Clear of the Upgrades button, which floats over the top right corner and sits lower on phones
  const topBand = Math.max(world.width < 640 ? 196 : 165, world.height * 0.19);
  const stagger = Math.max(56, world.height * 0.075);
  const next: SkySpike[] = [];

  for (let i = 0; i < count; i++) {
    const baseX = laneWidth * (i + 0.5);
    const baseY = topBand + (i % 2 === 0 ? 0 : stagger);
    const prev = world.pins[i];
    const spike: SkySpike = {
      id: i + 1,
      baseX,
      baseY,
      laneHalf: laneWidth / 2,
      x: prev ? prev.x : baseX,
      y: prev ? prev.y : baseY,
      vx: prev ? prev.vx : 0,
      reach,
      angle: prev ? prev.angle : i * 0.65,
      spinSpeed: (i % 2 === 0 ? 1 : -1) * (0.42 + (i % 3) * 0.12),
      spinBoost: prev ? prev.spinBoost : 0,
      bobAmp: 5 + (i % 3) * 2,
      bobSpeed: 0.72 + (i % 3) * 0.16,
      bobPhase: i * 0.9,
      recoil: prev ? prev.recoil : 0,
      recoilV: prev ? prev.recoilV : 0,
      tips: Array.from({ length: SPIKE_TIP_COUNT }, (_, k) => prev?.tips[k] ?? 1),
      goldTips: Array.from({ length: SPIKE_TIP_COUNT }, (_, k) => prev?.goldTips[k] ?? 0),
      flash: prev ? prev.flash : 0,
    };
    spike.x = clampToLane(spike, spike.x);
    next.push(spike);
  }
  world.pins = next;
}

function clampToLane(spike: SkySpike, x: number): number {
  const half = Math.max(0, spike.laneHalf - spike.reach);
  return Math.max(spike.baseX - half, Math.min(spike.baseX + half, x));
}

/** Grows the most advanced unfinished tip, so spikes sharpen one tip at a time */
function growSpikeTip(spike: SkySpike, amount: number): void {
  let best = -1;
  for (let k = 0; k < spike.tips.length; k++) {
    if (spike.tips[k] < 1 && (best === -1 || spike.tips[k] > spike.tips[best])) best = k;
  }
  if (best !== -1) spike.tips[best] = Math.min(1, spike.tips[best] + amount);
}

/** Each bubble the player pops sharpens the bluntest spike */
function chargeSpikesFromPop(world: BubbleWorld): void {
  let bluntest: SkySpike | null = null;
  let lowest = Infinity;
  for (const spike of world.pins) {
    let sharpness = 0;
    for (const tip of spike.tips) sharpness += tip;
    if (sharpness < spike.tips.length && sharpness < lowest) {
      lowest = sharpness;
      bluntest = spike;
    }
  }
  if (!bluntest) return;
  growSpikeTip(bluntest, getSpikeChargePerPop(world.upgrades.pins));
  bluntest.flash = Math.max(bluntest.flash, 0.4);
}

/** With Spike Bonus, each bubble the player pops turns one sharp tip gold */
function gildSpikeTip(world: BubbleWorld): void {
  if (world.upgrades.spikeBonus <= 0) return;
  const isRapid = world.equippedMode === 'rapid';
  if (isRapid && world.rapidGoldCooldown > 0) return;
  let plainest: SkySpike | null = null;
  let fewestGold = SPIKE_TIP_COUNT;
  for (const spike of world.pins) {
    const gold = spike.goldTips.filter((left) => left > 0).length;
    if (gold < fewestGold && spike.tips.some((tip, k) => tip >= 1 && spike.goldTips[k] <= 0)) {
      fewestGold = gold;
      plainest = spike;
    }
  }
  if (!plainest) return;
  const { tips, goldTips } = plainest;
  if (isRapid) world.rapidGoldCooldown = 1 / RAPID_GOLD_TIPS_PER_SECOND;
  goldTips[tips.findIndex((tip, k) => tip >= 1 && goldTips[k] <= 0)] = GOLD_TIP_SECONDS;
}

/** The next bubble due to rise past this spike inside its lane */
function findSpikeTarget(world: BubbleWorld, spike: SkySpike): Bubble | null {
  const lookAhead = world.height * 0.34;
  let best: Bubble | null = null;
  for (const b of world.bubbles) {
    if (isShellClosed(b) || b.pinImmuneTimer > 0 || Math.abs(b.x - spike.baseX) > spike.laneHalf) continue;
    const below = b.y - spike.y;
    if (below < -b.radius || below > lookAhead) continue;
    if (!best || b.y < best.y) best = b;
  }
  return best;
}

function stepSpikes(
  world: BubbleWorld,
  dt: number,
  enableActivePlay: boolean,
  reducedMotion: boolean
): void {
  world.rapidGoldCooldown = Math.max(0, world.rapidGoldCooldown - dt);
  const motionScale = reducedMotion ? 0.25 : 1;
  const glideSpeed = getSpikeGlideSpeed(world.upgrades.pins);
  const growth = dt / getSpikeRegrowSeconds(world.upgrades.pins);

  for (const spike of world.pins) {
    growSpikeTip(spike, growth);
    for (let k = 0; k < spike.goldTips.length; k++) {
      spike.goldTips[k] = Math.max(0, spike.goldTips[k] - dt);
    }

    const armed = enableActivePlay && spike.tips.some((tip) => tip >= 1);
    const target = armed ? findSpikeTarget(world, spike) : null;
    const goalX = clampToLane(spike, target ? target.x : spike.baseX);
    const maxSpeed = target ? glideSpeed : glideSpeed * 0.35;
    const wantedVx = Math.max(-maxSpeed, Math.min(maxSpeed, (goalX - spike.x) * 3.5));
    spike.vx += (wantedVx - spike.vx) * Math.min(1, dt * 7);
    spike.x = clampToLane(spike, spike.x + spike.vx * dt);
    spike.y =
      spike.baseY +
      Math.cos(world.time * spike.bobSpeed + spike.bobPhase) * spike.bobAmp * motionScale +
      spike.recoil * motionScale;
    spike.recoilV += (-150 * spike.recoil - 13 * spike.recoilV) * dt;
    spike.recoil += spike.recoilV * dt;

    spike.angle += (spike.spinSpeed + spike.spinBoost) * motionScale * dt;
    if (spike.spinBoost > 0) spike.spinBoost = Math.max(0, spike.spinBoost - dt * 5.2);
    if (spike.flash > 0) spike.flash = Math.max(0, spike.flash - dt * 3.4);
  }
}

/**
 * Spawns a regular bubble, sleek micro-jewel, or (at Prism Rarity Lv 3+) a faceted Crystal Orb.
 */
export function createBubble(
  world: BubbleWorld,
  rng: Rng = Math.random,
  initialY?: number
): Bubble {
  const isCompact = world.width < 640;
  const spectrum = rollBubbleSpectrum(world.upgrades.rarity, rng);

  const snapLevel = getWorldLevel(world);
  const crystalChance = getCrystalSpawnChance(world.upgrades.rarity);
  const isCrystal = crystalChance > 0 && rng() < crystalChance;

  // Bubbles placed straight onto the screen are always ordinary: these two earn their looks by rising
  const canBeSpecial = !isCrystal && initialY === undefined;
  const shellChance = canBeSpecial ? getShellSpawnChance(world.upgrades.rarity) : 0;
  const hasShell = shellChance > 0 && rng() < shellChance;
  const swiftChance = canBeSpecial && !hasShell ? getSwiftSpawnChance(world.upgrades.flow) : 0;
  const isSwift = swiftChance > 0 && rng() < swiftChance;

  const kind: BubbleKind = isCrystal ? 'crystal' : 'normal';
  let maxHp = 1;
  let baseValue = spectrum.baseValue;
  let radius: number;
  let microSpeedBoost = 1;

  if (isCrystal) {
    const powerAnchor = Math.max(1, getPopDamage(world.upgrades.power));
    const { minHp, maxHp: maxHpCap } = getCrystalHpRange(world.upgrades.power, snapLevel);
    maxHp = minHp + Math.floor(rng() * (maxHpCap - minHp + 1));
    const toughness = Math.min(
      18,
      (maxHp / powerAnchor) * 1.4 + Math.min(12, world.upgrades.power * 0.45)
    );
    baseValue = Math.max(6, Math.round((spectrum.baseValue + 2.0) * (3.2 + toughness * 0.72)));
    const minC = isCompact ? 34 : 40;
    const maxC = isCompact ? 50 : 60;
    radius = minC + rng() * (maxC - minC);
  } else if (hasShell) {
    baseValue = Math.max(2, spectrum.baseValue) * SHELL_VALUE;
    radius = (isCompact ? 25 : 29) + rng() * 6;
  } else if (isSwift) {
    baseValue = spectrum.baseValue * SWIFT_VALUE;
    radius = (isCompact ? 18 : 21) + rng() * 6;
  } else if (spectrum.rarity >= 0.65) {
    // Nimble high-value micro prism jewels
    const minR = isCompact ? 13 : 15;
    const maxR = isCompact ? 22 : 26;
    radius = minR + rng() * (maxR - minR);
    microSpeedBoost = 1.22;
  } else if (spectrum.rarity > 0) {
    const minR = isCompact ? 16 : 18;
    const maxR = isCompact ? 35 : 43;
    const rarityShrink = Math.max(0.22, 1 - spectrum.rarity * 0.62);
    radius = minR + rng() * (maxR - minR) * rarityShrink;
  } else {
    const minR = isCompact ? 26 : 30;
    const maxR = isCompact ? 48 : 60;
    radius = minR + Math.pow(rng(), 0.85) * (maxR - minR);
  }

  const margin = radius + 16;
  const usableWidth = Math.max(40, world.width - margin * 2);
  const baseX = margin + rng() * usableWidth;

  const sizeNorm = Math.max(0, Math.min(1, (radius - 18) / 42));
  const flowBoost = 1 + world.upgrades.flow * 0.068;
  const crystalSlow = isCrystal ? 0.82 : 1;
  const vy = (26 + (1 - sizeNorm) * 20 + rng() * 12) * flowBoost * crystalSlow * microSpeedBoost;

  const y = initialY !== undefined ? initialY : world.height + radius + 10 + rng() * 60;

  const bubble: Bubble = {
    id: world.nextId++,
    kind,
    x: baseX,
    y,
    baseX,
    radius,
    vx: 0,
    vy,
    pinImmuneTimer: 0,
    swayAmp: isCrystal ? 7 + rng() * 9 : 10 + rng() * 20,
    swaySpeed: 0.48 + rng() * 0.62,
    swayPhase: rng() * Math.PI * 2,
    wobbleSpeed: isCrystal ? 0.95 + rng() * 0.35 : 1.5 + rng() * 1.2,
    wobblePhase: rng() * Math.PI * 2,
    rarity: spectrum.rarity,
    baseValue,
    hp: maxHp,
    maxHp,
    hitFlash: 0,
    hitSquash: 0,
    crackSeed: rng() * Math.PI * 2,
    hueStart: isCrystal && spectrum.rarity === 0 ? 192 : spectrum.hueStart,
    hueSpan: isCrystal && spectrum.rarity === 0 ? 42 : spectrum.hueSpan,
    colorSpeed: isCrystal && spectrum.rarity === 0 ? 0.85 : spectrum.colorSpeed,
    colorPhase: rng() * Math.PI * 2,
    age: 0,
    scaleIn: initialY !== undefined ? 1 : 0.72,
  };
  if (isSwift) {
    bubble.swift = true;
    bubble.swayAmp *= 0.4;
  }
  if (hasShell) {
    bubble.shell = { openAt: 0.64 + rng() * 0.12, phase: 0, openFor: 0 };
    // Always gold inside, so the payoff is easy to spot
    bubble.rarity = 0.6;
    bubble.hueStart = 44;
    bubble.hueSpan = 10;
  }
  return bubble;
}

/**
 * Spawns a compact, heavily armored, slow-drifting Sovereign Boss bubble worth a massive jackpot.
 */
export function createBossBubble(world: BubbleWorld, rng: Rng = Math.random): Bubble {
  const isCompact = world.width < 640;
  const radius = isCompact ? 23 + rng() * 5 : 26 + rng() * 6;
  const margin = radius + 28;
  const swayAmp = 16 + rng() * 8;
  // Rise clear of the popper switch and the Upgrades button, which float over the right edge
  const buttonWidth = isCompact ? 190 : 205;
  const maxX = Math.max(margin + 20, world.width - buttonWidth - radius - swayAmp);
  const baseX = margin + rng() * (maxX - margin);

  const maxHp = getBossHp(world.upgrades.power, world.upgrades.rarity);
  const baseValue = getBossBaseValue(world.upgrades.rarity, world.upgrades.power);
  // Drifts slowly, and mostly ignores Bubble Flow, so its larger health pool can be worn down
  const flowBoost = 1 + world.upgrades.flow * 0.02;
  const vy = (19 + rng() * 5) * flowBoost;

  return {
    id: world.nextId++,
    kind: 'boss',
    x: baseX,
    y: world.height + radius + 16,
    baseX,
    radius,
    vx: 0,
    vy,
    pinImmuneTimer: 0,
    swayAmp,
    swaySpeed: 0.6 + rng() * 0.25,
    swayPhase: rng() * Math.PI * 2,
    wobbleSpeed: 2.1,
    wobblePhase: rng() * Math.PI * 2,
    rarity: 0.95,
    baseValue,
    hp: maxHp,
    maxHp,
    hitFlash: 0,
    hitSquash: 0,
    crackSeed: rng() * Math.PI * 2,
    hueStart: 42,
    hueSpan: 360,
    colorSpeed: 2.1,
    colorPhase: 0,
    age: 0,
    scaleIn: 0.68,
  };
}

/**
 * Spawns a Titan: looks like the regular boss, but crawls upward with a health pool
 * so deep that only sustained Rapid fire wears it down before it drifts away.
 * The first one usually turns up before the player owns Rapid, and gets away.
 */
export function createTitanBubble(world: BubbleWorld, rng: Rng = Math.random): Bubble {
  const titan = createBossBubble(world, rng);
  titan.maxHp = getTitanHp(world.upgrades.power, world.upgrades.rarity);
  titan.hp = titan.maxHp;
  titan.baseValue = getTitanBaseValue(world.upgrades.rarity, world.upgrades.power);
  titan.vy = (world.height + titan.radius * 2) / TITAN_CROSSING_SECONDS;
  titan.swaySpeed *= 0.5;
  titan.titan = { arrivalIncome: world.recentIncome };
  return titan;
}

function seedInitialBubbles(world: BubbleWorld, rng: Rng): void {
  const targetCount = getTargetBubbleCount(world.width, world.height, world.upgrades.flow);
  const initialSeedCount = Math.max(4, Math.min(36, Math.floor(targetCount * 0.72)));
  for (let i = 0; i < initialSeedCount; i++) {
    const startY = world.height * (0.24 + rng() * 0.64);
    const b = createBubble(world, rng, startY);
    b.x = clampX(b.baseX + Math.sin(b.swayPhase) * b.swayAmp, b.radius, world.width);
    world.bubbles.push(b);
  }
}

export function createInitialWorld(
  width: number,
  height: number,
  saved?: Partial<SavedGameData>,
  rng: Rng = Math.random
): BubbleWorld {
  const safeW = Math.max(320, width);
  const safeH = Math.max(320, height);
  const upgrades: UpgradeLevels = {
    flow: sanitizeNonNegInt(saved?.upgrades?.flow, PASSIVE_UPGRADE_CONFIGS.flow.maxLevel),
    value: sanitizeNonNegInt(saved?.upgrades?.value, PASSIVE_UPGRADE_CONFIGS.value.maxLevel),
    fresh: sanitizeNonNegInt(saved?.upgrades?.fresh, PASSIVE_UPGRADE_CONFIGS.fresh.maxLevel),
    power: sanitizeNonNegInt(saved?.upgrades?.power, PASSIVE_UPGRADE_CONFIGS.power.maxLevel),
    rarity: sanitizeNonNegInt(saved?.upgrades?.rarity, PASSIVE_UPGRADE_CONFIGS.rarity.maxLevel),
    pins: sanitizeNonNegInt(saved?.upgrades?.pins, PASSIVE_UPGRADE_CONFIGS.pins.maxLevel),
    spikeBonus: sanitizeNonNegInt(
      saved?.upgrades?.spikeBonus,
      PASSIVE_UPGRADE_CONFIGS.spikeBonus.maxLevel
    ),
    streak: sanitizeNonNegInt(saved?.upgrades?.streak, PASSIVE_UPGRADE_CONFIGS.streak.maxLevel),
    bounty: sanitizeNonNegInt(saved?.upgrades?.bounty, PASSIVE_UPGRADE_CONFIGS.bounty.maxLevel),
    fever: sanitizeNonNegInt(saved?.upgrades?.fever, PASSIVE_UPGRADE_CONFIGS.fever.maxLevel),
  };
  const modes: ModeLevels = {
    tap: sanitizeNonNegInt(saved?.modes?.tap, MODE_CONFIGS.tap.maxLevel),
    rapid: sanitizeNonNegInt(saved?.modes?.rapid, MODE_CONFIGS.rapid.maxLevel),
    chain: sanitizeNonNegInt(saved?.modes?.chain, MODE_CONFIGS.chain.maxLevel),
  };

  let equippedMode: EquipModeId = saved?.equippedMode ?? 'tap';
  if (equippedMode !== 'tap' && !(modes[equippedMode] > 0)) {
    equippedMode = 'tap';
  }

  const pops = sanitizeNonNegInt(saved?.pops);
  const totalPopped = sanitizeNonNegInt(saved?.totalPopped ?? saved?.pops);

  const world: BubbleWorld = {
    width: safeW,
    height: safeH,
    nextId: 1,
    time: 0,
    spawnTimer: 0.4,
    bossTimer: 26,
    titanTimer: TITAN_FIRST_ARRIVAL,
    hitStopTimer: 0,
    shakeIntensity: 0,
    pops,
    totalPopped,
    cachedLevel: computeLevelFromTotal(totalPopped).level,
    cachedTotalPopped: totalPopped,
    upgrades,
    modes,
    equippedMode,
    rapid: { held: false, x: safeW * 0.5, y: safeH * 0.5, cooldown: 0, fireFlash: 0 },
    streakHits: 0,
    streakIdle: 0,
    tapPace: 0,
    feverMeter: 0,
    feverLeft: 0,
    recentIncome: 0,
    pins: [],
    rapidGoldCooldown: 0,
    bubbles: [],
    chainQueue: Array.from({ length: MAX_CHAIN_QUEUE }, createEmptyChainHop),
    chainQueueCursor: 0,
    arcs: Array.from({ length: MAX_ARCS }, createEmptyArc),
    arcCursor: 0,
    rapidBeams: Array.from({ length: MAX_RAPID_BEAMS }, createEmptyRapidBeam),
    rapidBeamCursor: 0,
    droplets: Array.from({ length: MAX_DROPLETS }, createEmptyDroplet),
    dropletCursor: 0,
    rings: Array.from({ length: MAX_RINGS }, createEmptyRing),
    ringCursor: 0,
    cues: Array.from({ length: MAX_CUES }, createEmptyCue),
    cueCursor: 0,
    recentPayouts: [],
    recentPayoutCursor: 0,
  };

  syncSpikes(world);
  seedInitialBubbles(world, rng);

  return world;
}

export function resizeWorld(world: BubbleWorld, width: number, height: number): void {
  const nextW = Math.max(320, width);
  const nextH = Math.max(320, height);
  const scaleX = world.width > 0 ? nextW / world.width : 1;
  const scaleY = world.height > 0 ? nextH / world.height : 1;
  world.width = nextW;
  world.height = nextH;

  for (let i = 0; i < world.bubbles.length; i++) {
    const b = world.bubbles[i];
    b.baseX = clampX(b.baseX * scaleX, b.radius, nextW);
    b.x = clampX(b.x * scaleX, b.radius, nextW);
    b.y *= scaleY;
    // Titans take the same time to cross any screen, so a rotated phone must not slow or rush one
    if (b.titan) b.vy *= scaleY;
  }
  syncSpikes(world);
}

/** True while a shell bubble cannot be hurt */
export function isShellClosed(b: Bubble): boolean {
  return b.shell !== undefined && b.shell.openFor <= 0;
}

/** True once auto-targeting styles can hit a bubble: risen into view, with no closed shell */
function canAutoTarget(world: BubbleWorld, b: Bubble): boolean {
  return b.y - b.radius * 0.5 < world.height && !isShellClosed(b);
}

/** Pulses a second when a shell bubble appears, and just before it opens */
const SHELL_PULSE_SLOW = 1;
const SHELL_PULSE_FAST = 4;

/** Beats faster as the shell bubble nears its opening height. True on the step it opens. */
function stepShell(world: BubbleWorld, b: Bubble, dt: number, rng: Rng): boolean {
  const shell = b.shell;
  if (!shell) return false;
  if (shell.openFor > 0) {
    shell.openFor += dt;
    return false;
  }
  const openY = world.height * shell.openAt;
  const closeness = Math.max(0, Math.min(1, 1 - (b.y - openY) / Math.max(1, world.height - openY)));
  const rate = SHELL_PULSE_SLOW + (SHELL_PULSE_FAST - SHELL_PULSE_SLOW) * closeness * closeness;
  shell.phase += rate * Math.PI * 2 * dt;
  if (b.y > openY) return false;
  shell.openFor = dt;
  b.hitFlash = 1;
  b.hitSquash = 1;
  spawnShellOpening(world, b.x, b.y, b.radius, b.hueStart, rng);
  return true;
}

/**
 * Adopts progress written by another tab/window, keeping pops earned here since the last sync.
 */
export function adoptSavedProgress(
  world: BubbleWorld,
  saved: SavedGameData,
  unsavedEarned: number
): ProgressState {
  const earned = Math.max(0, unsavedEarned);
  world.pops = saved.pops + earned;
  world.totalPopped = saved.totalPopped + earned;
  world.upgrades = { ...saved.upgrades };
  world.modes = { ...saved.modes };
  if (world.equippedMode !== 'tap' && world.modes[world.equippedMode] <= 0) {
    world.equippedMode = 'tap';
  }
  if (saved.upgrades.fever <= 0) {
    world.feverLeft = 0;
    world.feverMeter = 0;
  } else {
    world.feverLeft = Math.min(world.feverLeft, getFeverSeconds(saved.upgrades.fever));
  }
  if (saved.upgrades.streak <= 0) {
    world.streakHits = 0;
    world.streakIdle = 0;
  }
  if (saved.totalPopped === 0 && saved.pops === 0) {
    world.recentIncome = 0;
    world.streakHits = 0;
    world.streakIdle = 0;
    world.tapPace = 0;
    world.feverMeter = 0;
    world.feverLeft = 0;
  }
  syncSpikes(world);
  return getWorldSnapshot(world);
}

function applyPopBreeze(world: BubbleWorld, x: number, y: number, strength: number): void {
  const reach = 115;
  const reachSq = reach * reach;
  for (let i = 0; i < world.bubbles.length; i++) {
    const other = world.bubbles[i];
    const dx = other.x - x;
    const dy = other.y - y;
    const dSq = dx * dx + dy * dy;
    if (dSq > 1 && dSq < reachSq) {
      const dist = Math.sqrt(dSq);
      const push = (1 - dist / reach) * strength;
      other.vx += (dx / dist) * push;
    }
  }
}

/** Time constant of the recent-income average that Boss Bounty pays from */
const RECENT_INCOME_SECONDS = 20;

/** Current payout multiplier from Pop Streak and Bubble Fever together */
export function getIncomeBoost(world: BubbleWorld): number {
  const fever = world.feverLeft > 0 ? getFeverMultiplier(world.upgrades.fever) : 1;
  return getStreakMultiplier(world.upgrades.streak, world.streakHits) * fever;
}

/** Counts a hand hit toward the streak and the Fever meter, starting Fever when it fills. */
function registerHit(world: BubbleWorld, hits: number, soundEvents: SoundEvent[]): void {
  world.streakHits = Math.min(STREAK_FULL_HITS, world.streakHits + hits);
  world.streakIdle = 0;
  if (world.upgrades.fever <= 0 || world.feverLeft > 0) return;
  world.feverMeter += hits * (1 + world.streakHits / STREAK_FULL_HITS);
  if (world.feverMeter >= FEVER_METER_FULL) {
    world.feverMeter = 0;
    world.feverLeft = getFeverSeconds(world.upgrades.fever);
    soundEvents.push({ type: 'feverStart' });
  }
}

function stepStreakAndFever(world: BubbleWorld, dt: number): void {
  world.streakIdle += dt;
  if (world.streakIdle > STREAK_GRACE_SECONDS && world.streakHits > 0) {
    world.streakHits = Math.max(0, world.streakHits - STREAK_DRAIN_PER_SECOND * dt);
  }
  world.feverLeft = Math.max(0, world.feverLeft - dt);
  world.tapPace *= Math.exp(-dt / TAP_PACE_SECONDS);
  world.recentIncome *= Math.exp(-dt / RECENT_INCOME_SECONDS);
}

/** A Titan pays its jackpot or some seconds of income, whichever is more */
function getTitanPayout(
  world: BubbleWorld,
  titan: Bubble,
  arrivalIncome: number,
  freshMult = 1
): number {
  const income = Math.max(world.recentIncome, arrivalIncome);
  return Math.max(
    getBubblePayout(titan, world.upgrades.value, freshMult),
    Math.round(income * getTitanPayoutSeconds(world.upgrades.bounty))
  );
}

/** Pays a consolation for the damage done to a Titan that drifted away */
function payForEscapedTitan(world: BubbleWorld, titan: Bubble, arrivalIncome: number): number {
  const damageShare = (titan.maxHp - titan.hp) / titan.maxHp;
  const payout = Math.round(
    getTitanPayout(world, titan, arrivalIncome) * damageShare * TITAN_ESCAPE_SHARE
  );
  if (payout <= 0) return 0;
  world.pops += payout;
  world.totalPopped += payout;
  // Low enough to clear the HUD, which covers the spot where it left
  spawnPayoutCue(world, titan.x, 150, titan.radius, payout, true);
  return payout;
}

function damageBubbleAtIndex(
  world: BubbleWorld,
  index: number,
  damage: number,
  rng: Rng,
  isManual = true,
  spikeBonus = 1,
  tapBonus = 1,
  chainBonus = 1
): {
  bubble: Bubble;
  popped: boolean;
  payout: number;
  wasCrystal: boolean;
  wasBoss: boolean;
  damageRatio: number;
} {
  const bubble = world.bubbles[index];
  const wasBoss = bubble.kind === 'boss';
  const wasCrystal = bubble.kind === 'crystal' || (!wasBoss && bubble.maxHp > 1);
  const liveHue = getBubbleLiveHue(bubble, world.time);
  bubble.hp -= Math.max(1, damage);

  if (bubble.hp > 0) {
    bubble.hitFlash = 1;
    bubble.hitSquash = 1;
    spawnCrackSparks(world, bubble.x, bubble.y, bubble.radius, wasBoss ? 48 : liveHue, rng);
    const damageRatio = (bubble.maxHp - bubble.hp) / Math.max(1, bubble.maxHp);
    return { bubble, popped: false, payout: 0, wasCrystal, wasBoss, damageRatio };
  }

  world.bubbles.splice(index, 1);
  // Boss jackpots have their own bonuses, so gold spike tips and the Tap multiplier leave them alone
  const freshMult =
    (wasBoss ? 1 : spikeBonus * tapBonus) *
    getFreshCatchMultiplier(bubble.y, world.height, world.upgrades.fresh, isManual);
  let basePayout = getBubblePayout(bubble, world.upgrades.value, freshMult);
  if (bubble.titan) {
    basePayout = getTitanPayout(world, bubble, bubble.titan.arrivalIncome, freshMult);
  } else if (wasBoss) {
    // Tougher bosses pay proportionally more, so long fights are worth it
    const toughness = Math.max(1, bubble.maxHp / getBossHp(world.upgrades.power, world.upgrades.rarity));
    const bounty = world.recentIncome * getBossBountySeconds(world.upgrades.bounty) * toughness;
    basePayout = Math.max(basePayout, Math.round(bounty));
  } else {
    world.recentIncome += basePayout / RECENT_INCOME_SECONDS;
  }
  const payout = Math.round(
    basePayout * getIncomeBoost(world) * (wasBoss ? 1 : chainBonus)
  );
  world.pops += payout;
  world.totalPopped += payout;
  if (isManual) {
    chargeSpikesFromPop(world);
    gildSpikeTip(world);
  }

  // Minimalist air-breeze ripple pushing neighboring bubbles gently sideways
  applyPopBreeze(world, bubble.x, bubble.y, wasBoss ? 56 : wasCrystal ? 36 : 24);

  if (wasBoss) {
    world.shakeIntensity = Math.max(world.shakeIntensity, 4.5);
    world.hitStopTimer = Math.max(world.hitStopTimer, 0.032);
  } else if (wasCrystal) {
    world.shakeIntensity = Math.max(world.shakeIntensity, 1.8);
    world.hitStopTimer = Math.max(world.hitStopTimer, 0.014);
  }

  spawnPopEffects(
    world,
    bubble.x,
    Math.max(24, bubble.y),
    bubble.radius,
    liveHue,
    payout,
    bubble.rarity,
    wasCrystal,
    rng,
    wasBoss
  );
  return { bubble, popped: true, payout, wasCrystal, wasBoss, damageRatio: 1 };
}

export function setRapidPointer(
  world: BubbleWorld,
  held: boolean,
  x?: number,
  y?: number
): void {
  world.rapid.held = held;
  if (x !== undefined) world.rapid.x = x;
  if (y !== undefined) world.rapid.y = y;
}

function findNearestBubbleInRadius(
  world: BubbleWorld,
  x: number,
  y: number,
  reach: number,
  excludeIds?: number[],
  bossOnly = false
): number {
  let bestIdx = -1;
  let bestDistSq = Infinity;
  for (let i = 0; i < world.bubbles.length; i++) {
    const b = world.bubbles[i];
    if (excludeIds && excludeIds.includes(b.id)) continue;
    if (bossOnly && b.kind !== 'boss') continue;
    if (!canAutoTarget(world, b)) continue;
    const dx = b.x - x;
    const dy = b.y - y;
    const maxR = reach + b.radius * 0.72;
    const dSq = dx * dx + dy * dy;
    if (dSq <= maxR * maxR && dSq < bestDistSq) {
      bestDistSq = dSq;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function recordPopOutcome(
  dmgRes: ReturnType<typeof damageBubbleAtIndex>,
  soundEvents: SoundEvent[],
  passivePop: boolean,
  hitSound: 'glassClink' | 'pinDeflect' = 'glassClink'
): {
  popped: number;
  cracked: number;
  crystalShattered: boolean;
  bossShattered: boolean;
  valueEarned: number;
  rarity: number;
} {
  if (dmgRes.popped) {
    if (dmgRes.wasBoss) {
      soundEvents.push({ type: 'bossShatter' });
    } else if (dmgRes.wasCrystal) {
      soundEvents.push({ type: 'crystalShatter' });
    } else if (passivePop) {
      soundEvents.push({
        type: 'pop',
        radius: dmgRes.bubble.radius,
        rarity: dmgRes.bubble.rarity,
        passive: true,
      });
    }
    return {
      popped: 1,
      cracked: 0,
      crystalShattered: dmgRes.wasCrystal,
      bossShattered: dmgRes.wasBoss,
      valueEarned: dmgRes.payout,
      rarity: dmgRes.bubble.rarity,
    };
  }
  soundEvents.push(
    hitSound === 'pinDeflect'
      ? { type: 'pinDeflect' }
      : { type: 'glassClink', damageRatio: dmgRes.damageRatio }
  );
  return {
    popped: 0,
    cracked: 1,
    crystalShattered: false,
    bossShattered: false,
    valueEarned: 0,
    rarity: 0,
  };
}

function fireRapidVolley(
  world: BubbleWorld,
  x: number,
  y: number,
  rng: Rng,
  initialTargetIdx?: number,
  directTapOnly = false
): {
  fired: boolean;
  poppedCount: number;
  crackedCount: number;
  crystalShattered: boolean;
  bossShattered: boolean;
  valueEarned: number;
  highestRarity: number;
  firstBubble?: Bubble;
  firstWasCrystal?: boolean;
  firstWasBoss?: boolean;
  soundEvents: SoundEvent[];
} {
  const reach = getRapidReach(world.modes.rapid);
  const beamCount = directTapOnly ? 1 : getRapidBeams(world.modes.rapid);
  const damage = getPopDamage(world.upgrades.power);
  const chosenIds: number[] = [];
  const soundEvents: SoundEvent[] = [];

  let fired = false;
  let poppedCount = 0;
  let crackedCount = 0;
  let crystalShattered = false;
  let bossShattered = false;
  let valueEarned = 0;
  let highestRarity = 0;
  let firstBubble: Bubble | undefined;
  let firstWasCrystal: boolean | undefined;
  let firstWasBoss: boolean | undefined;

  for (let shot = 0; shot < beamCount; shot++) {
    let targetIdx = -1;
    if (shot === 0 && initialTargetIdx !== undefined && initialTargetIdx >= 0) {
      targetIdx = initialTargetIdx;
    } else {
      // The first beam stays locked on a boss in reach, even when bubbles drift in between
      if (shot === 0) targetIdx = findNearestBubbleInRadius(world, x, y, reach, undefined, true);
      if (targetIdx === -1) targetIdx = findNearestBubbleInRadius(world, x, y, reach, chosenIds);
      if (targetIdx === -1 && chosenIds.length > 0) {
        targetIdx = findNearestBubbleInRadius(world, x, y, reach);
      }
    }
    if (targetIdx === -1) break;

    const target = world.bubbles[targetIdx];
    const tx = target.x;
    const ty = target.y;
    const tHue = getBubbleLiveHue(target, world.time);
    if (!chosenIds.includes(target.id)) {
      chosenIds.push(target.id);
    }

    spawnRapidBeam(world, x, y, tx, ty, tHue);
    fired = true;

    const dmgRes = damageBubbleAtIndex(world, targetIdx, damage, rng, true);
    if (!firstBubble) {
      firstBubble = dmgRes.bubble;
      firstWasCrystal = dmgRes.wasCrystal;
      firstWasBoss = dmgRes.wasBoss;
    }

    const out = recordPopOutcome(dmgRes, soundEvents, false);
    poppedCount += out.popped;
    crackedCount += out.cracked;
    valueEarned += out.valueEarned;
    if (out.crystalShattered) crystalShattered = true;
    if (out.bossShattered) bossShattered = true;
    if (out.rarity > highestRarity) highestRarity = out.rarity;
  }

  if (fired) {
    // A direct tap between volleys is a bonus shot and leaves the auto-fire timer alone
    if (!directTapOnly) {
      const rate = getRapidFireRate(world.modes.rapid);
      // Keep any overshoot from the last frame, so the fire rate doesn't round down to whole frames
      world.rapid.cooldown = Math.min(0, world.rapid.cooldown) + 1 / Math.max(0.5, rate);
    }
    world.rapid.fireFlash = 1;
    soundEvents.push({ type: 'mode', mode: 'rapid' });
  }

  return {
    fired,
    poppedCount,
    crackedCount,
    crystalShattered,
    bossShattered,
    valueEarned,
    highestRarity,
    firstBubble,
    firstWasCrystal,
    firstWasBoss,
    soundEvents,
  };
}

/** A bubble brushing a blunt spike slides around it instead of passing straight through */
function nudgeAroundSpike(spike: SkySpike, bubble: Bubble, dt: number): void {
  const dx = bubble.x - spike.x;
  const dy = bubble.y - spike.y;
  const contact = bubble.radius + spike.reach * 0.6;
  const dSq = dx * dx + dy * dy;
  if (dSq >= contact * contact) return;
  const overlap = 1 - Math.sqrt(dSq) / contact;
  const side = dx >= 0 ? 1 : -1;
  bubble.vx = Math.max(-110, Math.min(110, bubble.vx + side * overlap * 900 * dt));
}

/** Nearest bubble a gold burst can reach; bosses shrug it off */
function findBurstTarget(world: BubbleWorld, x: number, y: number, excludeIds: number[]): number {
  let best = -1;
  let bestDist = GOLD_BURST_RADIUS;
  for (let i = 0; i < world.bubbles.length; i++) {
    const b = world.bubbles[i];
    if (b.kind === 'boss' || isShellClosed(b) || b.pinImmuneTimer > 0 || excludeIds.includes(b.id)) continue;
    const dist = Math.hypot(b.x - x, b.y - y) - b.radius;
    if (dist < bestDist) {
      bestDist = dist;
      best = i;
    }
  }
  return best;
}

/** Index of the sharp tip that pierces this bubble, or -1 when nothing sharp touches it */
function findPiercingTip(spike: SkySpike, bubble: Bubble): number {
  const dx = bubble.x - spike.x;
  const dy = bubble.y - spike.y;
  const dSq = dx * dx + dy * dy;
  const maxCheck = bubble.radius + spike.reach + 4;
  if (dSq > maxCheck * maxCheck) return -1;

  const coreHitR = bubble.radius + spike.reach * 0.45;
  const touchesCore = dSq <= coreHitR * coreHitR;
  const tipHitR = touchesCore ? Infinity : bubble.radius + 3;
  let best = -1;
  let bestSq = Infinity;

  for (let k = 0; k < spike.tips.length; k++) {
    if (spike.tips[k] < 1) continue;
    const tipAngle = spike.angle + (k * Math.PI * 2) / spike.tips.length;
    const tdx = dx - Math.cos(tipAngle) * spike.reach;
    const tdy = dy - Math.sin(tipAngle) * spike.reach;
    const tSq = tdx * tdx + tdy * tdy;
    if (tSq > tipHitR * tipHitR) continue;
    // Of the tips that reach, gold ones strike first
    const isGold = spike.goldTips[k] > 0;
    const bestIsGold = best !== -1 && spike.goldTips[best] > 0;
    if (best === -1 || (isGold && !bestIsGold) || (isGold === bestIsGold && tSq < bestSq)) {
      bestSq = tSq;
      best = k;
    }
  }
  return best;
}

export function stepWorld(
  world: BubbleWorld,
  rawDt: number,
  rng: Rng = Math.random,
  enableActivePlay = true,
  reducedMotion = false
): StepResult {
  const dt = Math.max(0, Math.min(rawDt, 0.05));
  const prevLevel = getWorldLevel(world);
  const soundEvents: SoundEvent[] = [];

  if (dt <= 0) {
    return {
      poppedCount: 0,
      crackedCount: 0,
      crystalShattered: false,
      bossSpawned: false,
      bossShattered: false,
      chainHopped: false,
      rapidFired: false,
      pinDeflected: false,
      valueEarned: 0,
      highestRarity: 0,
      leveledUp: false,
      soundEvents,
      progress: getWorldSnapshot(world),
    };
  }

  if (reducedMotion) {
    world.shakeIntensity = 0;
    world.hitStopTimer = 0;
  } else if (world.shakeIntensity > 0) {
    world.shakeIntensity = Math.max(0, world.shakeIntensity - dt * 18);
  }

  let simDt = dt;
  if (!reducedMotion && world.hitStopTimer > 0) {
    world.hitStopTimer = Math.max(0, world.hitStopTimer - dt);
    simDt = dt * 0.12;
  }

  world.time += simDt;

  stepSpikes(world, simDt, enableActivePlay, reducedMotion);

  if (enableActivePlay) stepStreakAndFever(world, dt);

  let poppedCount = 0;
  let crackedCount = 0;
  let crystalShattered = false;
  let bossSpawned = false;
  let bossShattered = false;
  let chainHopped = false;
  let rapidFired = false;
  let pinDeflected = false;
  let valueEarned = 0;
  let highestRarity = 0;

  // 1. Rapid sweeping aura auto-locks & zaps nearest bubble(s) inside reach
  if (world.rapid.cooldown > 0) {
    world.rapid.cooldown -= dt;
  }
  if (world.rapid.fireFlash > 0) {
    world.rapid.fireFlash = Math.max(0, world.rapid.fireFlash - dt * 6.5);
  }
  while (
    enableActivePlay &&
    world.equippedMode === 'rapid' &&
    world.modes.rapid > 0 &&
    world.rapid.held &&
    world.rapid.cooldown <= 0
  ) {
    const volley = fireRapidVolley(world, world.rapid.x, world.rapid.y, rng);
    if (!volley.fired) break;
    const rate = Math.max(0.5, getRapidFireRate(world.modes.rapid));
    registerHit(world, Math.min(1, RAPID_STREAK_HITS_PER_SECOND / rate), soundEvents);
    rapidFired = true;
    poppedCount += volley.poppedCount;
    crackedCount += volley.crackedCount;
    valueEarned += volley.valueEarned;
    if (volley.crystalShattered) crystalShattered = true;
    if (volley.bossShattered) bossShattered = true;
    if (volley.highestRarity > highestRarity) highestRarity = volley.highestRarity;
    soundEvents.push(...volley.soundEvents);
  }
  // Waiting with nothing to shoot doesn't bank extra shots
  world.rapid.cooldown = Math.max(0, world.rapid.cooldown);

  // 3. Advance staged Prism Chain hops (active play only)
  if (enableActivePlay) {
    for (let i = 0; i < world.chainQueue.length; i++) {
      const hop = world.chainQueue[i];
      if (!hop.active) continue;
      hop.delay -= dt;
      if (hop.delay > 0) continue;

      let bestIdx = -1;
      let bestDistSq = hop.maxJump * hop.maxJump;
      for (let bIdx = 0; bIdx < world.bubbles.length; bIdx++) {
        const b = world.bubbles[bIdx];
        if (hop.visitedIds.includes(b.id) || !canAutoTarget(world, b)) continue;
        const dx = b.x - hop.fromX;
        const dy = b.y - hop.fromY;
        const dSq = dx * dx + dy * dy;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = bIdx;
        }
      }

      if (bestIdx === -1) {
        hop.active = false;
        continue;
      }

      const target = world.bubbles[bestIdx];
      const tx = target.x;
      const ty = target.y;
      const tHue = getBubbleLiveHue(target, world.time);
      hop.visitedIds.push(target.id);
      spawnChainArc(world, hop.fromX, hop.fromY, tx, ty, tHue);
      chainHopped = true;
      soundEvents.push({ type: 'mode', mode: 'chain' });

      // Forks share one visited list that starts with the tapped bubble, so this counts every jump
      const jump = hop.visitedIds.length - 1;
      const dmgRes = damageBubbleAtIndex(
        world,
        bestIdx,
        hop.damage,
        rng,
        true,
        1,
        1,
        getChainJumpMultiplier(jump)
      );
      const out = recordPopOutcome(dmgRes, soundEvents, false);
      poppedCount += out.popped;
      crackedCount += out.cracked;
      valueEarned += out.valueEarned;
      if (out.crystalShattered) crystalShattered = true;
      if (out.bossShattered) bossShattered = true;
      if (out.rarity > highestRarity) highestRarity = out.rarity;

      hop.hopsLeft -= 1;
      if (hop.hopsLeft > 0) {
        hop.fromX = tx;
        hop.fromY = ty;
        hop.delay = hop.hopInterval;
      } else {
        hop.active = false;
      }
    }
  }

  // 4. Update active bubbles & Sky Spike pierces
  const driftScale = reducedMotion ? 0.72 : 1;
  const swayScale = reducedMotion ? 0.25 : 1;
  const spikeDamage = getSpikeDamage(world.upgrades.pins, world.upgrades.power);
  const goldBursts: Array<{ x: number; y: number; bonus: number }> = [];
  let hasActiveBoss = false;
  let hasActiveTitan = false;

  for (let i = world.bubbles.length - 1; i >= 0; i--) {
    const b = world.bubbles[i];
    if (b.titan) hasActiveTitan = true;
    else if (b.kind === 'boss') hasActiveBoss = true;
    b.age += simDt;

    // Bubbles ALWAYS rise continuously upward (never reversed downward by spikes!)
    const rush = b.swift ? getSwiftSpeed(b.y, world.height) : 1;
    b.y -= b.vy * rush * driftScale * simDt;

    if (b.vx !== 0) {
      b.baseX = clampX(b.baseX + b.vx * simDt, b.radius, world.width);
      b.vx *= Math.max(0, 1 - 3.6 * simDt);
      if (Math.abs(b.vx) < 1.5) b.vx = 0;
    }

    b.scaleIn = Math.min(1, b.scaleIn + simDt * 2.4);
    if (b.hitFlash > 0) b.hitFlash = Math.max(0, b.hitFlash - simDt * 6.5);
    if (reducedMotion) {
      b.hitSquash = 0;
    } else if (b.hitSquash > 0) {
      b.hitSquash = Math.max(0, b.hitSquash - simDt * 5.8);
    }
    if (b.pinImmuneTimer > 0) b.pinImmuneTimer = Math.max(0, b.pinImmuneTimer - simDt);

    // Shells still open behind the title screen, but quietly
    if (stepShell(world, b, simDt, rng) && enableActivePlay) soundEvents.push({ type: 'shellOpen' });

    const targetX =
      b.baseX + Math.sin(world.time * b.swaySpeed + b.swayPhase) * b.swayAmp * swayScale;
    b.x = clampX(targetX, b.radius, world.width);

    if (enableActivePlay && world.pins.length > 0 && b.pinImmuneTimer <= 0 && !isShellClosed(b)) {
      let poppedBySpike = false;

      for (let sIdx = 0; sIdx < world.pins.length; sIdx++) {
        const spike = world.pins[sIdx];
        const tip = findPiercingTip(spike, b);
        if (tip === -1) {
          nudgeAroundSpike(spike, b, simDt);
          continue;
        }

        const bonus = spike.goldTips[tip] > 0
          ? getSpikeBonusMultiplier(world.upgrades.spikeBonus)
          : 1;
        if (bonus > 1) goldBursts.push({ x: spike.x, y: spike.y, bonus });
        spike.tips[tip] = 0;
        spike.goldTips[tip] = 0;
        spike.flash = 1;
        spike.spinBoost = 3.2;
        // The hit knocks the spike back; it springs home again
        spike.recoilV -= Math.min(110, b.radius * 2.4);
        spike.vx += (b.x >= spike.x ? -1 : 1) * 40;

        const dmgRes = damageBubbleAtIndex(world, i, spikeDamage, rng, false, bonus);
        const out = recordPopOutcome(dmgRes, soundEvents, true, 'pinDeflect');
        poppedCount += out.popped;
        crackedCount += out.cracked;
        valueEarned += out.valueEarned;
        if (out.crystalShattered) crystalShattered = true;
        if (out.bossShattered) bossShattered = true;
        if (out.rarity > highestRarity) highestRarity = out.rarity;

        if (dmgRes.popped) {
          poppedBySpike = true;
        } else {
          // Surviving multi-HP crystal or boss glides past cleanly so nothing ever stalls
          const dx = b.x - spike.x;
          b.pinImmuneTimer = 0.75;
          b.vx = (dx >= 0 ? 1 : -1) * 65;
          pinDeflected = true;
        }
        break;
      }

      if (poppedBySpike) continue;
    }

    if (b.y + b.radius * 1.2 < -8) {
      if (b.titan) valueEarned += payForEscapedTitan(world, b, b.titan.arrivalIncome);
      world.bubbles.splice(i, 1);
    }
  }

  // Gold tips burst, popping their nearest neighbours too
  for (const burst of goldBursts) {
    const caughtIds: number[] = [];
    for (let hit = 0; hit < GOLD_BURST_HITS; hit++) {
      const idx = findBurstTarget(world, burst.x, burst.y, caughtIds);
      if (idx === -1) break;
      caughtIds.push(world.bubbles[idx].id);
      const dmgRes = damageBubbleAtIndex(world, idx, spikeDamage, rng, false, burst.bonus);
      const out = recordPopOutcome(dmgRes, soundEvents, true, 'pinDeflect');
      poppedCount += out.popped;
      crackedCount += out.cracked;
      valueEarned += out.valueEarned;
      if (out.crystalShattered) crystalShattered = true;
      if (out.rarity > highestRarity) highestRarity = out.rarity;
    }
  }

  // 5. Spawn replacement bubbles
  const targetCount = getTargetBubbleCount(world.width, world.height, world.upgrades.flow);
  world.spawnTimer -= dt;
  if (world.spawnTimer <= 0 && world.bubbles.length < targetCount) {
    const deficit = targetCount - world.bubbles.length;
    const maxBurst =
      world.upgrades.flow >= 18
        ? 4
        : world.upgrades.flow >= 10
          ? 3
          : world.upgrades.flow >= 4
            ? 2
            : 1;
    const burst = Math.min(maxBurst, Math.max(1, Math.ceil(deficit / 6)));
    for (let k = 0; k < burst && world.bubbles.length < targetCount; k++) {
      world.bubbles.push(createBubble(world, rng));
    }
    const flowFactor =
      1 / (1 + world.upgrades.flow * 0.25 + world.upgrades.flow * world.upgrades.flow * 0.012);
    const baseDelay = deficit > 3 ? 0.62 + rng() * 0.36 : 1.08 + rng() * 0.55;
    world.spawnTimer = Math.max(0.05, baseDelay * flowFactor);
  }

  // 6. Spawn periodic Sovereign Boss bubble once Prism Rarity Lv 5+ is unlocked
  if (enableActivePlay && isBossUnlocked(world.upgrades.rarity) && !hasActiveBoss) {
    world.bossTimer -= dt;
    if (world.bossTimer <= 0) {
      world.bubbles.push(createBossBubble(world, rng));
      bossSpawned = true;
      soundEvents.push({ type: 'bossArrival' });
      const baseInterval = getBossSpawnInterval(world.upgrades.rarity);
      world.bossTimer = baseInterval * (0.85 + rng() * 0.3);
    }
  }

  if (
    enableActivePlay &&
    isTitanUnlocked(world.totalPopped) &&
    !hasActiveTitan
  ) {
    world.titanTimer -= dt;
    if (world.titanTimer <= 0) {
      world.bubbles.push(createTitanBubble(world, rng));
      bossSpawned = true;
      soundEvents.push({ type: 'bossArrival' });
      world.titanTimer = TITAN_SPAWN_INTERVAL * (0.85 + rng() * 0.3);
    }
  }

  // 7. Update pooled visual effects
  for (let i = 0; i < world.arcs.length; i++) {
    const arc = world.arcs[i];
    if (!arc.active) continue;
    arc.life += dt;
    if (arc.life >= arc.maxLife) arc.active = false;
  }

  for (let i = 0; i < world.rapidBeams.length; i++) {
    const beam = world.rapidBeams[i];
    if (!beam.active) continue;
    beam.life += dt;
    if (beam.life >= beam.maxLife) beam.active = false;
  }

  for (let i = 0; i < world.droplets.length; i++) {
    const p = world.droplets[i];
    if (!p.active) continue;
    p.life += dt;
    if (p.life >= p.maxLife) {
      p.active = false;
      continue;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 1 - 2.6 * dt;
    p.vy = p.vy * (1 - 2.0 * dt) + 190 * dt;
  }

  for (let i = 0; i < world.rings.length; i++) {
    const r = world.rings[i];
    if (!r.active) continue;
    r.life += dt;
    if (r.life >= r.maxLife) r.active = false;
  }

  for (let i = 0; i < world.cues.length; i++) {
    const c = world.cues[i];
    if (!c.active) continue;
    c.life += dt;
    if (c.life >= c.maxLife) {
      c.active = false;
      continue;
    }
    c.y += c.vy * dt;
    c.vy *= 1 - 1.8 * dt;
  }

  const nextLevel = getWorldLevel(world);
  const leveledUp = nextLevel > prevLevel;
  if (leveledUp) {
    soundEvents.push({ type: 'tierComplete' });
  }
  const nextProgress = getWorldSnapshot(world);

  return {
    poppedCount,
    crackedCount,
    crystalShattered,
    bossSpawned,
    bossShattered,
    chainHopped,
    rapidFired,
    pinDeflected,
    valueEarned,
    highestRarity,
    leveledUp,
    soundEvents,
    progress: nextProgress,
  };
}

/** The bubble a tap at (x, y) lands on. Bosses are drawn above the rest, so they win, and a closed shell gives way to what it covers. */
export function findTopmostBubbleIndexAt(world: BubbleWorld, x: number, y: number): number {
  let topmost = -1;
  let closedShell = -1;
  for (let i = world.bubbles.length - 1; i >= 0; i--) {
    const b = world.bubbles[i];
    const dx = x - b.x;
    const dy = y - b.y;
    const hitRadius = b.radius + HIT_PADDING_PX;
    if (dx * dx + dy * dy <= hitRadius * hitRadius) {
      if (b.kind === 'boss') return i;
      if (isShellClosed(b)) {
        if (closedShell === -1) closedShell = i;
      } else if (topmost === -1) {
        topmost = i;
      }
    }
  }
  return topmost !== -1 ? topmost : closedShell;
}

/** A tap on a closed shell bounces off: no damage, and the streak is safe */
function tapClosedShell(bubble: Bubble, mode: EquipModeId, progress: ProgressState): PopResult {
  bubble.hitSquash = 1;
  bubble.hitFlash = Math.max(bubble.hitFlash, 0.6);
  return {
    hit: true,
    popped: false,
    crackedOnly: true,
    wasCrystal: false,
    wasBoss: false,
    bubbleRadius: bubble.radius,
    valueEarned: 0,
    rarity: bubble.rarity,
    leveledUp: false,
    triggeredEffect: mode,
    soundEvents: [{ type: 'shellBlock' }],
    progress,
  };
}

/**
 * Clicks/taps at (x, y) and triggers the equipped style's mechanic.
 */
export function popBubbleAt(
  world: BubbleWorld,
  x: number,
  y: number,
  rng: Rng = Math.random
): PopResult {
  const prevProgress = getWorldSnapshot(world);
  const mode = world.equippedMode;
  const soundEvents: SoundEvent[] = [];

  if (mode === 'rapid' && world.modes.rapid > 0) {
    // The fire rate limits the auto-lock aura; tapping right on a bubble always hits it
    const coolingDown = world.rapid.cooldown > 0;
    let hitIndex = findTopmostBubbleIndexAt(world, x, y);
    if (hitIndex !== -1 && isShellClosed(world.bubbles[hitIndex])) {
      const shellIndex = hitIndex;
      hitIndex = coolingDown
        ? -1
        : findNearestBubbleInRadius(world, x, y, getRapidReach(world.modes.rapid));
      if (hitIndex === -1) return tapClosedShell(world.bubbles[shellIndex], mode, prevProgress);
    }
    if (hitIndex === -1 && !coolingDown) {
      hitIndex = findNearestBubbleInRadius(world, x, y, getRapidReach(world.modes.rapid));
    }

    if (hitIndex === -1) {
      spawnTapRipple(world, x, y);
      return {
        hit: false,
        popped: false,
        crackedOnly: false,
        wasCrystal: false,
        wasBoss: false,
        valueEarned: 0,
        rarity: 0,
        leveledUp: false,
        triggeredEffect: mode,
        soundEvents,
        progress: prevProgress,
      };
    }

    const volley = fireRapidVolley(world, x, y, rng, hitIndex, coolingDown);
    soundEvents.push(...volley.soundEvents);
    if (volley.fired) registerHit(world, 1, soundEvents);
    const nextProgress = getWorldSnapshot(world);
    const leveledUp = nextProgress.level > prevProgress.level;
    if (leveledUp) {
      soundEvents.push({ type: 'tierComplete' });
    }

    return {
      hit: volley.fired,
      popped: volley.poppedCount > 0,
      crackedOnly: volley.fired && volley.poppedCount === 0,
      wasCrystal: Boolean(volley.firstWasCrystal),
      wasBoss: Boolean(volley.firstWasBoss),
      bubbleRadius: volley.firstBubble?.radius,
      valueEarned: volley.valueEarned,
      rarity: volley.highestRarity,
      leveledUp,
      triggeredEffect: mode,
      soundEvents,
      progress: nextProgress,
    };
  }

  const hitIndex = findTopmostBubbleIndexAt(world, x, y);
  if (hitIndex === -1) {
    world.streakHits *= STREAK_MISS_KEEP;
    spawnTapRipple(world, x, y);
    return {
      hit: false,
      popped: false,
      crackedOnly: false,
      wasCrystal: false,
      wasBoss: false,
      valueEarned: 0,
      rarity: 0,
      leveledUp: false,
      triggeredEffect: mode,
      soundEvents,
      progress: prevProgress,
    };
  }

  if (isShellClosed(world.bubbles[hitIndex])) {
    return tapClosedShell(world.bubbles[hitIndex], mode, prevProgress);
  }

  registerHit(world, 1, soundEvents);
  let tapBonus = 1;
  if (mode === 'tap') {
    world.tapPace += 1 / TAP_PACE_SECONDS;
    tapBonus = getTapMultiplier(world.modes.tap, world.tapPace);
  }
  const damage = getPopDamage(world.upgrades.power);

  const targetBubble = world.bubbles[hitIndex];
  const bx = targetBubble.x;
  const by = targetBubble.y;
  const bId = targetBubble.id;
  const bRadius = targetBubble.radius;
  const bRarity = targetBubble.rarity;
  const bHue = getBubbleLiveHue(targetBubble, world.time);

  const dmgRes = damageBubbleAtIndex(world, hitIndex, damage, rng, true, 1, tapBonus);

  if (mode === 'chain' && world.modes.chain > 0) {
    const lv = world.modes.chain;
    const branches = getChainBranches(lv);
    const hopsPerBranch = getChainTargets(lv);
    const jumpRange = getChainJumpRange(lv);
    const interval = Math.max(0.042, 0.075 - (lv - 1) * 0.002);
    const sharedVisited = [bId];
    for (let b = 0; b < branches; b++) {
      enqueueChainHop(
        world,
        bx,
        by,
        hopsPerBranch,
        jumpRange,
        damage,
        sharedVisited,
        (bHue + b * 36) % 360,
        interval,
        0.055 + b * 0.025
      );
    }
  }

  const nextProgress = getWorldSnapshot(world);
  const leveledUp = nextProgress.level > prevProgress.level;

  if (!dmgRes.popped) {
    soundEvents.push({ type: 'glassClink', damageRatio: dmgRes.damageRatio });
  } else if (dmgRes.wasBoss) {
    soundEvents.push({ type: 'bossShatter' });
  } else if (dmgRes.wasCrystal) {
    soundEvents.push({ type: 'crystalShatter' });
  } else {
    soundEvents.push({ type: 'pop', radius: bRadius, rarity: bRarity, passive: false });
  }
  if (leveledUp) {
    soundEvents.push({ type: 'tierComplete' });
  }

  return {
    hit: true,
    popped: dmgRes.popped,
    crackedOnly: !dmgRes.popped,
    wasCrystal: dmgRes.wasCrystal,
    wasBoss: dmgRes.wasBoss,
    bubbleRadius: bRadius,
    valueEarned: dmgRes.payout,
    rarity: bRarity,
    leveledUp,
    triggeredEffect: mode,
    soundEvents,
    progress: nextProgress,
  };
}

export function buyPassiveUpgrade(world: BubbleWorld, id: PassiveUpgradeId): BuyUpgradeResult {
  const currentLevel = world.upgrades[id];
  const cost = getUpgradeCost(id, currentLevel);

  if (isUpgradeMaxed(id, currentLevel) || world.pops < cost) {
    return { purchased: false, cost, newLevel: currentLevel, progress: getWorldSnapshot(world) };
  }

  world.pops -= cost;
  world.upgrades[id] = currentLevel + 1;

  if (id === 'pins') syncSpikes(world);
  if (id === 'flow') world.spawnTimer = Math.min(world.spawnTimer, 0.05);
  if (id === 'rarity' && world.upgrades.rarity === 5) {
    // Reward unlocking Sovereign Bosses with an excited first arrival soon!
    world.bossTimer = Math.min(world.bossTimer, 8);
  }

  return {
    purchased: true,
    cost,
    newLevel: world.upgrades[id],
    progress: getWorldSnapshot(world),
  };
}

export function buyOrUpgradeMode(world: BubbleWorld, id: EquipModeId): BuyUpgradeResult {
  const currentLevel = world.modes[id];
  const cost = getUpgradeCost(id, currentLevel);

  if (isUpgradeMaxed(id, currentLevel) || world.pops < cost) {
    return { purchased: false, cost, newLevel: currentLevel, progress: getWorldSnapshot(world) };
  }

  world.pops -= cost;
  world.modes[id] = currentLevel + 1;
  if (currentLevel === 0 && id !== 'tap') {
    world.equippedMode = id;
  }

  return {
    purchased: true,
    cost,
    newLevel: world.modes[id],
    progress: getWorldSnapshot(world),
  };
}

export function equipMode(world: BubbleWorld, id: EquipModeId): boolean {
  if (id !== 'tap' && world.modes[id] <= 0) return false;
  world.equippedMode = id;
  return true;
}

export function resetWorldProgress(world: BubbleWorld, rng: Rng = Math.random): ProgressState {
  world.pops = 0;
  world.totalPopped = 0;
  world.cachedLevel = 1;
  world.cachedTotalPopped = 0;
  world.upgrades = { flow: 0, value: 0, fresh: 0, power: 0, rarity: 0, pins: 0, spikeBonus: 0, streak: 0, bounty: 0, fever: 0 };
  world.modes = { tap: 0, rapid: 0, chain: 0 };
  world.equippedMode = 'tap';
  world.spawnTimer = 0.4;
  world.bossTimer = 26;
  world.titanTimer = TITAN_FIRST_ARRIVAL;
  world.hitStopTimer = 0;
  world.shakeIntensity = 0;
  world.rapid.held = false;
  world.rapid.cooldown = 0;
  world.rapid.fireFlash = 0;
  world.streakHits = 0;
  world.streakIdle = 0;
  world.tapPace = 0;
  world.feverMeter = 0;
  world.feverLeft = 0;
  world.recentIncome = 0;
  world.bubbles = [];

  for (let i = 0; i < world.arcs.length; i++) world.arcs[i].active = false;
  for (let i = 0; i < world.rapidBeams.length; i++) world.rapidBeams[i].active = false;
  for (let i = 0; i < world.chainQueue.length; i++) world.chainQueue[i].active = false;
  for (let i = 0; i < world.droplets.length; i++) world.droplets[i].active = false;
  for (let i = 0; i < world.rings.length; i++) world.rings[i].active = false;
  for (let i = 0; i < world.cues.length; i++) world.cues[i].active = false;
  world.recentPayouts = [];
  world.recentPayoutCursor = 0;

  syncSpikes(world);
  seedInitialBubbles(world, rng);
  return getWorldSnapshot(world);
}
