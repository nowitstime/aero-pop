import {
  getBubbleLiveHue,
  getFeverMultiplier,
  getFeverSeconds,
  getRapidFireRate,
  getRapidReach,
  getSwiftSpeed,
  isShellClosed,
  type Bubble,
  type BubbleWorld,
  type FloatingCue,
  type DropletParticle,
  type ChainArc,
  type PopRing,
  type RapidBeam,
  type RapidPointerState,
  type SkySpike,
} from './bubbleEngine';
import { markRepainted, type DrawContext } from './drawContext';

export interface RenderOptions {
  hoveredBubbleId: number | null;
  pointerPos: { x: number; y: number } | null;
  reducedMotion: boolean;
}

const SPRITE_SIZE = 192;
const SPRITE_HALF = SPRITE_SIZE / 2;
const SPRITE_RADIUS = 78;
const SPECTRUM_STOPS = 36;

interface BubbleSpriteBank {
  baseNormal: HTMLCanvasElement;
  baseHovered: HTMLCanvasElement;
  spectrum: HTMLCanvasElement[];
  /** Frosted glass for durable orbs, one per spectrum stop */
  frost: HTMLCanvasElement[];
  /** Tiny soft copies of the sprites above, stretched back up as the blur inside durable orbs */
  baseBlurred: HTMLCanvasElement;
  spectrumBlurred: HTMLCanvasElement[];
  flash: HTMLCanvasElement;
  glint: HTMLCanvasElement;
  /** Strips with one tile per spectrum stop */
  droplets: HTMLCanvasElement;
  shards: HTMLCanvasElement;
  spikeTip: HTMLCanvasElement;
  goldSpikeTip: HTMLCanvasElement;
  spikeFacets: HTMLCanvasElement;
  spikeCore: HTMLCanvasElement;
  spikeGlow: HTMLCanvasElement;
  /** Glow around a boss, one per spectrum stop */
  bossAura: HTMLCanvasElement[];
  bossPrism: HTMLCanvasElement;
  bossHeart: HTMLCanvasElement;
  shell: HTMLCanvasElement;
  shellPulse: HTMLCanvasElement;
  swiftTrail: HTMLCanvasElement;
}

interface BokehMote {
  nx: number;
  ny: number;
  r: number;
  speed: number;
  phase: number;
  alpha: number;
}

const SKY_MOTES: BokehMote[] = [
  { nx: 0.12, ny: 0.24, r: 22, speed: 0.012, phase: 0.4, alpha: 0.13 },
  { nx: 0.27, ny: 0.56, r: 14, speed: 0.018, phase: 1.7, alpha: 0.15 },
  { nx: 0.39, ny: 0.19, r: 30, speed: 0.009, phase: 2.8, alpha: 0.1 },
  { nx: 0.53, ny: 0.42, r: 18, speed: 0.015, phase: 4.1, alpha: 0.14 },
  { nx: 0.66, ny: 0.28, r: 26, speed: 0.011, phase: 0.9, alpha: 0.11 },
  { nx: 0.78, ny: 0.61, r: 16, speed: 0.017, phase: 3.3, alpha: 0.15 },
  { nx: 0.89, ny: 0.34, r: 24, speed: 0.013, phase: 5.2, alpha: 0.12 },
  { nx: 0.19, ny: 0.76, r: 12, speed: 0.02, phase: 2.1, alpha: 0.16 },
  { nx: 0.46, ny: 0.71, r: 20, speed: 0.014, phase: 4.9, alpha: 0.11 },
  { nx: 0.71, ny: 0.16, r: 15, speed: 0.016, phase: 1.1, alpha: 0.14 },
];

let cachedBank: BubbleSpriteBank | null = null;

function createBubbleSprite(hue: number | null, isHovered: boolean): HTMLCanvasElement {
  const off = document.createElement('canvas');
  off.width = SPRITE_SIZE;
  off.height = SPRITE_SIZE;
  const ctx = off.getContext('2d');
  if (!ctx) return off;

  const r = SPRITE_RADIUS;
  ctx.translate(SPRITE_HALF, SPRITE_HALF);

  const isPrism = hue !== null;
  const h = hue ?? 196;
  const hNext = (h + 44) % 360;
  const hComp = (h + 150) % 360;

  // 1. Subtle sunlit atmospheric halo
  const haloGrad = ctx.createRadialGradient(0, 0, r * 0.8, 0, 0, r * 1.18);
  if (isPrism) {
    haloGrad.addColorStop(0, `hsla(${h}, 95%, 78%, 0.38)`);
    haloGrad.addColorStop(1, `hsla(${h}, 95%, 78%, 0)`);
  } else {
    haloGrad.addColorStop(
      0,
      isHovered ? 'rgba(220, 254, 255, 0.46)' : 'rgba(204, 246, 255, 0.17)'
    );
    haloGrad.addColorStop(1, 'rgba(204, 246, 255, 0)');
  }
  ctx.beginPath();
  ctx.arc(0, 0, r * 1.18, 0, Math.PI * 2);
  ctx.fillStyle = haloGrad;
  ctx.fill();

  // 2. Transparent Fresnel glass body
  const bodyGrad = ctx.createRadialGradient(-r * 0.24, -r * 0.28, r * 0.06, 0, 0, r);
  if (isPrism) {
    bodyGrad.addColorStop(0, 'rgba(255, 255, 255, 0.3)');
    bodyGrad.addColorStop(0.36, `hsla(${h}, 92%, 84%, 0.18)`);
    bodyGrad.addColorStop(0.68, `hsla(${h}, 92%, 64%, 0.4)`);
    bodyGrad.addColorStop(0.86, `hsla(${hNext}, 95%, 70%, 0.68)`);
    bodyGrad.addColorStop(0.95, 'rgba(255, 255, 255, 0.94)');
    bodyGrad.addColorStop(1, `hsla(${h}, 86%, 50%, 0.66)`);
  } else {
    bodyGrad.addColorStop(0, 'rgba(255, 255, 255, 0.24)');
    bodyGrad.addColorStop(0.38, 'rgba(210, 246, 255, 0.08)');
    bodyGrad.addColorStop(0.68, 'rgba(72, 194, 248, 0.22)');
    bodyGrad.addColorStop(0.86, 'rgba(130, 224, 255, 0.5)');
    bodyGrad.addColorStop(0.95, 'rgba(255, 255, 255, 0.9)');
    bodyGrad.addColorStop(1, 'rgba(34, 152, 222, 0.52)');
  }

  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = bodyGrad;
  ctx.fill();

  // 3. Clipped interior optical layers
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.992, 0, Math.PI * 2);
  ctx.clip();

  const iridA = ctx.createRadialGradient(
    r * 0.52,
    -r * 0.46,
    r * 0.04,
    r * 0.32,
    -r * 0.28,
    r * 0.92
  );
  iridA.addColorStop(0, `hsla(${hNext}, 96%, 74%, ${isPrism ? 0.6 : 0.36})`);
  iridA.addColorStop(0.45, `hsla(${hComp}, 86%, 78%, ${isPrism ? 0.28 : 0.14})`);
  iridA.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = iridA;
  ctx.fillRect(-r, -r, r * 2, r * 2);

  const causticGrad = ctx.createRadialGradient(
    r * 0.26,
    r * 0.56,
    r * 0.04,
    r * 0.16,
    r * 0.44,
    r * 0.74
  );
  if (isPrism) {
    causticGrad.addColorStop(0, `hsla(${(h + 26) % 360}, 100%, 82%, 0.82)`);
    causticGrad.addColorStop(0.44, `hsla(${h}, 95%, 66%, 0.42)`);
    causticGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  } else {
    causticGrad.addColorStop(0, 'rgba(182, 255, 218, 0.62)');
    causticGrad.addColorStop(0.42, 'rgba(98, 230, 255, 0.28)');
    causticGrad.addColorStop(1, 'rgba(98, 230, 255, 0)');
  }
  ctx.fillStyle = causticGrad;
  ctx.fillRect(-r, -r, r * 2, r * 2);

  const domeGrad = ctx.createLinearGradient(0, -r, 0, -r * 0.04);
  domeGrad.addColorStop(0, 'rgba(255, 255, 255, 0.62)');
  domeGrad.addColorStop(0.55, 'rgba(255, 255, 255, 0.15)');
  domeGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.beginPath();
  ctx.ellipse(0, -r * 0.47, r * 0.78, r * 0.47, 0, 0, Math.PI * 2);
  ctx.fillStyle = domeGrad;
  ctx.fill();

  ctx.save();
  ctx.rotate(-0.76);
  const specGrad = ctx.createLinearGradient(0, -r * 0.9, 0, -r * 0.46);
  specGrad.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
  specGrad.addColorStop(0.62, 'rgba(255, 255, 255, 0.48)');
  specGrad.addColorStop(1, 'rgba(255, 255, 255, 0.04)');
  ctx.beginPath();
  ctx.ellipse(0, -r * 0.67, r * 0.38, r * 0.165, 0, 0, Math.PI * 2);
  ctx.fillStyle = specGrad;
  ctx.fill();

  ctx.beginPath();
  ctx.ellipse(r * 0.39, -r * 0.56, r * 0.105, r * 0.068, 0.45, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.84)';
  ctx.fill();
  ctx.restore();

  const cx = -r * 0.37;
  const cy = -r * 0.35;
  const starGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r * 0.2);
  starGrad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  starGrad.addColorStop(0.42, 'rgba(235, 252, 255, 0.54)');
  starGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.2, 0, Math.PI * 2);
  ctx.fillStyle = starGrad;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(0, 0, r * 0.86, Math.PI * 0.15, Math.PI * 0.75);
  ctx.strokeStyle = isPrism
    ? `hsla(${(h + 30) % 360}, 100%, 88%, 0.76)`
    : 'rgba(218, 255, 236, 0.58)';
  ctx.lineWidth = r * 0.065;
  ctx.lineCap = 'round';
  ctx.stroke();

  ctx.restore();

  // 4. Unified tight optical glass rim
  ctx.beginPath();
  ctx.arc(0, 0, r - 0.7, 0, Math.PI * 2);
  ctx.strokeStyle = isHovered ? 'rgba(255, 255, 255, 0.98)' : 'rgba(255, 255, 255, 0.85)';
  ctx.lineWidth = isHovered ? 3.2 : 2.1;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, r + 0.35, 0, Math.PI * 2);
  ctx.strokeStyle = isPrism
    ? `hsla(${h}, 78%, 40%, 0.52)`
    : isHovered
      ? 'rgba(6, 134, 212, 0.62)'
      : 'rgba(10, 114, 178, 0.36)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  return off;
}

