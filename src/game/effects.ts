import { formatCompactNumber } from './balance';
import type {
  BubbleWorld,
  ChainArc,
  DropletParticle,
  FloatingCue,
  PendingChainHop,
  PopRing,
  RapidBeam,
  Rng,
  SplashWave,
} from './types';

export const MAX_DROPLETS = 280;
export const MAX_RINGS = 48;
export const MAX_CUES = 42;
export const MAX_ARCS = 56;
export const MAX_RAPID_BEAMS = 24;
export const MAX_WAVES = 16;
export const MAX_CHAIN_QUEUE = 28;

export function createEmptyDroplet(): DropletParticle {
  return { active: false, x: 0, y: 0, vx: 0, vy: 0, radius: 3, life: 0, maxLife: 0.4, hue: 195, shard: false };
}

export function createEmptyRing(): PopRing {
  return {
    active: false,
    x: 0,
    y: 0,
    startRadius: 20,
    maxRadius: 48,
    life: 0,
    maxLife: 0.3,
    hue: 195,
    isShockwave: false,
    burstRadius: 0,
    burstClear: true,
  };
}

export function createEmptyCue(): FloatingCue {
  return {
    active: false,
    x: 0,
    y: 0,
    vy: -42,
    life: 0,
    maxLife: 0.65,
    text: '+1',
    rarity: 0,
    hue: 196,
    isCrystal: false,
    isBoss: false,
    freshMult: 1,
  };
}

export function createEmptyArc(): ChainArc {
  return { active: false, x1: 0, y1: 0, x2: 0, y2: 0, life: 0, maxLife: 0.36, hue: 196 };
}

export function createEmptyRapidBeam(): RapidBeam {
  return { active: false, x1: 0, y1: 0, x2: 0, y2: 0, life: 0, maxLife: 0.14, hue: 196 };
}

export function createEmptyWave(): SplashWave {
  return {
    active: false,
    delay: 0,
    x: 0,
    y: 0,
    radius: 0,
    maxRadius: 120,
    speed: 440,
    damage: 1,
    hitsRemaining: 0,
    hitIds: [],
    hue: 196,
    isEcho: false,
  };
}

export function createEmptyChainHop(): PendingChainHop {
  return {
    active: false,
    delay: 0,
    hopInterval: 0.072,
    fromX: 0,
    fromY: 0,
    hopsLeft: 0,
    maxJump: 220,
    damage: 1,
    visitedIds: [],
    hue: 196,
  };
}

export function spawnCrackSparks(
  world: BubbleWorld,
  x: number,
  y: number,
  radius: number,
  hue: number,
  rng: Rng = Math.random
): void {
  for (let i = 0; i < 6; i++) {
    const p = world.droplets[world.dropletCursor];
    world.dropletCursor = (world.dropletCursor + 1) % world.droplets.length;
    const angle = rng() * Math.PI * 2;
    const speed = 55 + rng() * 95;
    p.active = true;
    p.x = x + Math.cos(angle) * radius * 0.65;
    p.y = y + Math.sin(angle) * radius * 0.65;
    p.vx = Math.cos(angle) * speed;
    p.vy = Math.sin(angle) * speed - 12;
    p.radius = 2 + rng() * 2.2;
    p.life = 0;
    p.maxLife = 0.24 + rng() * 0.14;
    p.hue = hue;
    p.shard = false;
  }
}

export function spawnTapRipple(world: BubbleWorld, x: number, y: number): void {
  const ring = world.rings[world.ringCursor];
  world.ringCursor = (world.ringCursor + 1) % world.rings.length;
  ring.active = true;
  ring.x = x;
  ring.y = y;
  ring.startRadius = 4;
  ring.maxRadius = 26;
  ring.life = 0;
  ring.maxLife = 0.22;
  ring.hue = 196;
  ring.isShockwave = false;
  ring.burstRadius = 0;
}

/** Two gold rings and a spray of sparks as a shell opens */
export function spawnShellOpening(
  world: BubbleWorld,
  x: number,
  y: number,
  radius: number,
  hue: number,
  rng: Rng
): void {
  for (const size of [2.1, 2.9]) {
    const ring = world.rings[world.ringCursor];
    world.ringCursor = (world.ringCursor + 1) % world.rings.length;
    ring.active = true;
    ring.x = x;
    ring.y = y;
    ring.startRadius = radius;
    ring.maxRadius = radius * size;
    ring.life = 0;
    ring.maxLife = 0.42;
    ring.hue = hue;
    ring.isShockwave = false;
    ring.burstRadius = 0;
  }
  spawnCrackSparks(world, x, y, radius, hue, rng);
}

