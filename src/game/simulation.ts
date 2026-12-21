import {
  computeLevelFromTotal,
  computeProgressState,
  getBubbleLiveHue,
  getBubblePayout,
  getChainBranches,
  getChainJumpRange,
  getChainTargets,
  getCrystalHpRange,
  getPopDamage,
  getRapidBeams,
  getRapidFireRate,
  getRapidReach,
  getSplashMaxHits,
  getSplashRadius,
  getTargetBubbleCount,
  getUpgradeCost,
  hasSplashEcho,
  isUpgradeMaxed,
  MODE_CONFIGS,
  PASSIVE_UPGRADE_CONFIGS,
  PIN_HALF_BASE_PX,
  PIN_LENGTH_PX,
  rollBubbleSpectrum,
} from './balance';
import {
  createEmptyArc,
  createEmptyChainHop,
  createEmptyCue,
  createEmptyDroplet,
  createEmptyRapidBeam,
  createEmptyRing,
  createEmptyWave,
  enqueueChainHop,
  MAX_ARCS,
  MAX_CHAIN_QUEUE,
  MAX_CUES,
  MAX_DROPLETS,
  MAX_RAPID_BEAMS,
  MAX_RINGS,
  MAX_WAVES,
  spawnChainArc,
  spawnCrackSparks,
  spawnPopEffects,
  spawnRapidBeam,
  spawnSplashWave,
} from './effects';
import { sanitizeNonNegInt } from './storage';
import type {
  Bubble,
  BubbleWorld,
  BuyUpgradeResult,
  CeilingPin,
  EquipModeId,
  ModeLevels,
  PassiveUpgradeId,
  PopResult,
  ProgressState,
  Rng,
  SavedGameData,
  SoundEvent,
  StepResult,
  UnlockableModeId,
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

export function syncCeilingPins(world: BubbleWorld): void {
  const count = Math.max(0, Math.min(PASSIVE_UPGRADE_CONFIGS.pins.maxLevel, world.upgrades.pins));
  if (count === 0) {
    world.pins = [];
    return;
  }

  const margin = Math.min(82, world.width * 0.08);
  const span = Math.max(80, world.width - margin * 2);
  const nextPins: CeilingPin[] = [];

  for (let i = 0; i < count; i++) {
    const frac = count === 1 ? 0.5 : i / (count - 1);
    const baseX = margin + frac * span;
    const prev = world.pins[i];
    nextPins.push({
      id: i + 1,
      baseX,
      x: baseX,
      length: PIN_LENGTH_PX,
      swayAmp: Math.min(10, Math.max(4, span / Math.max(8, count * 4))),
      swaySpeed: 0.5 + (i % 4) * 0.12,
      swayPhase: i * 1.05,
      flash: prev ? prev.flash : 0,
    });
  }
  world.pins = nextPins;
}

/**
 * Spawns a bubble:
 * - Calm slow drift early; brisk energetic sky stream at high Flow levels.
 * - Higher-value spectrum bubbles bias noticeably smaller like bright jewels.
 * - Multi-HP Crystal-Core bubbles scale smoothly with Pop Power into endgame.
 */
export function createBubble(
  world: BubbleWorld,
  rng: Rng = Math.random,
  initialY?: number
): Bubble {
  const isCompact = world.width < 640;
  const spectrum = rollBubbleSpectrum(world.upgrades.rarity, rng);

  const snapLevel = getWorldLevel(world);
  // Gentle 8% crystal chance at Tier 1, scaling up to 24% at endgame
  const crystalChance = Math.min(0.24, 0.08 + Math.min(12, snapLevel - 1) * 0.013);
  const isCrystal = rng() < crystalChance;

  let maxHp = 1;
  let baseValue = spectrum.baseValue;
  let radius: number;

  if (isCrystal) {
    const powerAnchor = Math.max(1, getPopDamage(world.upgrades.power));
    const { minHp, maxHp: maxHpCap } = getCrystalHpRange(world.upgrades.power, snapLevel);
    maxHp = minHp + Math.floor(rng() * (maxHpCap - minHp + 1));
    const toughness = Math.min(
      18,
      (maxHp / powerAnchor) * 1.4 + Math.min(12, world.upgrades.power * 0.45)
    );
    baseValue = Math.max(5, Math.round((spectrum.baseValue + 2.5) * (2.1 + toughness * 0.85)));
    const minC = isCompact ? 34 : 40;
    const maxC = isCompact ? 50 : 62;
    radius = minC + rng() * (maxC - minC);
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
  // Slower serene drift at Lv 0 (26-44 px/s), accelerating up to 3.25x fast endgame rush at Lv 30!
  const flowBoost = 1 + world.upgrades.flow * 0.075;
  const crystalSlow = isCrystal ? 0.8 : 1;
  const vy = (26 + (1 - sizeNorm) * 20 + rng() * 12) * flowBoost * crystalSlow;

  const y = initialY !== undefined ? initialY : world.height + radius + 10 + rng() * 60;

  return {
    id: world.nextId++,
    x: baseX,
    y,
    baseX,
    radius,
    vx: 0,
    vy,
    pinGlances: 0,
    pinImmuneTimer: 0,
    swayAmp: isCrystal ? 7 + rng() * 10 : 10 + rng() * 20,
    swaySpeed: 0.48 + rng() * 0.62,
    swayPhase: rng() * Math.PI * 2,
    wobbleSpeed: isCrystal ? 1.05 + rng() * 0.45 : 1.5 + rng() * 1.2,
    wobblePhase: rng() * Math.PI * 2,
    rarity: spectrum.rarity,
    baseValue,
    hp: maxHp,
    maxHp,
    hitFlash: 0,
    hitSquash: 0,
    crackSeed: rng() * Math.PI * 2,
    hueStart: isCrystal && spectrum.rarity === 0 ? 190 : spectrum.hueStart,
    hueSpan: isCrystal && spectrum.rarity === 0 ? 36 : spectrum.hueSpan,
    colorSpeed: isCrystal && spectrum.rarity === 0 ? 0.8 : spectrum.colorSpeed,
    colorPhase: rng() * Math.PI * 2,
    age: 0,
    scaleIn: initialY !== undefined ? 1 : 0.72,
  };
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
    power: sanitizeNonNegInt(saved?.upgrades?.power, PASSIVE_UPGRADE_CONFIGS.power.maxLevel),
    rarity: sanitizeNonNegInt(saved?.upgrades?.rarity, PASSIVE_UPGRADE_CONFIGS.rarity.maxLevel),
    pins: sanitizeNonNegInt(saved?.upgrades?.pins, PASSIVE_UPGRADE_CONFIGS.pins.maxLevel),
  };
  const modes: ModeLevels = {
    rapid: sanitizeNonNegInt(saved?.modes?.rapid, MODE_CONFIGS.rapid.maxLevel),
    splash: sanitizeNonNegInt(saved?.modes?.splash, MODE_CONFIGS.splash.maxLevel),
    chain: sanitizeNonNegInt(saved?.modes?.chain, MODE_CONFIGS.chain.maxLevel),
  };

  let equippedMode: EquipModeId = saved?.equippedMode ?? 'tap';
  if (
    equippedMode !== 'tap' &&
    (equippedMode !== 'rapid' && equippedMode !== 'splash' && equippedMode !== 'chain'
      ? true
      : modes[equippedMode] <= 0)
  ) {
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
    pops,
    totalPopped,
    cachedLevel: computeLevelFromTotal(totalPopped).level,
    cachedTotalPopped: totalPopped,
    upgrades,
    modes,
    equippedMode,
    rapid: { held: false, x: safeW * 0.5, y: safeH * 0.5, cooldown: 0, fireFlash: 0 },
    pins: [],
    bubbles: [],
    waves: Array.from({ length: MAX_WAVES }, createEmptyWave),
    waveCursor: 0,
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
  };

  syncCeilingPins(world);
  seedInitialBubbles(world, rng);

  return world;
}

export function resizeWorld(world: BubbleWorld, width: number, height: number): void {
  const nextW = Math.max(320, width);
  const nextH = Math.max(320, height);
  const scaleX = world.width > 0 ? nextW / world.width : 1;
  world.width = nextW;
  world.height = nextH;

  for (let i = 0; i < world.bubbles.length; i++) {
    const b = world.bubbles[i];
    b.baseX = clampX(b.baseX * scaleX, b.radius, nextW);
    b.x = clampX(b.x * scaleX, b.radius, nextW);
  }
  syncCeilingPins(world);
}

function damageBubbleAtIndex(
  world: BubbleWorld,
  index: number,
  damage: number,
  rng: Rng,
  shockwaveRadius?: number
): {
  bubble: Bubble;
  popped: boolean;
  payout: number;
  wasCrystal: boolean;
  damageRatio: number;
} {
  const bubble = world.bubbles[index];
  const wasCrystal = bubble.maxHp > 1;
  const liveHue = getBubbleLiveHue(bubble, world.time);
  bubble.hp -= Math.max(1, damage);

  if (bubble.hp > 0) {
    bubble.hitFlash = 1;
    bubble.hitSquash = 1;
    spawnCrackSparks(world, bubble.x, bubble.y, bubble.radius, liveHue, rng);
    const damageRatio = (bubble.maxHp - bubble.hp) / Math.max(1, bubble.maxHp);
    return { bubble, popped: false, payout: 0, wasCrystal, damageRatio };
  }

  world.bubbles.splice(index, 1);
  const payout = getBubblePayout(bubble, world.upgrades.value);
  world.pops += payout;
  world.totalPopped += payout;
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
    shockwaveRadius
  );
  return { bubble, popped: true, payout, wasCrystal, damageRatio: 1 };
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

/**
 * Finds the nearest bubble inside the Rapid sweeping aura around (x, y), optionally excluding IDs.
 */
function findNearestBubbleInRadius(
  world: BubbleWorld,
  x: number,
  y: number,
  reach: number,
  excludeIds?: number[]
): number {
  let bestIdx = -1;
  let bestDistSq = Infinity;
  for (let i = 0; i < world.bubbles.length; i++) {
    const b = world.bubbles[i];
    if (excludeIds && excludeIds.includes(b.id)) continue;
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

function fireRapidVolley(
  world: BubbleWorld,
  x: number,
  y: number,
  rng: Rng,
  initialTargetIdx?: number
): {
  fired: boolean;
  poppedCount: number;
  crackedCount: number;
  crystalShattered: boolean;
  valueEarned: number;
  highestRarity: number;
  firstBubble?: Bubble;
  firstPopped?: boolean;
  firstWasCrystal?: boolean;
  soundEvents: SoundEvent[];
} {
  const reach = getRapidReach(world.modes.rapid);
  const beamCount = getRapidBeams(world.modes.rapid);
  const damage = getPopDamage(world.upgrades.power);
  const chosenIds: number[] = [];
  const soundEvents: SoundEvent[] = [];

  let fired = false;
  let poppedCount = 0;
  let crackedCount = 0;
  let crystalShattered = false;
  let valueEarned = 0;
  let highestRarity = 0;
  let firstBubble: Bubble | undefined;
  let firstPopped: boolean | undefined;
  let firstWasCrystal: boolean | undefined;

  for (let shot = 0; shot < beamCount; shot++) {
    let targetIdx = -1;
    if (shot === 0 && initialTargetIdx !== undefined && initialTargetIdx >= 0) {
      targetIdx = initialTargetIdx;
    } else {
      targetIdx = findNearestBubbleInRadius(world, x, y, reach, chosenIds);
      if (targetIdx === -1 && chosenIds.length > 0) {
        // Fallback to any remaining surviving bubble (e.g. a tough Crystal) inside reach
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

    const dmgRes = damageBubbleAtIndex(world, targetIdx, damage, rng);
    if (!firstBubble) {
      firstBubble = dmgRes.bubble;
      firstPopped = dmgRes.popped;
      firstWasCrystal = dmgRes.wasCrystal;
    }

    if (dmgRes.popped) {
      poppedCount += 1;
      valueEarned += dmgRes.payout;
      if (dmgRes.wasCrystal) {
        crystalShattered = true;
        soundEvents.push({ type: 'crystalShatter' });
      }
      if (dmgRes.bubble.rarity > highestRarity) highestRarity = dmgRes.bubble.rarity;
    } else {
      crackedCount += 1;
      soundEvents.push({ type: 'glassClink', damageRatio: dmgRes.damageRatio });
    }
  }

  if (fired) {
    const rate = getRapidFireRate(world.modes.rapid);
    world.rapid.cooldown = 1 / Math.max(0.5, rate);
    world.rapid.fireFlash = 1;
    soundEvents.push({ type: 'mode', mode: 'rapid' });
  }

  return {
    fired,
    poppedCount,
    crackedCount,
    crystalShattered,
    valueEarned,
    highestRarity,
    firstBubble,
    firstPopped,
    firstWasCrystal,
    soundEvents,
  };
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

  world.time += dt;

  // Update ceiling pins
  const swayScale = reducedMotion ? 0.25 : 1;
  for (let i = 0; i < world.pins.length; i++) {
    const pin = world.pins[i];
    pin.x =
      pin.baseX + Math.sin(world.time * pin.swaySpeed + pin.swayPhase) * pin.swayAmp * swayScale;
    if (pin.flash > 0) pin.flash = Math.max(0, pin.flash - dt * 3.8);
  }

  let poppedCount = 0;
  let crackedCount = 0;
  let crystalShattered = false;
  let chainHopped = false;
  let rapidFired = false;
  let pinDeflected = false;
  let valueEarned = 0;
  let highestRarity = 0;

  // 1. Reworked Rapid: sweeping Liquid Glass aura auto-locks & zaps nearest bubble(s) inside reach
  if (world.rapid.cooldown > 0) {
    world.rapid.cooldown = Math.max(0, world.rapid.cooldown - dt);
  }
  if (world.rapid.fireFlash > 0) {
    world.rapid.fireFlash = Math.max(0, world.rapid.fireFlash - dt * 6.5);
  }
  if (
    enableActivePlay &&
    world.equippedMode === 'rapid' &&
    world.modes.rapid > 0 &&
    world.rapid.held &&
    world.rapid.cooldown <= 0
  ) {
    const volley = fireRapidVolley(world, world.rapid.x, world.rapid.y, rng);
    if (volley.fired) {
      rapidFired = true;
      poppedCount += volley.poppedCount;
      crackedCount += volley.crackedCount;
      valueEarned += volley.valueEarned;
      if (volley.crystalShattered) crystalShattered = true;
      if (volley.highestRarity > highestRarity) highestRarity = volley.highestRarity;
      soundEvents.push(...volley.soundEvents);
    }
  }

  // 2. Advance staged expanding Splash Waves (continue visual expansion until maxRadius even after hits exhausted)
  for (let i = 0; i < world.waves.length; i++) {
    const wave = world.waves[i];
    if (!wave.active) continue;
    if (wave.delay > 0) {
      if (enableActivePlay) {
        wave.delay -= dt;
      }
      continue;
    }
    wave.radius += wave.speed * dt;
    if (enableActivePlay && wave.hitsRemaining > 0) {
      for (let bIdx = world.bubbles.length - 1; bIdx >= 0 && wave.hitsRemaining > 0; bIdx--) {
        const b = world.bubbles[bIdx];
        if (wave.hitIds.includes(b.id)) continue;
        const dist = Math.hypot(b.x - wave.x, b.y - wave.y);
        if (dist <= wave.radius + b.radius * 0.45) {
          wave.hitIds.push(b.id);
          wave.hitsRemaining -= 1;
          const dmgRes = damageBubbleAtIndex(world, bIdx, wave.damage, rng);
          if (dmgRes.popped) {
            poppedCount += 1;
            valueEarned += dmgRes.payout;
            if (dmgRes.wasCrystal) {
              crystalShattered = true;
              soundEvents.push({ type: 'crystalShatter' });
            } else {
              soundEvents.push({
                type: 'pop',
                radius: dmgRes.bubble.radius,
                rarity: dmgRes.bubble.rarity,
                passive: true,
              });
            }
            if (dmgRes.bubble.rarity > highestRarity) highestRarity = dmgRes.bubble.rarity;
          } else {
            crackedCount += 1;
            soundEvents.push({ type: 'glassClink', damageRatio: dmgRes.damageRatio });
          }
        }
      }
    }
    if (wave.radius >= wave.maxRadius) {
      wave.active = false;
    }
  }

  // 3. Advance staged Prism Chain hops (active play only so title screen never scores/pops)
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
        if (hop.visitedIds.includes(b.id)) continue;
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

      const dmgRes = damageBubbleAtIndex(world, bestIdx, hop.damage, rng);
      if (dmgRes.popped) {
        poppedCount += 1;
        valueEarned += dmgRes.payout;
        if (dmgRes.wasCrystal) {
          crystalShattered = true;
          soundEvents.push({ type: 'crystalShatter' });
        }
        if (dmgRes.bubble.rarity > highestRarity) highestRarity = dmgRes.bubble.rarity;
      } else {
        crackedCount += 1;
        soundEvents.push({ type: 'glassClink', damageRatio: dmgRes.damageRatio });
      }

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

  // 4. Update active bubbles & UNSTICKABLE Ceiling Spike tip-pierce + smooth flank-glide physics
  const driftScale = reducedMotion ? 0.72 : 1;
  for (let i = world.bubbles.length - 1; i >= 0; i--) {
    const b = world.bubbles[i];
    b.age += dt;

    // Bubbles ALWAYS rise continuously upward (never reversed downward by spikes -> impossible to get stuck!)
    b.y -= b.vy * driftScale * dt;

    if (b.vx !== 0) {
      b.baseX = clampX(b.baseX + b.vx * dt, b.radius, world.width);
      b.vx *= Math.max(0, 1 - 3.6 * dt);
      if (Math.abs(b.vx) < 1.5) b.vx = 0;
    }

    b.scaleIn = Math.min(1, b.scaleIn + dt * 2.4);
    if (b.hitFlash > 0) b.hitFlash = Math.max(0, b.hitFlash - dt * 6.5);
    if (reducedMotion) {
      b.hitSquash = 0;
    } else if (b.hitSquash > 0) {
      b.hitSquash = Math.max(0, b.hitSquash - dt * 5.8);
    }
    if (b.pinImmuneTimer > 0) b.pinImmuneTimer = Math.max(0, b.pinImmuneTimer - dt);

    const targetX = b.baseX + Math.sin(world.time * b.swaySpeed + b.swayPhase) * b.swayAmp * swayScale;
    b.x = clampX(targetX, b.radius, world.width);

    if (
      enableActivePlay &&
      world.pins.length > 0 &&
      b.pinImmuneTimer <= 0 &&
      b.y - b.radius <= PIN_LENGTH_PX + 4 &&
      b.y > -b.radius * 0.4
    ) {
      let poppedByPin = false;

      for (let pIdx = 0; pIdx < world.pins.length; pIdx++) {
        const pin = world.pins[pIdx];
        const dxTip = b.x - pin.x;
        const dyTip = b.y - pin.length;

        if (Math.abs(dxTip) > b.radius + PIN_HALF_BASE_PX + 4) continue;

        const sizeNorm = Math.max(0, Math.min(1, (b.radius - 18) / 40));
        // Reliable tip pierce window: rewards aligning with sharp crystal tips & scales slightly with pin density
        const tipAlignWindow = 6.5 + sizeNorm * 11.5 + Math.min(4, world.upgrades.pins * 0.22);
        const distToTip = Math.hypot(dxTip, dyTip);
        const pressedIntoTip =
          b.y >= pin.length - b.radius * 0.45 &&
          distToTip <= b.radius - 1.2 &&
          Math.abs(dxTip) <= tipAlignWindow;

        if (pressedIntoTip) {
          pin.flash = 1;
          const pinDamage = Math.max(2, getPopDamage(world.upgrades.power));
          const dmgRes = damageBubbleAtIndex(world, i, pinDamage, rng);
          if (dmgRes.popped) {
            poppedCount += 1;
            valueEarned += dmgRes.payout;
            if (dmgRes.wasCrystal) {
              crystalShattered = true;
              soundEvents.push({ type: 'crystalShatter' });
            } else {
              soundEvents.push({
                type: 'pop',
                radius: dmgRes.bubble.radius,
                rarity: dmgRes.bubble.rarity,
                passive: true,
              });
            }
            if (dmgRes.bubble.rarity > highestRarity) highestRarity = dmgRes.bubble.rarity;
            poppedByPin = true;
          } else {
            // Surviving multi-HP crystal bubble gets clean pass-through grace so it NEVER stalls!
            crackedCount += 1;
            b.pinImmuneTimer = 0.7;
            b.vx = (dxTip >= 0 ? 1 : -1) * 70;
            soundEvents.push({ type: 'glassClink', damageRatio: dmgRes.damageRatio });
          }
          break;
        }

        // Slanted flank glide (sideways only, ZERO downward push, max 2 glances before guaranteed escape!)
        const sideSign = dxTip >= 0 ? 1 : -1;
        const ax = pin.x + sideSign * PIN_HALF_BASE_PX;
        const ay = 0;
        const ex = pin.x - ax;
        const ey = pin.length - ay;
        const eLenSq = ex * ex + ey * ey;
        const tProj = Math.max(0, Math.min(1, ((b.x - ax) * ex + (b.y - ay) * ey) / eLenSq));
        const closestX = ax + ex * tProj;
        const closestY = ay + ey * tProj;

        const sepDist = Math.hypot(b.x - closestX, b.y - closestY);
        if (sepDist < b.radius) {
          if (b.pinGlances >= 2) {
            // Guaranteed pass-through after 2 glances: impossible to ever pin-trap a bubble!
            b.pinImmuneTimer = 0.85;
            break;
          }
          const overlap = b.radius - sepDist;
          b.baseX = clampX(b.baseX + sideSign * (overlap + 2.5), b.radius, world.width);
          b.x = clampX(b.x + sideSign * (overlap + 2.5), b.radius, world.width);
          b.vx = sideSign * (115 + (1 - sizeNorm) * 75);
          b.hitSquash = reducedMotion ? 0 : 0.65;
          b.pinGlances += 1;
          b.pinImmuneTimer = 0.16;
          pin.flash = Math.max(pin.flash, 0.42);
          pinDeflected = true;
          soundEvents.push({ type: 'pinDeflect' });
          break;
        }
      }

      if (poppedByPin) continue;
    }

    if (b.y + b.radius * 1.2 < -8) {
      world.bubbles.splice(i, 1);
    }
  }

  // 5. Spawn replacement bubbles: always at 100% real dt regardless of reducedMotion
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
      1 / (1 + world.upgrades.flow * 0.28 + world.upgrades.flow * world.upgrades.flow * 0.015);
    const baseDelay = deficit > 3 ? 0.58 + rng() * 0.36 : 1.05 + rng() * 0.55;
    world.spawnTimer = Math.max(0.04, baseDelay * flowFactor);
  }

  // 6. Update pooled visual effects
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

export function findTopmostBubbleIndexAt(world: BubbleWorld, x: number, y: number): number {
  for (let i = world.bubbles.length - 1; i >= 0; i--) {
    const b = world.bubbles[i];
    const dx = x - b.x;
    const dy = y - b.y;
    const hitRadius = b.radius + HIT_PADDING_PX;
    if (dx * dx + dy * dy <= hitRadius * hitRadius) {
      return i;
    }
  }
  return -1;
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
    if (world.rapid.cooldown > 0) {
      return {
        hit: false,
        popped: false,
        crackedOnly: false,
        wasCrystal: false,
        valueEarned: 0,
        rarity: 0,
        leveledUp: false,
        triggeredEffect: mode,
        soundEvents,
        progress: prevProgress,
      };
    }

    let hitIndex = findTopmostBubbleIndexAt(world, x, y);
    if (hitIndex === -1) {
      hitIndex = findNearestBubbleInRadius(world, x, y, getRapidReach(world.modes.rapid));
    }

    if (hitIndex === -1) {
      return {
        hit: false,
        popped: false,
        crackedOnly: false,
        wasCrystal: false,
        valueEarned: 0,
        rarity: 0,
        leveledUp: false,
        triggeredEffect: mode,
        soundEvents,
        progress: prevProgress,
      };
    }

    const volley = fireRapidVolley(world, x, y, rng, hitIndex);
    soundEvents.push(...volley.soundEvents);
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
    return {
      hit: false,
      popped: false,
      crackedOnly: false,
      wasCrystal: false,
      valueEarned: 0,
      rarity: 0,
      leveledUp: false,
      triggeredEffect: mode,
      soundEvents,
      progress: prevProgress,
    };
  }

  const damage = getPopDamage(world.upgrades.power);
  const splashLv = mode === 'splash' ? world.modes.splash : 0;
  const shockwaveRadius = splashLv > 0 ? getSplashRadius(splashLv) : undefined;

  const targetBubble = world.bubbles[hitIndex];
  const bx = targetBubble.x;
  const by = targetBubble.y;
  const bId = targetBubble.id;
  const bRadius = targetBubble.radius;
  const bRarity = targetBubble.rarity;
  const bHue = getBubbleLiveHue(targetBubble, world.time);

  const dmgRes = damageBubbleAtIndex(world, hitIndex, damage, rng, shockwaveRadius);

  if (mode === 'splash' && world.modes.splash > 0) {
    const radius = getSplashRadius(world.modes.splash);
    const maxHits = getSplashMaxHits(world.modes.splash);
    spawnSplashWave(world, bx, by, radius, damage, maxHits, bId, bHue, 0, false);
    if (hasSplashEcho(world.modes.splash)) {
      spawnSplashWave(
        world,
        bx,
        by,
        Math.round(radius * 0.82),
        damage,
        Math.max(2, Math.floor(maxHits * 0.65)),
        bId,
        (bHue + 42) % 360,
        0.13,
        true
      );
    }
    soundEvents.push({ type: 'mode', mode: 'splash' });
  } else if (mode === 'chain' && world.modes.chain > 0) {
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

  if (id === 'pins') syncCeilingPins(world);
  if (id === 'flow') world.spawnTimer = Math.min(world.spawnTimer, 0.05);

  return {
    purchased: true,
    cost,
    newLevel: world.upgrades[id],
    progress: getWorldSnapshot(world),
  };
}

export function buyOrUpgradeMode(world: BubbleWorld, id: UnlockableModeId): BuyUpgradeResult {
  const currentLevel = world.modes[id];
  const cost = getUpgradeCost(id, currentLevel);

  if (isUpgradeMaxed(id, currentLevel) || world.pops < cost) {
    return { purchased: false, cost, newLevel: currentLevel, progress: getWorldSnapshot(world) };
  }

  world.pops -= cost;
  world.modes[id] = currentLevel + 1;
  if (currentLevel === 0) {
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
  world.upgrades = { flow: 0, value: 0, power: 0, rarity: 0, pins: 0 };
  world.modes = { rapid: 0, splash: 0, chain: 0 };
  world.equippedMode = 'tap';
  world.spawnTimer = 0.4;
  world.rapid.held = false;
  world.rapid.cooldown = 0;
  world.rapid.fireFlash = 0;
  world.bubbles = [];

  for (let i = 0; i < world.arcs.length; i++) world.arcs[i].active = false;
  for (let i = 0; i < world.rapidBeams.length; i++) world.rapidBeams[i].active = false;
  for (let i = 0; i < world.waves.length; i++) world.waves[i].active = false;
  for (let i = 0; i < world.chainQueue.length; i++) world.chainQueue[i].active = false;
  for (let i = 0; i < world.droplets.length; i++) world.droplets[i].active = false;
  for (let i = 0; i < world.rings.length; i++) world.rings[i].active = false;
  for (let i = 0; i < world.cues.length; i++) world.cues[i].active = false;

  syncCeilingPins(world);
  seedInitialBubbles(world, rng);
  return getWorldSnapshot(world);
}