/** Sprite pixels per unit of spike reach */
const SPIKE_SPRITE_REACH = 96;

interface TipColors {
  light: string;
  shade: [string, string, string];
  outline: string;
}

const GLASS_TIP: TipColors = {
  light: '#d8f6ff',
  shade: ['#1b98e0', '#5cc8f8', '#d4f7ff'],
  outline: 'rgba(10, 98, 168, 0.8)',
};
const GOLD_TIP: TipColors = {
  light: '#fff0a8',
  shade: ['#f08a12', '#ffc23d', '#fff3bd'],
  outline: 'rgba(150, 84, 8, 0.85)',
};

/** One faceted star point facing up, with its base at the bottom center of the sprite */
function createSpikeTipSprite(colors: TipColors): HTMLCanvasElement {
  const len = SPIKE_SPRITE_REACH;
  const halfBase = len * 0.23;
  const off = document.createElement('canvas');
  off.width = Math.ceil(halfBase * 2 + 12);
  off.height = len + 8;
  const ctx = off.getContext('2d');
  if (!ctx) return off;
  ctx.translate(off.width / 2, off.height);

  // Sunlit left facet and cool aqua right facet
  const light = ctx.createLinearGradient(0, 0, 0, -len);
  light.addColorStop(0, colors.light);
  light.addColorStop(1, '#ffffff');
  const shade = ctx.createLinearGradient(0, 0, 0, -len);
  shade.addColorStop(0, colors.shade[0]);
  shade.addColorStop(0.55, colors.shade[1]);
  shade.addColorStop(1, colors.shade[2]);
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(side * halfBase, 0);
    ctx.lineTo(0, -len);
    ctx.closePath();
    ctx.fillStyle = side < 0 ? light : shade;
    ctx.fill();
  }

  ctx.beginPath();
  ctx.moveTo(-halfBase, 0);
  ctx.lineTo(0, -len);
  ctx.lineTo(halfBase, 0);
  ctx.strokeStyle = colors.outline;
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';
  ctx.stroke();
  return off;
}

/** Short decorative points between the four long ones; these never get used up */
function createSpikeFacetsSprite(): HTMLCanvasElement {
  const arm = SPIKE_SPRITE_REACH * 0.46;
  const waist = arm * 0.32;
  const off = document.createElement('canvas');
  off.width = Math.ceil(arm * 2 + 8);
  off.height = off.width;
  const ctx = off.getContext('2d');
  if (!ctx) return off;
  ctx.translate(off.width / 2, off.height / 2);
  ctx.rotate(Math.PI / 4);
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(-waist, 0);
    ctx.lineTo(0, -arm);
    ctx.lineTo(waist, 0);
    ctx.fillStyle = '#b4ecff';
    ctx.fill();
    ctx.strokeStyle = 'rgba(10, 98, 168, 0.6)';
    ctx.lineWidth = 2.4;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.rotate(Math.PI / 2);
  }
  return off;
}

/** Glossy glass ball; drawn without rotation so its highlight always faces the sun */
function createSpikeCoreSprite(): HTMLCanvasElement {
  const r = SPIKE_SPRITE_REACH * 0.33;
  const size = Math.ceil(r * 2 + 8);
  const off = document.createElement('canvas');
  off.width = size;
  off.height = size;
  const ctx = off.getContext('2d');
  if (!ctx) return off;
  ctx.translate(size / 2, size / 2);

  const body = ctx.createRadialGradient(0, r * 0.5, r * 0.05, 0, 0, r);
  body.addColorStop(0, '#d2fbff');
  body.addColorStop(0.5, '#62cdfa');
  body.addColorStop(1, '#1a86d2');
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = body;
  ctx.fill();
  ctx.strokeStyle = 'rgba(8, 88, 156, 0.85)';
  ctx.lineWidth = 3;
  ctx.stroke();

  const gloss = ctx.createLinearGradient(0, -r * 0.88, 0, r * 0.02);
  gloss.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
  gloss.addColorStop(1, 'rgba(255, 255, 255, 0.2)');
  ctx.beginPath();
  ctx.ellipse(0, -r * 0.43, r * 0.7, r * 0.44, 0, 0, Math.PI * 2);
  ctx.fillStyle = gloss;
  ctx.fill();
  return off;
}

/** Bubble sprite pixels across its blurred copy: fewer means a softer blur */
const BLUR_SPRITE_INNER = 10;
const BLUR_SPRITE_SIZE = BLUR_SPRITE_INNER + 2;

function createBlurredSprite(sprite: HTMLCanvasElement): HTMLCanvasElement {
  const off = document.createElement('canvas');
  off.width = BLUR_SPRITE_SIZE;
  off.height = BLUR_SPRITE_SIZE;
  const ctx = off.getContext('2d');
  if (!ctx) return off;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(sprite, 1, 1, BLUR_SPRITE_INNER, BLUR_SPRITE_INNER);
  return off;
}

const FLASH_SPRITE_RADIUS = 64;

/** White flash of a fresh pop */
function createFlashSprite(): HTMLCanvasElement {
  const r = FLASH_SPRITE_RADIUS;
  const off = document.createElement('canvas');
  off.width = r * 2;
  off.height = r * 2;
  const ctx = off.getContext('2d');
  if (!ctx) return off;
  const flash = ctx.createRadialGradient(r, r, 0, r, r, r);
  flash.addColorStop(0, 'rgba(255, 255, 255, 0.9)');
  flash.addColorStop(0.6, 'rgba(255, 255, 255, 0.5)');
  flash.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = flash;
  ctx.fillRect(0, 0, r * 2, r * 2);
  return off;
}

const GLINT_SPRITE_HALF = 24;
/** Arm length of the twinkle in sprite pixels */
const GLINT_SPRITE_ARM = 20;

/** Four-armed twinkle on rare bubbles */
function createGlintSprite(): HTMLCanvasElement {
  const off = document.createElement('canvas');
  off.width = GLINT_SPRITE_HALF * 2;
  off.height = GLINT_SPRITE_HALF * 2;
  const ctx = off.getContext('2d');
  if (!ctx) return off;
  ctx.translate(GLINT_SPRITE_HALF, GLINT_SPRITE_HALF);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 4.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-GLINT_SPRITE_ARM, 0);
  ctx.lineTo(GLINT_SPRITE_ARM, 0);
  ctx.moveTo(0, -GLINT_SPRITE_ARM);
  ctx.lineTo(0, GLINT_SPRITE_ARM);
  ctx.stroke();
  return off;
}

const DROPLET_TILE = 40;
/** Droplet radius in tile pixels */
const DROPLET_TILE_RADIUS = 16;

function createDropletStrip(): HTMLCanvasElement {
  const off = document.createElement('canvas');
  off.width = DROPLET_TILE * SPECTRUM_STOPS;
  off.height = DROPLET_TILE;
  const ctx = off.getContext('2d');
  if (!ctx) return off;
  const r = DROPLET_TILE_RADIUS;
  for (let i = 0; i < SPECTRUM_STOPS; i++) {
    const hue = (i / SPECTRUM_STOPS) * 360;
    const x = (i + 0.5) * DROPLET_TILE;
    const y = DROPLET_TILE / 2;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = `hsl(${hue}, 95%, 76%)`;
    ctx.fill();
    ctx.strokeStyle = `hsla(${hue}, 78%, 42%, 0.45)`;
    ctx.lineWidth = r * 0.24;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x - r * 0.3, y - r * 0.3, r * 0.34, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
  }
  return off;
}

const SHARD_TILE = 56;
/** Droplet radius in shard tile pixels */
const SHARD_TILE_RADIUS = 12;

/** Curved slivers of bubble film, bowed toward +x (their direction of travel) */
function createShardStrip(): HTMLCanvasElement {
  const off = document.createElement('canvas');
  off.width = SHARD_TILE * SPECTRUM_STOPS;
  off.height = SHARD_TILE;
  const ctx = off.getContext('2d');
  if (!ctx) return off;
  const r = SHARD_TILE_RADIUS;
  const bow = r * 3;
  ctx.lineCap = 'round';
  for (let i = 0; i < SPECTRUM_STOPS; i++) {
    const hue = (i / SPECTRUM_STOPS) * 360;
    ctx.beginPath();
    ctx.arc((i + 0.5) * SHARD_TILE - bow, SHARD_TILE / 2, bow, -0.62, 0.62);
    ctx.strokeStyle = `hsl(${hue}, 90%, 52%)`;
    ctx.lineWidth = r * 1.15;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.lineWidth = r * 0.45;
    ctx.stroke();
  }
  return off;
}