export function spawnPopEffects(
  world: BubbleWorld,
  x: number,
  y: number,
  radius: number,
  hue: number,
  payout: number,
  rarity: number,
  isCrystal: boolean,
  rng: Rng = Math.random,
  shockwaveRadius?: number,
  isBoss = false,
  freshMult = 1
): void {
  const ring = world.rings[world.ringCursor];
  world.ringCursor = (world.ringCursor + 1) % world.rings.length;
  ring.active = true;
  ring.x = x;
  ring.y = y;
  ring.startRadius = radius * 0.82;
  ring.maxRadius =
    shockwaveRadius ?? radius * (isBoss ? 3.2 : isCrystal ? 2.0 : rarity > 0.35 ? 1.7 : 1.5);
  ring.life = 0;
  ring.maxLife = isBoss ? 0.56 : shockwaveRadius ? 0.38 : isCrystal ? 0.38 : 0.34;
  ring.hue = isBoss ? 48 : hue;
  ring.isShockwave = Boolean(shockwaveRadius) || isBoss;
  ring.burstRadius = radius;
  ring.burstClear = rarity <= 0;

  if (isBoss) {
    const outerRing = world.rings[world.ringCursor];
    world.ringCursor = (world.ringCursor + 1) % world.rings.length;
    outerRing.active = true;
    outerRing.x = x;
    outerRing.y = y;
    outerRing.startRadius = radius * 1.1;
    outerRing.maxRadius = radius * 4.4;
    outerRing.life = 0;
    outerRing.maxLife = 0.72;
    outerRing.hue = 195;
    outerRing.isShockwave = true;
    outerRing.burstRadius = 0;
  }

  const dropletCount = isBoss
    ? 30
    : Math.min(22, Math.max(9, Math.round(radius * 0.26 + rarity * 6 + (isCrystal ? 7 : 0))));
  for (let i = 0; i < dropletCount; i++) {
    const p = world.droplets[world.dropletCursor];
    world.dropletCursor = (world.dropletCursor + 1) % world.droplets.length;
    const angle = (i / dropletCount) * Math.PI * 2 + (rng() - 0.5) * 0.35;
    const speed = (isBoss ? 145 : isCrystal ? 110 : 95) + rng() * (isBoss ? 185 : 145);
    p.active = true;
    p.x = x + Math.cos(angle) * radius * 0.72;
    p.y = y + Math.sin(angle) * radius * 0.72;
    p.vx = Math.cos(angle) * speed;
    p.vy = Math.sin(angle) * speed - 16;
    p.radius = (isBoss ? 3.2 : isCrystal ? 2.8 : 2.2) + rng() * 3.2;
    p.life = 0;
    p.maxLife = (isBoss ? 0.52 : 0.34) + rng() * 0.24;
    p.hue = isBoss ? (i * 29 + hue) % 360 : (hue + (rng() - 0.5) * 34 + 360) % 360;
    p.shard = i % 2 === 0;
  }

  spawnPayoutCue(world, x, y, radius, hue, payout, rarity, isCrystal, isBoss, freshMult);
}

/** Floating "+pops" text */
export function spawnPayoutCue(
  world: BubbleWorld,
  x: number,
  y: number,
  radius: number,
  hue: number,
  payout: number,
  rarity: number,
  isCrystal: boolean,
  isBoss: boolean,
  freshMult = 1
): void {
  const cue = world.cues[world.cueCursor];
  world.cueCursor = (world.cueCursor + 1) % world.cues.length;
  cue.active = true;
  cue.x = Math.max(36, Math.min(world.width - 36, x));
  cue.y = Math.max(52, y - radius * 0.15);
  cue.vy = y < 60 ? 22 : isBoss ? -42 : -52;
  cue.life = 0;
  cue.maxLife = isBoss ? 1.15 : isCrystal || rarity > 0.35 ? 0.88 : 0.7;
  cue.text =
    freshMult >= 1.25
      ? `+${formatCompactNumber(payout)} ×${freshMult.toFixed(1).replace(/\.0$/, '')}`
      : `+${formatCompactNumber(payout)}`;
  cue.rarity = rarity;
  cue.hue = isBoss ? 48 : hue;
  cue.isCrystal = isCrystal;
  cue.isBoss = isBoss;
  cue.freshMult = freshMult;
}

export function spawnChainArc(
  world: BubbleWorld,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  hue: number
): void {
  const arc = world.arcs[world.arcCursor];
  world.arcCursor = (world.arcCursor + 1) % world.arcs.length;
  arc.active = true;
  arc.x1 = x1;
  arc.y1 = y1;
  arc.x2 = x2;
  arc.y2 = y2;
  arc.life = 0;
  arc.maxLife = 0.38;
  arc.hue = hue;
}

export function spawnRapidBeam(
  world: BubbleWorld,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  hue: number
): void {
  const beam = world.rapidBeams[world.rapidBeamCursor];
  world.rapidBeamCursor = (world.rapidBeamCursor + 1) % world.rapidBeams.length;
  beam.active = true;
  beam.x1 = x1;
  beam.y1 = y1;
  beam.x2 = x2;
  beam.y2 = y2;
  beam.life = 0;
  beam.maxLife = 0.14;
  beam.hue = hue;
}

export function spawnSplashWave(
  world: BubbleWorld,
  x: number,
  y: number,
  maxRadius: number,
  damage: number,
  maxHits: number,
  primaryId: number,
  hue: number,
  delay = 0,
  isEcho = false
): void {
  const wave = world.waves[world.waveCursor];
  world.waveCursor = (world.waveCursor + 1) % world.waves.length;
  wave.active = true;
  wave.delay = delay;
  wave.x = x;
  wave.y = y;
  wave.radius = 18;
  wave.maxRadius = maxRadius;
  wave.speed = maxRadius / (isEcho ? 0.32 : 0.28);
  wave.damage = damage;
  wave.hitsRemaining = maxHits;
  wave.hitIds = [primaryId];
  wave.hue = hue;
  wave.isEcho = isEcho;
}

export function enqueueChainHop(
  world: BubbleWorld,
  fromX: number,
  fromY: number,
  hopsLeft: number,
  maxJump: number,
  damage: number,
  visitedIds: number[],
  hue: number,
  hopInterval: number,
  initialDelay?: number
): void {
  if (hopsLeft <= 0) return;
  const item = world.chainQueue[world.chainQueueCursor];
  world.chainQueueCursor = (world.chainQueueCursor + 1) % world.chainQueue.length;
  item.active = true;
  item.delay = initialDelay ?? hopInterval;
  item.hopInterval = hopInterval;
  item.fromX = fromX;
  item.fromY = fromY;
  item.hopsLeft = hopsLeft;
  item.maxJump = maxJump;
  item.damage = damage;
  item.visitedIds = visitedIds;
  item.hue = hue;
}
