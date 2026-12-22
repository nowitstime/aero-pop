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
    value: 0,
    hits: 1,
    sinceHit: 0,
    weight: 1,
    age: 0,
    into: null,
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

export type CueStyle = 'now' | 'total' | 'stream' | 'big';
let cueStyle: CueStyle = 'now';
let typicalPayout = 0;

export function setCueStyle(style: CueStyle): void {
  cueStyle = style;
  typicalPayout = 0;
}

export function getCueStyle(): CueStyle {
  return cueStyle;
}

const TOTAL_REACH = 170;
const TOTAL_SPAN = 1.3;
const MAX_BIG_CUES = 3;

/** Older totals slide up out of the way of newer ones */
export function separateTotals(world: BubbleWorld, dt: number): void {
  if (cueStyle !== 'total') return;
  for (const a of world.cues) {
    if (!a.active || a.into || a.isBoss) continue;
    for (const b of world.cues) {
      if (b === a || !b.active || b.into || b.isBoss || a.age < b.age || (a.age === b.age && a.x > b.x)) continue;
      const overlap = 48 - Math.abs(a.y - b.y);
      if (overlap > 0 && Math.abs(a.x - b.x) < 165) a.y -= Math.min(overlap, dt * 420);
    }
  }
}

/** Next slot, stepping over totals that are still on screen so sparks never erase them */
function takeCue(world: BubbleWorld): FloatingCue {
  for (let i = 0; i < world.cues.length; i++) {
    const cue = world.cues[world.cueCursor];
    world.cueCursor = (world.cueCursor + 1) % world.cues.length;
    if (!cue.active || cueStyle !== 'total' || cue.into) return cue;
  }
  return world.cues[world.cueCursor];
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
  const floor = world.height - (world.width < 640 ? 104 : 40);
  let y0 = Math.max(52, y - radius * 0.15);
  if (cueStyle === 'total' || cueStyle === 'big') y0 = Math.min(floor, y0);
  let weight = 1;
  if (!isBoss && cueStyle === 'total') {
    let best: FloatingCue | null = null;
    let bestDist = Math.max(TOTAL_REACH, Math.min(230, world.width * 0.55));
    for (const c of world.cues) {
      if (!c.active || c.isBoss || c.into || c.sinceHit > 0.45 || c.age > TOTAL_SPAN) continue;
      const dist = Math.hypot(c.x - x, c.y - y0);
      if (dist < bestDist) {
        bestDist = dist;
        best = c;
      }
    }
    if (best) {
      best.value += payout;
      best.hits += 1;
      best.sinceHit = 0;
      best.life = 0.13;
      best.maxLife = 0.95;
      best.vy = -26;
      best.x += (x - best.x) * 0.12;
      best.y += (y0 - best.y) * 0.12;
      best.text = `+${formatCompactNumber(best.value)}`;
      best.freshMult = 1;
      const spark = takeCue(world);
      if (spark !== best) {
        Object.assign(spark, { active: true, x, y, vy: 0, life: 0, maxLife: 0.24, hue, isBoss: false, isCrystal, into: best });
      }
      return;
    }
    for (const c of world.cues) {
      if (c.active && !c.into && Math.abs(c.x - x) < 150 && Math.abs(c.y - y0) < 48) y0 = Math.max(52, c.y - 52);
    }
  }
  if (!isBoss && cueStyle === 'big') {
    typicalPayout = typicalPayout === 0 ? payout : typicalPayout * 0.94 + payout * 0.06;
    weight = Math.max(0.8, Math.min(1.75, 1 + Math.log2(Math.max(0.5, payout / typicalPayout)) * 0.25));
    const shown = world.cues.filter((c) => c.active && !c.isBoss && c.life < c.maxLife * 0.5);
    if (shown.length >= MAX_BIG_CUES) {
      const least = shown.reduce((a, b) => (a.value < b.value ? a : b));
      if (payout <= least.value) return;
      least.life = least.maxLife * 0.8;
    }
    shown.sort((a, b) => b.y - a.y);
    for (const c of shown) {
      if (Math.abs(c.x - x) < 150 && Math.abs(c.y - y0) < 46) y0 = Math.max(52, c.y - 50);
    }
  }

  const cue = takeCue(world);
  cue.active = true;
  cue.x = Math.max(36, Math.min(world.width - 36, x));
  cue.y = y0;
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
  cue.value = payout;
  cue.hits = 1;
  cue.sinceHit = 0;
  cue.weight = weight;
  cue.age = 0;
  cue.into = null;
  if (cueStyle !== 'now' && !isBoss) {
    cue.text = `+${formatCompactNumber(payout)}`;
    cue.freshMult = 1;
    if (cueStyle === 'stream') {
      cue.vy = -30;
      cue.maxLife = 0.85;
    }
  }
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