const GLOW_SPRITE_RADIUS = 64;

/** Round glow; its colours run from `innerRatio` of the radius out to the edge */
function createGlowSprite(innerRatio: number, stops: [number, string][]): HTMLCanvasElement {
  const r = GLOW_SPRITE_RADIUS;
  const off = document.createElement('canvas');
  off.width = r * 2;
  off.height = r * 2;
  const ctx = off.getContext('2d');
  if (!ctx) return off;
  const glow = ctx.createRadialGradient(r, r, r * innerRatio, r, r, r);
  for (const [offset, color] of stops) glow.addColorStop(offset, color);
  ctx.beginPath();
  ctx.arc(r, r, r, 0, Math.PI * 2);
  ctx.fillStyle = glow;
  ctx.fill();
  return off;
}

/** Boss glow, in boss radii */
const BOSS_AURA_START = 0.7;
const BOSS_AURA_REACH = 1.85;

const BOSS_PRISM_HALF = 64;
/** Outer corner of the prism facets in sprite pixels */
const BOSS_PRISM_RADIUS = 60;

/** Octagonal prism sheen inside a boss */
function createBossPrismSprite(): HTMLCanvasElement {
  const off = document.createElement('canvas');
  off.width = BOSS_PRISM_HALF * 2;
  off.height = BOSS_PRISM_HALF * 2;
  const ctx = off.getContext('2d');
  if (!ctx) return off;
  ctx.translate(BOSS_PRISM_HALF, BOSS_PRISM_HALF);
  const sides = 8;
  const outer = BOSS_PRISM_RADIUS;
  const inner = outer * (0.5 / 0.84);
  for (let i = 0; i < sides; i++) {
    const a0 = (i * Math.PI * 2) / sides;
    const a1 = ((i + 1) * Math.PI * 2) / sides;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a0) * inner, Math.sin(a0) * inner);
    ctx.lineTo(Math.cos(a0) * outer, Math.sin(a0) * outer);
    ctx.lineTo(Math.cos(a1) * outer, Math.sin(a1) * outer);
    ctx.lineTo(Math.cos(a1) * inner, Math.sin(a1) * inner);
    ctx.closePath();
    ctx.fillStyle =
      i % 2 === 0 ? `hsla(${(48 + i * 14) % 360}, 92%, 90%, 0.14)` : 'rgba(255, 255, 255, 0.06)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
    // 0.85 pixels wide at the usual boss size
    ctx.lineWidth = 2.3;
    ctx.stroke();
  }
  return off;
}

const SHELL_SPRITE_HALF = 96;
/** Outer edge of the shell in sprite pixels */
const SHELL_SPRITE_RADIUS = 84;

/** Thick pearly glass shell around a bubble that can't be hurt yet */
function createShellSprite(): HTMLCanvasElement {
  const off = document.createElement('canvas');
  off.width = SHELL_SPRITE_HALF * 2;
  off.height = SHELL_SPRITE_HALF * 2;
  const ctx = off.getContext('2d');
  if (!ctx) return off;
  ctx.translate(SHELL_SPRITE_HALF, SHELL_SPRITE_HALF);
  const r = SHELL_SPRITE_RADIUS;

  const glass = ctx.createRadialGradient(0, 0, r * 0.5, 0, 0, r);
  glass.addColorStop(0, 'rgba(255, 255, 255, 0.08)');
  glass.addColorStop(0.6, 'rgba(255, 244, 204, 0.34)');
  glass.addColorStop(1, 'rgba(255, 255, 255, 0.78)');
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = glass;
  ctx.fill();

  ctx.strokeStyle = 'rgba(176, 112, 8, 0.75)';
  ctx.lineWidth = 9;
  ctx.stroke();
  ctx.strokeStyle = '#fff6d2';
  ctx.lineWidth = 5;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, r * 0.86, Math.PI * 1.12, Math.PI * 1.46);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
  ctx.lineWidth = 8;
  ctx.lineCap = 'round';
  ctx.stroke();
  return off;
}

const TRAIL_SPRITE_WIDTH = 64;
const TRAIL_SPRITE_HEIGHT = 160;

/** Streak of light left below a swift bubble: widest at the top, fading to a point */
function createTrailSprite(): HTMLCanvasElement {
  const off = document.createElement('canvas');
  off.width = TRAIL_SPRITE_WIDTH;
  off.height = TRAIL_SPRITE_HEIGHT;
  const ctx = off.getContext('2d');
  if (!ctx) return off;
  const mid = TRAIL_SPRITE_WIDTH / 2;
  for (const [halfW, alpha] of [[30, 0.5], [18, 0.65], [7, 0.9]]) {
    const fade = ctx.createLinearGradient(0, 0, 0, TRAIL_SPRITE_HEIGHT);
    fade.addColorStop(0, `rgba(255, 255, 255, ${alpha})`);
    fade.addColorStop(1, 'rgba(210, 248, 255, 0)');
    ctx.beginPath();
    ctx.moveTo(mid - halfW, 0);
    ctx.lineTo(mid + halfW, 0);
    ctx.quadraticCurveTo(mid + halfW * 0.5, TRAIL_SPRITE_HEIGHT * 0.5, mid, TRAIL_SPRITE_HEIGHT);
    ctx.quadraticCurveTo(mid - halfW * 0.5, TRAIL_SPRITE_HEIGHT * 0.5, mid - halfW, 0);
    ctx.fillStyle = fade;
    ctx.fill();
  }
  return off;
}

function getSpectrumStop(hue: number): number {
  return Math.round(((((hue % 360) + 360) % 360) / 360) * SPECTRUM_STOPS) % SPECTRUM_STOPS;
}

function getSpriteBank(): BubbleSpriteBank {
  if (cachedBank) return cachedBank;
  const spectrum: HTMLCanvasElement[] = [];
  for (let i = 0; i < SPECTRUM_STOPS; i++) {
    const hue = (i / SPECTRUM_STOPS) * 360;
    spectrum.push(createBubbleSprite(hue, false));
  }
  const baseNormal = createBubbleSprite(null, false);
  cachedBank = {
    baseNormal,
    baseHovered: createBubbleSprite(null, true),
    spectrum,
    frost: spectrum.map((film, i) => createFrostSprite(film, (i / SPECTRUM_STOPS) * 360)),
    baseBlurred: createBlurredSprite(baseNormal),
    spectrumBlurred: spectrum.map(createBlurredSprite),
    flash: createFlashSprite(),
    glint: createGlintSprite(),
    droplets: createDropletStrip(),
    shards: createShardStrip(),
    spikeTip: createSpikeTipSprite(GLASS_TIP),
    goldSpikeTip: createSpikeTipSprite(GOLD_TIP),
    spikeFacets: createSpikeFacetsSprite(),
    spikeCore: createSpikeCoreSprite(),
    spikeGlow: createGlowSprite(0.19, [
      [0, 'rgba(255, 255, 255, 0.85)'],
      [1, 'rgba(150, 240, 255, 0)'],
    ]),
    bossAura: spectrum.map((_, i) =>
      createGlowSprite(BOSS_AURA_START / BOSS_AURA_REACH, [
        [0, 'rgba(255, 240, 168, 0.56)'],
        [0.5, `hsla(${(i / SPECTRUM_STOPS) * 360}, 98%, 74%, 0.28)`],
        [1, 'rgba(255, 255, 255, 0)'],
      ])
    ),
    bossPrism: createBossPrismSprite(),
    bossHeart: createGlowSprite(0, [
      [0, 'rgba(255, 255, 255, 0.62)'],
      [0.5, 'hsla(48, 95%, 80%, 0.28)'],
      [1, 'rgba(255, 255, 255, 0)'],
    ]),
    shell: createShellSprite(),
    shellPulse: createGlowSprite(0.4, [
      [0, 'rgba(255, 250, 226, 0)'],
      [0.55, 'rgba(255, 236, 150, 0.85)'],
      [0.75, 'rgba(255, 252, 236, 0.95)'],
      [1, 'rgba(255, 224, 120, 0)'],
    ]),
    swiftTrail: createTrailSprite(),
  };
  return cachedBank;
}

/** Every picture that never changes, for packing into one WebGL texture */
export function getStaticSprites(): HTMLCanvasElement[] {
  return Object.values(getSpriteBank()).flat();
}

/** Pictures repainted now and then: kept in normal memory, where painting and copying them is quick */
function createLabelContext(): CanvasRenderingContext2D | null {
  return document.createElement('canvas').getContext('2d', { willReadFrequently: true });
}

const HUE_STEPS_PER_DEGREE = 2;
/** By saturation and lightness, then by hue step */
const hueColors = new Map<string, string[]>();

/**
 * Colour text for a hue, in half degrees. Building and reading new text for every shape and frame is
 * slow, so fade shapes with globalAlpha and take their colour from here.
 */
function getHueColor(hue: number, saturationAndLightness: string): string {
  let colors = hueColors.get(saturationAndLightness);
  if (!colors) {
    colors = [];
    hueColors.set(saturationAndLightness, colors);
  }
  const step = Math.round((((hue % 360) + 360) % 360) * HUE_STEPS_PER_DEGREE);
  return (colors[step] ??= `hsl(${step / HUE_STEPS_PER_DEGREE}, ${saturationAndLightness})`);
}

function drawAeroLightRays(
  ctx: DrawContext,
  width: number,
  height: number,
  time: number,
  reducedMotion: boolean
): void {
  const drift = reducedMotion ? 0 : Math.sin(time * 0.25) * 18;
  ctx.save();
  const rays = [
    { topX: width * 0.62 + drift, topW: width * 0.08, botX: width * 0.22 + drift, botW: width * 0.18, alpha: 0.055 },
    { topX: width * 0.78 - drift * 0.6, topW: width * 0.06, botX: width * 0.44 - drift * 0.6, botW: width * 0.14, alpha: 0.045 },
    { topX: width * 0.92 + drift * 0.4, topW: width * 0.05, botX: width * 0.68 + drift * 0.4, botW: width * 0.12, alpha: 0.038 },
  ];

  for (let i = 0; i < rays.length; i++) {
    const ray = rays[i];
    ctx.beginPath();
    ctx.moveTo(ray.topX, 0);
    ctx.lineTo(ray.topX + ray.topW, 0);
    ctx.lineTo(ray.botX + ray.botW, height * 0.78);
    ctx.lineTo(ray.botX, height * 0.78);
    ctx.closePath();
    ctx.fillStyle = `rgba(255, 255, 255, ${ray.alpha})`;
    ctx.fill();
  }
  ctx.restore();
}

function drawSkyBokeh(
  ctx: DrawContext,
  width: number,
  height: number,
  time: number,
  reducedMotion: boolean
): void {
  const t = reducedMotion ? 0 : time;
  ctx.fillStyle = '#ffffff';
  for (let i = 0; i < SKY_MOTES.length; i++) {
    const m = SKY_MOTES[i];
    const yNorm = ((m.ny - t * m.speed) % 1 + 1) % 1;
    const x = m.nx * width + Math.sin(t * 0.4 + m.phase) * 14;
    const y = yNorm * height * 0.82;
    const pulse = 0.75 + 0.25 * Math.sin(t * 0.9 + m.phase);
    ctx.globalAlpha = m.alpha * pulse;
    ctx.beginPath();
    ctx.arc(x, y, m.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/** Pixels per CSS pixel in a label; leaves room for the pop-in overshoot on sharp screens */
const LABEL_SCALE = 2.5;

interface Label {
  ctx: CanvasRenderingContext2D;
  key: string;
  /** Size in CSS pixels */
  width: number;
  height: number;
}

interface LabelPainting {
  width: number;
  height: number;
  /** Paints around (0, 0), the middle of the label */
  paint(): void;
}

/** Text is slow to draw, so each owner paints its label once and reuses it until `key` changes */
const ownedLabels = new WeakMap<object, Label>();
/** Labels whose text never changes, by text */
const fixedLabels = new Map<string, Label>();

/**
 * Pictures repainted per frame. A chain of pops can ask for dozens at once, which would make that one
 * frame late, so the rest wait for the next frames, a few thousandths of a second later.
 */
const LABEL_PAINTS_PER_FRAME = 3;
const ORB_PAINTS_PER_FRAME = 3;
let labelPaintsLeft = LABEL_PAINTS_PER_FRAME;
let orbPaintsLeft = ORB_PAINTS_PER_FRAME;

/** Null while a new label waits its turn; with `keepOld` the owner's previous one stays up instead */
function getLabel(
  owner: object | string,
  key: string,
  prepare: (ctx: CanvasRenderingContext2D) => LabelPainting,
  keepOld = false
): Label | null {
  let label = typeof owner === 'string' ? fixedLabels.get(owner) : ownedLabels.get(owner);
  if (label?.key === key) return label;
  if (labelPaintsLeft <= 0) return keepOld && label ? label : null;
  labelPaintsLeft -= 1;
  if (!label) {
    const ctx = createLabelContext();
    if (!ctx) return null;
    label = { ctx, key, width: 0, height: 0 };
    if (typeof owner === 'string') fixedLabels.set(owner, label);
    else ownedLabels.set(owner, label);
  }

  const { ctx } = label;
  const { width, height, paint } = prepare(ctx);
  label.key = key;
  label.width = width;
  label.height = height;
  // Resizing also clears the canvas and resets its state
  ctx.canvas.width = Math.ceil(width * LABEL_SCALE);
  ctx.canvas.height = Math.ceil(height * LABEL_SCALE);
  ctx.scale(LABEL_SCALE, LABEL_SCALE);
  ctx.translate(width / 2, height / 2);
  paint();
  markRepainted(ctx.canvas);
  return label;
}

interface TextStyle {
  fontSize: number;
  outlineWidth: number;
  outline: string;
  fill: string;
}

function getTextLabel(owner: object | string, text: string, style: TextStyle): Label | null {
  const { fontSize, outlineWidth, outline, fill } = style;
  return getLabel(owner, `${text}|${fontSize}|${fill}|${outline}`, (ctx) => {
    const font = `700 ${fontSize}px "Outfit", "Segoe UI", sans-serif`;
    ctx.font = font;
    return {
      width: Math.ceil(ctx.measureText(text).width + 8 + outlineWidth),
      height: Math.ceil(fontSize * 1.35 + outlineWidth),
      paint() {
        ctx.font = font;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.lineWidth = outlineWidth;
        ctx.strokeStyle = outline;
        ctx.strokeText(text, 0, 0);
        ctx.fillStyle = fill;
        ctx.fillText(text, 0, 0);
      },
    };
  });
}

function drawLabel(ctx: DrawContext, label: Label, x: number, y: number, scale = 1): void {
  const w = label.width * scale;
  const h = label.height * scale;
  ctx.drawImage(label.ctx.canvas, x - w / 2, y - h / 2, w, h);
}

function drawHpBadge(ctx: CanvasRenderingContext2D, text: string, y: number, r: number, warm: boolean): void {
  const fontSize = Math.max(10, Math.round(r * 0.27));
  ctx.font = `700 ${fontSize}px "Outfit", "Segoe UI", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const metrics = ctx.measureText(text);
  const padX = Math.max(5, fontSize * 0.45);
  const pillW = Math.max(fontSize * 1.6, metrics.width + padX * 2);
  const pillH = fontSize + 5;
  const rx = pillH * 0.5;

  ctx.beginPath();
  ctx.roundRect(-pillW * 0.5, y - pillH * 0.5, pillW, pillH, rx);
  ctx.fillStyle = warm ? 'rgba(92, 54, 4, 0.58)' : 'rgba(6, 72, 128, 0.54)';
  ctx.fill();
  ctx.strokeStyle = warm ? 'rgba(255, 240, 178, 0.92)' : 'rgba(255, 255, 255, 0.84)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = warm ? '#fff8d4' : '#ffffff';
  ctx.fillText(text, 0, y + 0.5);
}

function isDurable(bubble: Bubble): boolean {
  return bubble.kind !== 'boss' && (bubble.kind === 'crystal' || bubble.maxHp > 1);
}

/** Interpolated Fever sky tint at a given Y coordinate, matching drawFeverSky */
function getFeverSkyColorAt(world: BubbleWorld, y: number): string | null {
  const duration = getFeverSeconds(world.upgrades.fever);
  if (world.feverLeft <= 0 || duration <= 0) return null;
  const elapsed = duration - world.feverLeft;
  const strength = Math.min(1, elapsed / 0.4, world.feverLeft / 0.9);
  if (strength <= 0) return null;
  const t = Math.max(0, Math.min(1, y / Math.max(1, world.height)));
  let r: number;
  let g: number;
  let b: number;
  let a: number;
  if (t <= 0.55) {
    const f = t / 0.55;
    r = 255;
    g = Math.round(132 + (178 - 132) * f);
    b = Math.round(150 + (92 - 150) * f);
    a = (0.42 + (0.4 - 0.42) * f) * strength;
  } else {
    const f = (t - 0.55) / 0.45;
    r = 255;
    g = Math.round(178 + (224 - 178) * f);
    b = Math.round(92 + (130 - 92) * f);
    a = (0.4 + (0.34 - 0.4) * f) * strength;
  }
  return `rgba(${r}, ${g}, ${b}, ${a.toFixed(3)})`;
}

/** Interpolated Fresh Catch low-sky mint tint at a given Y coordinate */
function getFreshGlowColorAt(world: BubbleWorld, y: number): string | null {
  if (world.upgrades.fresh <= 0) return null;
  const glowH = Math.max(1, world.height * 0.28);
  const t = (world.height - y) / glowH;
  if (t >= 1) return null;
  const alpha = Math.min(0.14, 0.05 + world.upgrades.fresh * 0.004) * (1 - Math.max(0, t));
  if (alpha <= 0) return null;
  return `rgba(164, 255, 206, ${alpha.toFixed(3)})`;
}

/** Swaps the sharp bubbles behind a durable orb for their blurred copies */
function blurBehindOrb(
  ctx: DrawContext,
  bank: BubbleSpriteBank,
  world: BubbleWorld,
  index: number,
  r: number,
  time: number
): void {
  const bubbles = world.bubbles;
  const orb = bubbles[index];
  let started = false;
  // Only bubbles drawn before this one are behind it
  for (let i = 0; i < index; i++) {
    const other = bubbles[i];
    const dx = other.x - orb.x;
    const dy = other.y - orb.y;
    const otherR = other.radius * other.scaleIn;
    const reach = r + otherR * 1.18;
    if (otherR <= 2 || dx * dx + dy * dy >= reach * reach) continue;
    if (!started) {
      started = true;
      ctx.save();
      clearInsideOrb(ctx, world, orb.y, r);
      ctx.clip();
    }
    const sprite =
      other.rarity > 0
        ? bank.spectrumBlurred[getSpectrumStop(getBubbleLiveHue(other, time))]
        : bank.baseBlurred;
    const half =
      (SPRITE_HALF / SPRITE_RADIUS) * otherR * (BLUR_SPRITE_SIZE / BLUR_SPRITE_INNER);
    ctx.drawImage(sprite, dx - half, dy - half, half * 2, half * 2);
  }
  if (started) ctx.restore();
}

/** Wipes a circle back to the bare sky and its tints, and leaves that circle as the current path */
function clearInsideOrb(ctx: DrawContext, world: BubbleWorld, orbY: number, r: number): void {
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.98, 0, Math.PI * 2);
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = '#000000';
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';

  const feverColor = getFeverSkyColorAt(world, orbY);
  if (feverColor) {
    ctx.fillStyle = feverColor;
    ctx.fill();
  }
  const freshColor = getFreshGlowColorAt(world, orbY);
  if (freshColor) {
    ctx.fillStyle = freshColor;
    ctx.fill();
  }
}

const FROST_SPRITE_SCALE = 1.5;

/** Smooth, milky frosted glass: soap-film colour under a pale veil, a soft sheen and a white rim */
function createFrostSprite(film: HTMLCanvasElement, hue: number): HTMLCanvasElement {
  const off = document.createElement('canvas');
  off.width = SPRITE_SIZE * FROST_SPRITE_SCALE;
  off.height = off.width;
  const ctx = off.getContext('2d');
  if (!ctx) return off;
  const r = SPRITE_RADIUS;
  ctx.scale(FROST_SPRITE_SCALE, FROST_SPRITE_SCALE);
  ctx.translate(SPRITE_HALF, SPRITE_HALF);

  ctx.globalAlpha = 0.55;
  ctx.drawImage(film, -SPRITE_HALF, -SPRITE_HALF, SPRITE_SIZE, SPRITE_SIZE);
  ctx.globalAlpha = 1;

  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.97, 0, Math.PI * 2);
  ctx.clip();

  const veil = ctx.createRadialGradient(-r * 0.34, -r * 0.4, r * 0.05, 0, 0, r);
  veil.addColorStop(0, `hsla(${hue}, 50%, 98%, 0.6)`);
  veil.addColorStop(0.5, `hsla(${hue}, 60%, 92%, 0.48)`);
  veil.addColorStop(0.85, `hsla(${hue}, 66%, 80%, 0.56)`);
  veil.addColorStop(1, `hsla(${hue}, 60%, 88%, 0.86)`);
  ctx.fillStyle = veil;
  ctx.fillRect(-r, -r, r * 2, r * 2);

  // Frosted glass scatters light into a wide sheen instead of a sharp glint
  const sheen = ctx.createRadialGradient(-r * 0.36, -r * 0.44, 0, -r * 0.36, -r * 0.44, r * 0.62);
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0.62)');
  sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(-r, -r, r * 2, r * 2);
  ctx.restore();

  ctx.beginPath();
  ctx.arc(0, 0, r * 0.93, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
  ctx.lineWidth = r * 0.068;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, r * 0.85, 0, Math.PI * 2);
  ctx.strokeStyle = `hsla(${hue}, 82%, 72%, 0.46)`;
  ctx.lineWidth = 2;
  ctx.stroke();
  return off;
}

/** Pixels per CSS pixel in the cached images below; matches the sharpest canvas the game uses */
const ORB_MARKS_SCALE = 2;
/** Tint of the marks follows the orb's slow colour drift in steps this wide */
const ORB_MARKS_HUE_STEP = 30;

interface OrbMarks {
  ctx: CanvasRenderingContext2D;
  hp: number;
  hue: number;
}

/** Cracks and health marks take many strokes, so each orb paints them once per hit and then reuses them */
const orbMarks = new WeakMap<Bubble, OrbMarks>();

function getOrbMarks(bubble: Bubble, liveHue: number): HTMLCanvasElement | null {
  const hue = Math.round(liveHue / ORB_MARKS_HUE_STEP) * ORB_MARKS_HUE_STEP;
  let marks = orbMarks.get(bubble);
  // An orb's size and full health never change
  if (marks && marks.hp === bubble.hp && marks.hue === hue) return marks.ctx.canvas;
  if (orbPaintsLeft <= 0) return marks ? marks.ctx.canvas : null;
  orbPaintsLeft -= 1;
  if (!marks) {
    const ctx = createLabelContext();
    if (!ctx) return null;
    marks = { ctx, hp: bubble.hp, hue };
    orbMarks.set(bubble, marks);
  }
  marks.hp = bubble.hp;
  marks.hue = hue;
  const { ctx } = marks;
  const { canvas } = ctx;
  // Setting the size also clears the canvas and resets its state
  canvas.width = Math.ceil(bubble.radius * 2 * ORB_MARKS_SCALE);
  canvas.height = canvas.width;
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.scale(ORB_MARKS_SCALE, ORB_MARKS_SCALE);
  paintOrbMarks(ctx, bubble, bubble.radius, hue);
  markRepainted(canvas);
  return canvas;
}

/** Durable orb in frosted glass: a shared glass sprite with the orb's own damage and health on top */
function drawFrostedOrb(
  ctx: DrawContext,
  bank: BubbleSpriteBank,
  bubble: Bubble,
  r: number,
  liveHue: number
): void {
  const damageRatio = (bubble.maxHp - bubble.hp) / Math.max(1, bubble.maxHp);
  const half = (SPRITE_HALF / SPRITE_RADIUS) * r;
  ctx.globalAlpha = 1 - damageRatio * 0.3;
  ctx.drawImage(bank.frost[getSpectrumStop(liveHue)], -half, -half, half * 2, half * 2);
  ctx.globalAlpha = 1;
  const marks = getOrbMarks(bubble, liveHue);
  if (marks) ctx.drawImage(marks, -r, -r, r * 2, r * 2);
}

function paintOrbMarks(ctx: CanvasRenderingContext2D, bubble: Bubble, r: number, liveHue: number): void {
  const damageTaken = bubble.maxHp - bubble.hp;
  const damageRatio = damageTaken / Math.max(1, bubble.maxHp);

  // Cracks and a clearing center when damaged
  if (damageTaken > 0) {
    const thawR = r * (0.18 + damageRatio * 0.36);
    const thawGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, thawR);
    thawGrad.addColorStop(0, `hsla(${liveHue}, 95%, 86%, ${(0.36 * damageRatio).toFixed(3)})`);
    thawGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.beginPath();
    ctx.arc(0, 0, thawR, 0, Math.PI * 2);
    ctx.fillStyle = thawGrad;
    ctx.fill();

    const branchCount = Math.min(8, 2 + Math.ceil(damageRatio * 6));
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 0; i < branchCount; i++) {
      const a = bubble.crackSeed + i * 1.46 + (i % 2 === 0 ? 0.24 : -0.18);
      const midR = r * (0.46 + (i % 3) * 0.08);
      const endR = r * Math.min(0.95, 0.62 + damageRatio * 0.34);
      const kink = (i % 2 === 0 ? 1 : -1) * 0.17;

      const x0 = Math.cos(a) * r * 0.14;
      const y0 = Math.sin(a) * r * 0.14;
      const x1 = Math.cos(a + kink) * midR;
      const y1 = Math.sin(a + kink) * midR;
      const x2 = Math.cos(a - kink * 0.42) * endR;
      const y2 = Math.sin(a - kink * 0.42) * endR;

      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.strokeStyle = 'rgba(28, 104, 164, 0.62)';
      ctx.lineWidth = 2.6;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.96)';
      ctx.lineWidth = 1.15;
      ctx.stroke();
    }
  }

  // HP display: glass bead pips for <= 6 HP, smooth luminous arc + compact badge for > 6 HP
  if (bubble.maxHp <= 6) {
    const spread = Math.min(1.15, (bubble.maxHp - 1) * 0.24);
    const pipR = Math.max(2.3, r * 0.068);
    const arcR = r * 0.7;
    for (let i = 0; i < bubble.maxHp; i++) {
      const frac = bubble.maxHp === 1 ? 0 : i / (bubble.maxHp - 1) - 0.5;
      const angle = Math.PI * 0.5 + frac * spread;
      const px = Math.cos(angle) * arcR;
      const py = Math.sin(angle) * arcR;
      const filled = i < bubble.hp;

      ctx.beginPath();
      ctx.arc(px, py, pipR, 0, Math.PI * 2);
      if (filled) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.98)';
        ctx.fill();
        ctx.strokeStyle = `hsla(${liveHue}, 76%, 46%, 0.62)`;
        ctx.lineWidth = 1;
        ctx.stroke();
      } else {
        ctx.fillStyle = 'rgba(10, 80, 134, 0.24)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.58)';
        ctx.lineWidth = 0.85;
        ctx.stroke();
      }
    }
  } else {
    const ratio = Math.max(0, Math.min(1, bubble.hp / bubble.maxHp));
    const arcR = r * 0.74;
    const span = Math.PI * 0.68;
    const startA = Math.PI * 0.5 - span * 0.5;
    ctx.beginPath();
    ctx.arc(0, 0, arcR, startA, startA + span);
    ctx.strokeStyle = 'rgba(8, 72, 128, 0.32)';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, arcR, startA, startA + span * ratio);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.96)';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.stroke();

    drawHpBadge(ctx, String(bubble.hp), r * 0.54, r, false);
  }
}

/**
 * Compact, radiant Sovereign Boss bubble: preserved octagonal prism sheen,
 * golden-prismatic orbital rings, 4 orbiting crown glints, outer HP gauge, and badge.
 */
function drawBossOverlay(
  ctx: DrawContext,
  bank: BubbleSpriteBank,
  bubble: Bubble,
  r: number,
  liveHue: number,
  time: number,
  reducedMotion: boolean
): void {
  const spinA = reducedMotion ? 0.3 : time * 1.45;
  const spinB = reducedMotion ? -0.4 : -time * 1.1;

  // Radiant golden-prism ambient aura
  const auraR = r * BOSS_AURA_REACH;
  ctx.drawImage(bank.bossAura[getSpectrumStop(liveHue)], -auraR, -auraR, auraR * 2, auraR * 2);

  // Counter-rotating tilted orbital rings
  ctx.save();
  ctx.rotate(spinA * 0.45 + 0.35);
  ctx.beginPath();
  ctx.ellipse(0, 0, r * 1.38, r * 0.54, 0, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255, 248, 200, 0.88)';
  ctx.lineWidth = 1.9;
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.rotate(spinB * 0.45 - 0.55);
  ctx.beginPath();
  ctx.ellipse(0, 0, r * 1.32, r * 0.5, 0, 0, Math.PI * 2);
  ctx.strokeStyle = `hsla(${(liveHue + 45) % 360}, 98%, 82%, 0.82)`;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.restore();

  // 4 orbiting miniature starlight crown points
  for (let i = 0; i < 4; i++) {
    const a = spinA + (i * Math.PI) / 2;
    const ox = Math.cos(a) * r * 1.24;
    const oy = Math.sin(a) * r * 1.24;
    const glintR = r * 0.14;
    ctx.beginPath();
    ctx.arc(ox, oy, glintR * 0.65, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 252, 224, 0.96)';
    ctx.fill();
  }

  // Preserved inner octagonal prism sheen for Sovereign Bosses
  const innerR = r * 0.94;
  const prismHalf = innerR * 0.84 * (BOSS_PRISM_HALF / BOSS_PRISM_RADIUS);
  ctx.save();
  ctx.rotate(bubble.crackSeed + (reducedMotion ? 0 : Math.sin(time * 0.5 + bubble.id) * 0.08));
  ctx.drawImage(bank.bossPrism, -prismHalf, -prismHalf, prismHalf * 2, prismHalf * 2);
  ctx.restore();

  const heartPulse = reducedMotion ? 1 : 0.92 + 0.12 * Math.sin(time * 2.6 + bubble.id);
  const heartR = innerR * 0.4 * heartPulse;
  ctx.drawImage(bank.bossHeart, -heartR, -heartR, heartR * 2, heartR * 2);

  // Outer golden-prism HP gauge wrapping around the boss orb
  const ratio = Math.max(0, Math.min(1, bubble.hp / Math.max(1, bubble.maxHp)));
  const gaugeR = r * 1.14;
  ctx.beginPath();
  ctx.arc(0, 0, gaugeR, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(72, 42, 4, 0.36)';
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, gaugeR, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * ratio);
  ctx.strokeStyle = 'rgba(255, 240, 148, 0.98)';
  ctx.lineWidth = 3.2;
  ctx.lineCap = 'round';
  ctx.stroke();

  const badgeSize = Math.round(bubble.radius * 1.05);
  const badge = getLabel(bubble, `badge|${bubble.hp}|${badgeSize}`, (labelCtx) => {
    const fontSize = Math.max(10, Math.round(badgeSize * 0.27));
    return {
      width: String(bubble.hp).length * fontSize + 20,
      height: fontSize + 12,
      paint: () => drawHpBadge(labelCtx, String(bubble.hp), 0, badgeSize, true),
    };
  }, true);
  if (badge) drawLabel(ctx, badge, 0, r * 1.22);
}

const BOSS_NAMES = ['Aurelia', 'Solara', 'Halcyon', 'Prisma', 'Zephyra', 'Lumina'];

const TITAN_NAMES = ['Dreadmaw', 'Malgrath', 'Vexoth', 'Nocthar', 'Ruinor', 'Skarn'];

/** Small name tag floating above the boss, drawn after all bubbles so nothing covers it */
function drawBossName(ctx: DrawContext, bubble: Bubble, worldWidth: number): void {
  const names = bubble.titan ? TITAN_NAMES : BOSS_NAMES;
  const name = names[bubble.id % names.length];
  const label = getTextLabel(name, name, {
    fontSize: bubble.titan ? 12 : 15,
    outlineWidth: bubble.titan ? 5 : 4,
    outline: bubble.titan ? 'rgba(196, 12, 24, 0.95)' : 'rgba(92, 54, 4, 0.82)',
    fill: bubble.titan ? '#ffffff' : '#fff3b8',
  });
  if (!label) return;
  const halfW = label.width / 2;
  const x = Math.max(halfW, Math.min(worldWidth - halfW, bubble.x));
  drawLabel(ctx, label, x, bubble.y - bubble.radius * 1.42 - 12);
}

/** First instants of a pop: the bubble swells and thins out behind a quick white flash */
function drawPopBurst(ctx: DrawContext, bank: BubbleSpriteBank, ring: PopRing): void {
  const t = ring.life / 0.11;
  if (ring.burstRadius <= 0 || t >= 1) return;
  const fade = 1 - t;
  const r = ring.burstRadius * (1.04 + t * 0.22);
  const half = (SPRITE_HALF / SPRITE_RADIUS) * r;
  const sprite = ring.burstClear ? bank.baseNormal : bank.spectrum[getSpectrumStop(ring.hue)];

  ctx.globalAlpha = fade;
  ctx.drawImage(sprite, ring.x - half, ring.y - half, half * 2, half * 2);
  ctx.drawImage(bank.flash, ring.x - r, ring.y - r, r * 2, r * 2);
  ctx.globalAlpha = 1;
}

/** The closed shell and the pulse travelling out from it */
function drawShell(
  ctx: DrawContext,
  bank: BubbleSpriteBank,
  phase: number,
  r: number,
  reducedMotion: boolean
): void {
  const beat = reducedMotion ? 0.35 : (phase / (Math.PI * 2)) % 1;
  const pulseR = r * (1.25 + beat * 1.05);
  ctx.globalAlpha = 1 - beat * beat;
  ctx.drawImage(bank.shellPulse, -pulseR, -pulseR, pulseR * 2, pulseR * 2);
  ctx.globalAlpha = 1;

  const swell = 1 + (1 - beat) * (1 - beat) * 0.12;
  const half = (SHELL_SPRITE_HALF / SHELL_SPRITE_RADIUS) * r * 1.16 * swell;
  ctx.drawImage(bank.shell, -half, -half, half * 2, half * 2);
}

function drawGlassyBubble(
  ctx: DrawContext,
  bank: BubbleSpriteBank,
  world: BubbleWorld,
  index: number,
  time: number,
  isHovered: boolean,
  reducedMotion: boolean
): void {
  const bubble = world.bubbles[index];
  const wobble = reducedMotion
    ? 0
    : Math.sin(time * bubble.wobbleSpeed + bubble.wobblePhase) * 0.024;
  const hitSquash = bubble.hitSquash * 0.14;
  const hoverScale = isHovered ? 1.055 : 1;
  const r = bubble.radius * bubble.scaleIn * hoverScale;
  if (r <= 2) return;

  const drawHalf = (SPRITE_HALF / SPRITE_RADIUS) * r;
  const drawSize = drawHalf * 2;
  const liveHue = getBubbleLiveHue(bubble, time);

  ctx.save();
  ctx.translate(bubble.x, bubble.y);
  if (bubble.swift) {
    const w = r * 1.7;
    ctx.drawImage(bank.swiftTrail, -w / 2, r * 0.35, w, r * (1.6 + getSwiftSpeed(bubble.y, world.height) * 0.7));
    // Stretched along its path
    ctx.scale(0.93, 1.1);
  }
  ctx.scale(1 + wobble + hitSquash, 1 - wobble - hitSquash * 0.72);

  let sprite = isHovered ? bank.baseHovered : bank.baseNormal;
  if (bubble.rarity > 0) {
    sprite = bank.spectrum[getSpectrumStop(liveHue)];
  }

  // Durable orbs are their own glass: they blur what is behind and draw a frosted sprite
  const isGlass = isDurable(bubble);
  if (isGlass) blurBehindOrb(ctx, bank, world, index, r, time);
  if (!isGlass) ctx.drawImage(sprite, -drawHalf, -drawHalf, drawSize, drawSize);
  if (bubble.rarity > 0 && !isGlass) {
    if (isHovered) {
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.94)';
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }

    if (bubble.rarity >= 0.35) {
      const pulse = reducedMotion ? 0.8 : 0.68 + 0.32 * Math.sin(time * 4.4 + bubble.id);
      const starR = r * (0.16 + bubble.rarity * 0.1) * pulse;
      const sx = -r * 0.36;
      const sy = -r * 0.34;
      const glintHalf = starR * (GLINT_SPRITE_HALF / GLINT_SPRITE_ARM);
      ctx.globalAlpha = 0.88 * pulse;
      ctx.drawImage(bank.glint, sx - glintHalf, sy - glintHalf, glintHalf * 2, glintHalf * 2);
      ctx.globalAlpha = 1;
    }
  }

  if (bubble.kind === 'boss') {
    drawBossOverlay(ctx, bank, bubble, r, liveHue, time, reducedMotion);
  } else if (isGlass) {
    drawFrostedOrb(ctx, bank, bubble, r, liveHue);
  }

  if (bubble.shell && isShellClosed(bubble)) drawShell(ctx, bank, bubble.shell.phase, r, reducedMotion);

  if (bubble.hitFlash > 0.03) {
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.96, 0, Math.PI * 2);
    ctx.globalAlpha = bubble.hitFlash * 0.44;
    ctx.fillStyle = '#ffffff';
    ctx.fill();
  }

  ctx.restore();
}

function drawSkySpikes(
  ctx: DrawContext,
  bank: BubbleSpriteBank,
  spikes: SkySpike[],
  reducedMotion: boolean
): void {
  for (const spike of spikes) {
    const { reach, tips, goldTips, flash } = spike;
    ctx.save();
    ctx.translate(spike.x, spike.y);

    if (flash > 0.04) {
      const glowR = reach * (1.3 + (1 - flash) * 0.7);
      ctx.globalAlpha = flash;
      ctx.drawImage(bank.spikeGlow, -glowR, -glowR, glowR * 2, glowR * 2);
      ctx.globalAlpha = 1;
    }

    const punch = reducedMotion ? 1 : 1 + flash * 0.14;
    const scale = (reach / SPIKE_SPRITE_REACH) * punch;

    ctx.save();
    ctx.scale(scale, scale);
    ctx.rotate(spike.angle + Math.PI / 2);
    for (let k = 0; k < tips.length; k++) {
      // Used-up tips shrink to a faint stub, then grow back until sharp
      const grown = tips[k];
      const length = grown >= 1 ? 1 : 0.5 + grown * 0.36;
      ctx.globalAlpha = grown >= 1 ? 1 : 0.45 + grown * 0.3;
      const sprite = goldTips[k] > 0 ? bank.goldSpikeTip : bank.spikeTip;
      const h = sprite.height * length;
      ctx.drawImage(sprite, -sprite.width / 2, -h, sprite.width, h);
      ctx.rotate((Math.PI * 2) / tips.length);
    }
    ctx.globalAlpha = 1;
    const facets = bank.spikeFacets;
    ctx.drawImage(facets, -facets.width / 2, -facets.height / 2, facets.width, facets.height);
    ctx.restore();

    const coreSize = bank.spikeCore.width * scale;
    ctx.drawImage(bank.spikeCore, -coreSize / 2, -coreSize / 2, coreSize, coreSize);
    ctx.restore();
  }
}

function drawChainArcs(ctx: DrawContext, arcs: ChainArc[]): void {
  for (let i = 0; i < arcs.length; i++) {
    const arc = arcs[i];
    if (!arc.active) continue;
    const t = arc.life / arc.maxLife;
    const alpha = 1 - t;

    const mx = (arc.x1 + arc.x2) * 0.5;
    const my = (arc.y1 + arc.y2) * 0.5;
    const dx = arc.x2 - arc.x1;
    const dy = arc.y2 - arc.y1;
    const dist = Math.hypot(dx, dy) || 1;
    const bow = Math.min(36, dist * 0.22) * (i % 2 === 0 ? 1 : -1);
    const cx = mx - (dy / dist) * bow;
    const cy = my + (dx / dist) * bow;

    ctx.save();
    ctx.lineCap = 'round';

    // Outer luminous prism-light aura
    ctx.beginPath();
    ctx.moveTo(arc.x1, arc.y1);
    ctx.quadraticCurveTo(cx, cy, arc.x2, arc.y2);
    ctx.globalAlpha = alpha * 0.65;
    ctx.strokeStyle = getHueColor(arc.hue, '98%, 74%');
    ctx.lineWidth = 9 * (1 - t * 0.45);
    ctx.stroke();

    // Inner razor-crisp sunlit filament
    ctx.beginPath();
    ctx.moveTo(arc.x1, arc.y1);
    ctx.quadraticCurveTo(cx, cy, arc.x2, arc.y2);
    ctx.globalAlpha = alpha * 0.98;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3 * (1 - t * 0.38);
    ctx.stroke();

    // Starburst contact flare at target bubble
    const flareR = (11 + (1 - t) * 8) * alpha;
    ctx.beginPath();
    ctx.arc(arc.x2, arc.y2, flareR * 0.55, 0, Math.PI * 2);
    ctx.globalAlpha = alpha * 0.94;
    ctx.fillStyle = '#ffffff';
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(arc.x2 - flareR, arc.y2);
    ctx.lineTo(arc.x2 + flareR, arc.y2);
    ctx.moveTo(arc.x2, arc.y2 - flareR);
    ctx.lineTo(arc.x2, arc.y2 + flareR);
    ctx.globalAlpha = alpha * 0.88;
    ctx.lineWidth = 1.7;
    ctx.stroke();

    ctx.restore();
  }
}

/** Crisp sunlit water-light tracer beams firing from Rapid aura cursor to locked bubbles */
function drawRapidBeams(ctx: DrawContext, beams: RapidBeam[]): void {
  for (let i = 0; i < beams.length; i++) {
    const beam = beams[i];
    if (!beam.active) continue;
    const t = beam.life / beam.maxLife;
    const alpha = 1 - t;

    ctx.save();
    ctx.lineCap = 'round';

    ctx.beginPath();
    ctx.moveTo(beam.x1, beam.y1);
    ctx.lineTo(beam.x2, beam.y2);
    ctx.globalAlpha = alpha * 0.62;
    ctx.strokeStyle = getHueColor(beam.hue, '96%, 76%');
    ctx.lineWidth = 6.5 * (1 - t * 0.5);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(beam.x1, beam.y1);
    ctx.lineTo(beam.x2, beam.y2);
    ctx.globalAlpha = alpha * 0.96;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.2 * (1 - t * 0.4);
    ctx.stroke();

    // Bright zap node at hit bubble
    ctx.beginPath();
    ctx.arc(beam.x2, beam.y2, 6 * alpha, 0, Math.PI * 2);
    ctx.globalAlpha = alpha * 0.95;
    ctx.fillStyle = '#ffffff';
    ctx.fill();

    ctx.restore();
  }
}

/** Reworked Rapid sweeping aura field around cursor/finger with live reach radius & recharge arc */
function drawRapidReticle(
  ctx: DrawContext,
  rapid: RapidPointerState,
  rapidLevel: number,
  pointerPos: { x: number; y: number } | null
): void {
  const pos = rapid.held ? { x: rapid.x, y: rapid.y } : pointerPos;
  if (!pos) return;

  const rate = getRapidFireRate(rapidLevel);
  const reach = getRapidReach(rapidLevel);
  const interval = 1 / Math.max(0.5, rate);
  const charge = Math.max(0, Math.min(1, 1 - rapid.cooldown / interval));
  const fieldR = reach + rapid.fireFlash * 6;

  ctx.save();
  ctx.translate(pos.x, pos.y);

  // Outer sweeping auto-lock aura ring (shows exact reach!)
  ctx.beginPath();
  ctx.arc(0, 0, fieldR, 0, Math.PI * 2);
  ctx.fillStyle = rapid.held
    ? `rgba(175, 245, 255, ${(0.1 + rapid.fireFlash * 0.14).toFixed(3)})`
    : 'rgba(215, 250, 255, 0.05)';
  ctx.fill();

  ctx.setLineDash(rapid.held ? [] : [5, 5]);
  ctx.strokeStyle = rapid.held
    ? `rgba(255, 255, 255, ${(0.62 + rapid.fireFlash * 0.34).toFixed(3)})`
    : 'rgba(255, 255, 255, 0.44)';
  ctx.lineWidth = rapid.held ? 1.8 : 1.25;
  ctx.stroke();
  ctx.setLineDash([]);

  // Inner core hub + live fire-rate charge ring
  const coreR = rapid.held ? 14 : 10;
  ctx.beginPath();
  ctx.arc(0, 0, coreR, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.58)';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  if (rapid.held) {
    ctx.beginPath();
    ctx.arc(0, 0, coreR + 3, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * charge);
    ctx.strokeStyle =
      rapid.fireFlash > 0.2 ? 'rgba(255, 255, 255, 0.98)' : 'rgba(104, 240, 255, 0.95)';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.arc(0, 0, rapid.held ? 3.2 : 2.2, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
  ctx.fill();

  ctx.restore();
}

function drawDroplets(
  ctx: DrawContext,
  bank: BubbleSpriteBank,
  droplets: DropletParticle[]
): void {
  ctx.save();
  const base = ctx.getTransform();
  for (let i = 0; i < droplets.length; i++) {
    const p = droplets[i];
    if (!p.active) continue;
    const t = p.life / p.maxLife;
    const tile = getSpectrumStop(p.hue);
    ctx.globalAlpha = (1 - t) * 0.94;

    if (p.shard) {
      // Turned to face its direction of travel
      const speed = Math.hypot(p.vx, p.vy) || 1;
      const scale = (p.radius / SHARD_TILE_RADIUS) * (1 - t * 0.48);
      const cos = (p.vx / speed) * scale * base.a;
      const sin = (p.vy / speed) * scale * base.a;
      ctx.setTransform(cos, sin, -sin, cos, base.a * p.x + base.e, base.d * p.y + base.f);
      ctx.drawImage(
        bank.shards,
        tile * SHARD_TILE,
        0,
        SHARD_TILE,
        SHARD_TILE,
        -SHARD_TILE / 2,
        -SHARD_TILE / 2,
        SHARD_TILE,
        SHARD_TILE
      );
      ctx.setTransform(base.a, base.b, base.c, base.d, base.e, base.f);
      continue;
    }

    const r = Math.max(0.8, p.radius * (1 - t * 0.45));
    const size = (DROPLET_TILE / DROPLET_TILE_RADIUS) * r;
    ctx.drawImage(
      bank.droplets,
      tile * DROPLET_TILE,
      0,
      DROPLET_TILE,
      DROPLET_TILE,
      p.x - size / 2,
      p.y - size / 2,
      size,
      size
    );
  }
  ctx.restore();
}

/** Ordinary, big and biggest payouts, by `FloatingCue.level`, then boss payouts */
const CUE_STYLES: TextStyle[] = [
  { fontSize: 20, outlineWidth: 3, outline: 'rgb(6, 92, 74)', fill: 'rgb(214, 255, 226)' },
  { fontSize: 24, outlineWidth: 3.6, outline: 'rgb(150, 58, 0)', fill: 'rgb(255, 214, 128)' },
  { fontSize: 29, outlineWidth: 4.35, outline: 'rgb(140, 10, 84)', fill: 'rgb(255, 222, 240)' },
  { fontSize: 34, outlineWidth: 5.1, outline: 'rgb(122, 70, 4)', fill: 'rgb(255, 236, 140)' },
];
const BOSS_CUE_LAYER = CUE_STYLES.length - 1;

function drawCues(
  ctx: DrawContext,
  cues: FloatingCue[],
  worldWidth: number,
  reducedMotion: boolean
): void {
  let activeCues = 0;
  for (let i = 0; i < cues.length; i++) {
    if (cues[i].active) activeCues += 1;
  }
  const crowded = activeCues > 12;

  ctx.save();
  // Bigger payouts go over smaller ones, so they stay readable in a storm of pops
  for (let layer = 0; layer <= BOSS_CUE_LAYER; layer++) {
    const style = CUE_STYLES[layer];
    for (let i = 0; i < cues.length; i++) {
      const c = cues[i];
      if (!c.active || (c.isBoss ? BOSS_CUE_LAYER : c.level) !== layer) continue;
      const t = c.life / c.maxLife;
      const alpha = t < 0.5 ? 1 : 1 - (t - 0.5) / 0.5;
      const label = getTextLabel(c, c.text, style);
      if (!label) continue;

      const settle = reducedMotion ? 1 : Math.min(1, c.life / 0.13);
      const popIn = 1 + (c.isBoss ? 0.55 : 0.35) * (1 - settle) * (1 - settle);
      // In a storm of pops, keep ordinary rewards small so the big ones stand out
      const quiet = crowded && layer === 0;
      const shrink = quiet ? 15 / style.fontSize : 1;
      const halfW = label.width * shrink * 0.5;
      const x = Math.max(halfW, Math.min(worldWidth - halfW, c.x));
      ctx.globalAlpha = alpha * (quiet ? 0.8 : 1);
      drawLabel(ctx, label, x, c.y, shrink * popIn);
    }
  }
  ctx.restore();
}

/** Warm sunset light over the sky while Bubble Fever runs, easing in and out */
function drawFeverSky(ctx: DrawContext, world: BubbleWorld): void {
  const duration = getFeverSeconds(world.upgrades.fever);
  if (world.feverLeft <= 0 || duration <= 0) return;
  const elapsed = duration - world.feverLeft;
  const strength = Math.min(1, elapsed / 0.4, world.feverLeft / 0.9);
  if (strength <= 0) return;

  const sky = ctx.createLinearGradient(0, 0, 0, world.height);
  sky.addColorStop(0, `rgba(255, 132, 150, ${(0.42 * strength).toFixed(3)})`);
  sky.addColorStop(0.55, `rgba(255, 178, 92, ${(0.4 * strength).toFixed(3)})`);
  sky.addColorStop(1, `rgba(255, 224, 130, ${(0.34 * strength).toFixed(3)})`);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, world.width, world.height);
}

/** Large "Bubble Fever" title that fades during the first second and a half */
function drawFeverTitle(
  ctx: DrawContext,
  world: BubbleWorld,
  reducedMotion: boolean
): void {
  const duration = getFeverSeconds(world.upgrades.fever);
  if (world.feverLeft <= 0 || duration <= 0) return;
  const elapsed = duration - world.feverLeft;
  if (elapsed < 0 || elapsed > 1.5) return;
  const settle = reducedMotion ? 1 : Math.min(1, elapsed / 0.2);
  const scale = 1 + 0.5 * (1 - settle) * (1 - settle);
  const size = Math.min(54, world.width * 0.115);

  ctx.save();
  ctx.globalAlpha = elapsed < 0.9 ? 1 : Math.max(0, 1 - (elapsed - 0.9) / 0.6);
  ctx.translate(world.width / 2, world.height * 0.42);
  ctx.scale(scale, scale);
  const style = { outline: 'rgb(158, 74, 10)', fill: 'rgb(255, 244, 196)' };
  const title = getTextLabel('fever-title', 'Bubble Fever', { ...style, fontSize: size, outlineWidth: size * 0.16 });
  const sub = getTextLabel('fever-sub', `Every pop pays ×${getFeverMultiplier(world.upgrades.fever)}`, {
    ...style,
    fontSize: size * 0.48,
    outlineWidth: size * 0.1,
  });
  if (title) drawLabel(ctx, title, 0, 0);
  if (sub) drawLabel(ctx, sub, 0, size * 0.92);
  ctx.restore();
}

/** Draws either every boss or every other bubble */
function drawBubbles(
  ctx: DrawContext,
  bank: BubbleSpriteBank,
  world: BubbleWorld,
  options: RenderOptions,
  bosses: boolean
): void {
  for (let i = 0; i < world.bubbles.length; i++) {
    const bubble = world.bubbles[i];
    if ((bubble.kind === 'boss') !== bosses) continue;
    // Fresh bubbles wait below the screen edge; skip them until some part can show
    if (bubble.y - bubble.radius * 2 > world.height) continue;
    drawGlassyBubble(
      ctx,
      bank,
      world,
      i,
      world.time,
      bubble.id === options.hoveredBubbleId,
      options.reducedMotion
    );
  }
}

export function renderBubbleWorld(
  ctx: DrawContext,
  world: BubbleWorld,
  options: RenderOptions
): void {
  const bank = getSpriteBank();
  labelPaintsLeft = LABEL_PAINTS_PER_FRAME;
  orbPaintsLeft = ORB_PAINTS_PER_FRAME;
  ctx.clearRect(0, 0, world.width, world.height);

  const shaking = !options.reducedMotion && world.shakeIntensity > 0.08;
  if (shaking) {
    ctx.save();
    const sx = Math.sin(world.time * 78) * world.shakeIntensity;
    const sy = Math.cos(world.time * 92) * world.shakeIntensity * 0.7;
    ctx.translate(sx, sy);
  }

  // 0. Sunlit Frutiger Aero light rays & serene sky bokeh
  drawAeroLightRays(ctx, world.width, world.height, world.time, options.reducedMotion);
  drawSkyBokeh(ctx, world.width, world.height, world.time, options.reducedMotion);

  drawFeverSky(ctx, world);

  // Subtle Fresh Catch sunlit-mint low-sky warmth once unlocked (zero UI clutter!)
  if (world.upgrades.fresh > 0) {
    const glowH = world.height * 0.28;
    const freshGlow = ctx.createLinearGradient(0, world.height, 0, world.height - glowH);
    const alpha = Math.min(0.14, 0.05 + world.upgrades.fresh * 0.004);
    freshGlow.addColorStop(0, `rgba(164, 255, 206, ${alpha.toFixed(3)})`);
    freshGlow.addColorStop(1, 'rgba(164, 255, 206, 0)');
    ctx.fillStyle = freshGlow;
    ctx.fillRect(0, world.height - glowH, world.width, glowH);
  }

  // 2. Optical pop rings
  ctx.save();
  for (let i = 0; i < world.rings.length; i++) {
    const ring = world.rings[i];
    if (!ring.active) continue;
    if (!options.reducedMotion) drawPopBurst(ctx, bank, ring);
    const t = ring.life / ring.maxLife;
    const easeOut = 1 - Math.pow(1 - t, 3);
    const radius = ring.startRadius + (ring.maxRadius - ring.startRadius) * easeOut;
    const alpha = (1 - t) * (ring.isShockwave ? 0.86 : 0.82);

    ctx.beginPath();
    ctx.arc(ring.x, ring.y, radius, 0, Math.PI * 2);
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(1, (ring.isShockwave ? 4.4 : 4.2) * (1 - t));
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(ring.x, ring.y, radius * 0.92, 0, Math.PI * 2);
    ctx.globalAlpha = alpha * 0.8;
    ctx.strokeStyle = getHueColor(ring.hue, '92%, 56%');
    ctx.lineWidth = Math.max(0.8, (ring.isShockwave ? 2.8 : 2.6) * (1 - t));
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  ctx.restore();

  // 3. Traveling Prism Chain lightning arcs & Rapid water-light beams
  drawChainArcs(ctx, world.arcs);
  drawRapidBeams(ctx, world.rapidBeams);

  // 4. Floating glossy bubbles; bosses wait until everything that could bury them is down
  drawBubbles(ctx, bank, world, options, false);

  // 5. Sky Spikes
  drawSkySpikes(ctx, bank, world.pins, options.reducedMotion);

  // 6. Sparkling droplet bursts & glass crack sparks
  drawDroplets(ctx, bank, world.droplets);

  // 7. Crisp floating "+value" pop cues
  drawCues(ctx, world.cues, world.width, options.reducedMotion);

  // 8. Bosses and their names, above other bubbles, spikes, droplets and numbers
  drawBubbles(ctx, bank, world, options, true);
  for (let i = 0; i < world.bubbles.length; i++) {
    if (world.bubbles[i].kind === 'boss') drawBossName(ctx, world.bubbles[i], world.width);
  }

  // 9. Reworked Rapid sweeping aura reticle
  if (world.equippedMode === 'rapid' && world.modes.rapid > 0) {
    drawRapidReticle(ctx, world.rapid, world.modes.rapid, options.pointerPos);
  }

  drawFeverTitle(ctx, world, options.reducedMotion);

  if (shaking) {
    ctx.restore();
  }
}
