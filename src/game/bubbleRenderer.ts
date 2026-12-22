import {
  getBubbleLiveHue,
  getFeverMultiplier,
  getFeverSeconds,
  getRapidFireRate,
  getRapidReach,
  type Bubble,
  type BubbleWorld,
  type ChainArc,
  type PopRing,
  type RapidBeam,
  type RapidPointerState,
  type SkySpike,
  type SplashWave,
} from './bubbleEngine';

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
  spikeTip: HTMLCanvasElement;
  spikeFacets: HTMLCanvasElement;
  spikeCore: HTMLCanvasElement;
  frostSprite: HTMLCanvasElement;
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

/** One faceted glass star point facing up, with its base at the bottom center of the sprite */
function createSpikeTipSprite(): HTMLCanvasElement {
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
  light.addColorStop(0, '#d8f6ff');
  light.addColorStop(1, '#ffffff');
  const shade = ctx.createLinearGradient(0, 0, 0, -len);
  shade.addColorStop(0, '#1b98e0');
  shade.addColorStop(0.55, '#5cc8f8');
  shade.addColorStop(1, '#d4f7ff');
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
  ctx.strokeStyle = 'rgba(10, 98, 168, 0.8)';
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

function getSpriteBank(): BubbleSpriteBank {
  if (cachedBank) return cachedBank;
  const spectrum: HTMLCanvasElement[] = [];
  for (let i = 0; i < SPECTRUM_STOPS; i++) {
    const hue = (i / SPECTRUM_STOPS) * 360;
    spectrum.push(createBubbleSprite(hue, false));
  }
  cachedBank = {
    baseNormal: createBubbleSprite(null, false),
    baseHovered: createBubbleSprite(null, true),
    spectrum,
    spikeTip: createSpikeTipSprite(),
    spikeFacets: createSpikeFacetsSprite(),
    spikeCore: createSpikeCoreSprite(),
    frostSprite: createFrostSprite(),
  };
  return cachedBank;
}

function drawAeroLightRays(
  ctx: CanvasRenderingContext2D,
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
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  time: number,
  reducedMotion: boolean
): void {
  const t = reducedMotion ? 0 : time;
  for (let i = 0; i < SKY_MOTES.length; i++) {
    const m = SKY_MOTES[i];
    const yNorm = ((m.ny - t * m.speed) % 1 + 1) % 1;
    const x = m.nx * width + Math.sin(t * 0.4 + m.phase) * 14;
    const y = yNorm * height * 0.82;
    const pulse = 0.75 + 0.25 * Math.sin(t * 0.9 + m.phase);
    const a = m.alpha * pulse;

    ctx.beginPath();
    ctx.arc(x, y, m.r, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255, 255, 255, ${a.toFixed(3)})`;
    ctx.fill();
  }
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

/** Fine etched grain plus feathery ice around the rim, drawn once and reused by every frosted orb */
function createFrostSprite(): HTMLCanvasElement {
  const off = document.createElement('canvas');
  off.width = SPRITE_SIZE;
  off.height = SPRITE_SIZE;
  const ctx = off.getContext('2d');
  if (!ctx) return off;

  // Small fixed-seed generator so the etching looks identical on every load
  let seed = 7919;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };

  const r = SPRITE_RADIUS;
  ctx.translate(SPRITE_HALF, SPRITE_HALF);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.clip();

  for (let i = 0; i < 5200; i++) {
    const a = rand() * Math.PI * 2;
    const dist = Math.sqrt(rand()) * r;
    const size = 0.6 + rand() * 0.8;
    ctx.fillStyle =
      rand() < 0.62
        ? `rgba(255, 255, 255, ${(0.06 + rand() * 0.16).toFixed(2)})`
        : `rgba(52, 122, 176, ${(0.03 + rand() * 0.06).toFixed(2)})`;
    ctx.fillRect(Math.cos(a) * dist, Math.sin(a) * dist, size, size);
  }

  ctx.lineCap = 'round';
  for (let i = 0; i < 46; i++) {
    const a = (i / 46) * Math.PI * 2 + rand() * 0.08;
    const len = r * (0.16 + rand() * 0.28);
    ctx.save();
    ctx.rotate(a);
    ctx.strokeStyle = `rgba(255, 255, 255, ${(0.6 + rand() * 0.35).toFixed(2)})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(r, 0);
    ctx.lineTo(r - len, 0);
    for (let k = 1; k <= 3; k++) {
      const bx = r - len * (k / 4);
      const barb = len * 0.24 * (1 - k / 5);
      ctx.moveTo(bx, 0);
      ctx.lineTo(bx - barb, barb);
      ctx.moveTo(bx, 0);
      ctx.lineTo(bx - barb, -barb);
    }
    ctx.stroke();
    ctx.restore();
  }
  return off;
}

/** World pixels per blur-layer pixel: the coarser the layer, the softer the frosted blur */
const BLUR_CELL = 9;
let blurLayer: CanvasRenderingContext2D | null = null;

function hasFrost(bubble: Bubble): boolean {
  return bubble.kind !== 'boss' && (bubble.kind === 'crystal' || bubble.maxHp > 1);
}

/**
 * Clears the tiny copy of the bubble field that frosted orbs stretch back up as their blur.
 * Returns null when nothing on screen is frosted, so the copy costs nothing.
 */
function beginBlurLayer(world: BubbleWorld): CanvasRenderingContext2D | null {
  if (!world.bubbles.some(hasFrost)) return null;
  if (!blurLayer) {
    blurLayer = document.createElement('canvas').getContext('2d');
    if (!blurLayer) return null;
  }
  const w = Math.ceil(world.width / BLUR_CELL);
  const h = Math.ceil(world.height / BLUR_CELL);
  if (blurLayer.canvas.width !== w || blurLayer.canvas.height !== h) {
    blurLayer.canvas.width = w;
    blurLayer.canvas.height = h;
  } else {
    blurLayer.clearRect(0, 0, w, h);
  }
  blurLayer.imageSmoothingQuality = 'high';
  return blurLayer;
}

/** Swaps the sharp bubbles behind a frosted orb for their blurred copy */
function blurBehindOrb(
  ctx: CanvasRenderingContext2D,
  blur: CanvasRenderingContext2D,
  bubble: Bubble,
  r: number
): void {
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.98, 0, Math.PI * 2);
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = '#000';
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
  ctx.clip();
  ctx.drawImage(
    blur.canvas,
    (bubble.x - r) / BLUR_CELL,
    (bubble.y - r) / BLUR_CELL,
    (r * 2) / BLUR_CELL,
    (r * 2) / BLUR_CELL,
    -r,
    -r,
    r * 2,
    r * 2
  );
  ctx.restore();
}

/**
 * Durable orb in frosted glass: a smooth milky veil over the blurred scene behind it, with
 * ice feathering kept to the rim. The veil clears and fractures as hits land.
 */
function drawCrystalCoreOverlay(
  ctx: CanvasRenderingContext2D,
  bank: BubbleSpriteBank,
  bubble: Bubble,
  r: number,
  liveHue: number
): void {
  const damageTaken = bubble.maxHp - bubble.hp;
  const damageRatio = damageTaken / Math.max(1, bubble.maxHp);
  const frostStrength = Math.max(0.4, 1 - damageRatio * 0.6);

  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.97, 0, Math.PI * 2);
  ctx.clip();

  // Milky tinted body, diffuse light from the upper left and soft shade at the lower right
  const frostGrad = ctx.createRadialGradient(-r * 0.34, -r * 0.4, r * 0.05, 0, 0, r);
  frostGrad.addColorStop(0, `hsla(${liveHue}, 50%, 98%, ${(0.62 * frostStrength).toFixed(3)})`);
  frostGrad.addColorStop(0.5, `hsla(${liveHue}, 55%, 93%, ${(0.5 * frostStrength).toFixed(3)})`);
  frostGrad.addColorStop(0.85, `hsla(${liveHue}, 58%, 84%, ${(0.56 * frostStrength).toFixed(3)})`);
  frostGrad.addColorStop(1, `hsla(${liveHue}, 54%, 90%, ${(0.88 * frostStrength).toFixed(3)})`);
  ctx.fillStyle = frostGrad;
  ctx.fillRect(-r, -r, r * 2, r * 2);

  const half = (SPRITE_HALF / SPRITE_RADIUS) * r;
  ctx.save();
  ctx.rotate(bubble.crackSeed);
  ctx.globalAlpha *= frostStrength;
  ctx.drawImage(bank.frostSprite, -half, -half, half * 2, half * 2);
  ctx.restore();

  // Wide, blurred highlight: frosted glass scatters light instead of showing a sharp glint
  const sheen = ctx.createRadialGradient(-r * 0.36, -r * 0.44, 0, -r * 0.36, -r * 0.44, r * 0.62);
  sheen.addColorStop(0, `rgba(255, 255, 255, ${(0.6 * frostStrength).toFixed(3)})`);
  sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(-r, -r, r * 2, r * 2);

  // Sharp translucent ice cracks & clear thaw center when damaged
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
      ctx.lineWidth = 3.2;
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
  ctx.restore();

  // Thick frosted-white outer shield ring
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.93, 0, Math.PI * 2);
  ctx.strokeStyle = `rgba(255, 255, 255, ${(0.88 - damageRatio * 0.14).toFixed(3)})`;
  ctx.lineWidth = Math.max(2.0, r * 0.068);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, r * 0.85, 0, Math.PI * 2);
  ctx.strokeStyle = `hsla(${liveHue}, 82%, 78%, 0.42)`;
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // HP display: glass bead pips for <= 6 HP, smooth luminous arc + compact frosted badge for > 6 HP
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
  ctx: CanvasRenderingContext2D,
  bubble: Bubble,
  r: number,
  liveHue: number,
  time: number,
  reducedMotion: boolean
): void {
  const spinA = reducedMotion ? 0.3 : time * 1.45;
  const spinB = reducedMotion ? -0.4 : -time * 1.1;

  // Radiant golden-prism ambient aura
  const aura = ctx.createRadialGradient(0, 0, r * 0.7, 0, 0, r * 1.85);
  aura.addColorStop(0, 'rgba(255, 240, 168, 0.56)');
  aura.addColorStop(0.5, `hsla(${liveHue}, 98%, 74%, 0.28)`);
  aura.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.beginPath();
  ctx.arc(0, 0, r * 1.85, 0, Math.PI * 2);
  ctx.fillStyle = aura;
  ctx.fill();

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
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, innerR * 0.95, 0, Math.PI * 2);
  ctx.clip();

  const sides = 8;
  const outerF = innerR * 0.84;
  const innerF = innerR * 0.5;
  const phase = bubble.crackSeed + (reducedMotion ? 0 : Math.sin(time * 0.5 + bubble.id) * 0.08);
  for (let i = 0; i < sides; i++) {
    const a0 = phase + (i * Math.PI * 2) / sides;
    const a1 = phase + ((i + 1) * Math.PI * 2) / sides;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a0) * innerF, Math.sin(a0) * innerF);
    ctx.lineTo(Math.cos(a0) * outerF, Math.sin(a0) * outerF);
    ctx.lineTo(Math.cos(a1) * outerF, Math.sin(a1) * outerF);
    ctx.lineTo(Math.cos(a1) * innerF, Math.sin(a1) * innerF);
    ctx.closePath();
    ctx.fillStyle =
      i % 2 === 0 ? `hsla(${(48 + i * 14) % 360}, 92%, 90%, 0.14)` : 'rgba(255, 255, 255, 0.06)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
    ctx.lineWidth = 0.85;
    ctx.stroke();
  }

  const heartPulse = reducedMotion ? 1 : 0.92 + 0.12 * Math.sin(time * 2.6 + bubble.id);
  const heartR = innerR * 0.4 * heartPulse;
  const heartGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, heartR);
  heartGrad.addColorStop(0, 'rgba(255, 255, 255, 0.62)');
  heartGrad.addColorStop(0.5, 'hsla(48, 95%, 80%, 0.28)');
  heartGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.beginPath();
  ctx.arc(0, 0, heartR, 0, Math.PI * 2);
  ctx.fillStyle = heartGrad;
  ctx.fill();
  ctx.restore();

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

  drawHpBadge(ctx, String(bubble.hp), r * 1.22, r * 1.05, true);
}

const BOSS_NAMES = ['Aurelia', 'Solara', 'Halcyon', 'Prisma', 'Zephyra', 'Lumina'];

/** Small name tag floating above the boss, drawn after all bubbles so nothing covers it */
function drawBossName(ctx: CanvasRenderingContext2D, bubble: Bubble, worldWidth: number): void {
  const name = BOSS_NAMES[bubble.id % BOSS_NAMES.length];
  ctx.save();
  ctx.font = '700 15px "Outfit", "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const halfW = ctx.measureText(name).width * 0.5 + 8;
  const x = Math.max(halfW, Math.min(worldWidth - halfW, bubble.x));
  const y = bubble.y - bubble.radius * 1.42 - 12;
  ctx.lineJoin = 'round';
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(92, 54, 4, 0.82)';
  ctx.strokeText(name, x, y);
  ctx.fillStyle = '#fff3b8';
  ctx.fillText(name, x, y);
  ctx.restore();
}

/** First instants of a pop: the bubble swells and thins out behind a quick white flash */
function drawPopBurst(ctx: CanvasRenderingContext2D, bank: BubbleSpriteBank, ring: PopRing): void {
  const t = ring.life / 0.11;
  if (ring.burstRadius <= 0 || t >= 1) return;
  const fade = 1 - t;
  const r = ring.burstRadius * (1.04 + t * 0.22);
  const half = (SPRITE_HALF / SPRITE_RADIUS) * r;
  const stop = Math.round(((((ring.hue % 360) + 360) % 360) / 360) * SPECTRUM_STOPS) % SPECTRUM_STOPS;
  const sprite = ring.burstClear ? bank.baseNormal : bank.spectrum[stop];

  ctx.save();
  ctx.globalAlpha = fade;
  ctx.drawImage(sprite, ring.x - half, ring.y - half, half * 2, half * 2);
  const flash = ctx.createRadialGradient(ring.x, ring.y, 0, ring.x, ring.y, r);
  flash.addColorStop(0, 'rgba(255, 255, 255, 0.9)');
  flash.addColorStop(0.6, 'rgba(255, 255, 255, 0.5)');
  flash.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.beginPath();
  ctx.arc(ring.x, ring.y, r, 0, Math.PI * 2);
  ctx.fillStyle = flash;
  ctx.fill();
  ctx.restore();
}

function drawGlassyBubble(
  ctx: CanvasRenderingContext2D,
  bank: BubbleSpriteBank,
  bubble: Bubble,
  time: number,
  isHovered: boolean,
  reducedMotion: boolean,
  blur: CanvasRenderingContext2D | null
): void {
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
  ctx.scale(1 + wobble + hitSquash, 1 - wobble - hitSquash * 0.72);

  let sprite = isHovered ? bank.baseHovered : bank.baseNormal;
  if (bubble.rarity > 0) {
    const exactStop = (((liveHue % 360) + 360) % 360 / 360) * SPECTRUM_STOPS;
    sprite = bank.spectrum[Math.round(exactStop) % SPECTRUM_STOPS];
  }

  // Frosted orbs blur the bubbles behind them and mute the sharp clear-glass glints
  const isFrosted = hasFrost(bubble);
  if (isFrosted) {
    if (blur) blurBehindOrb(ctx, blur, bubble, r);
    ctx.globalAlpha = 0.45;
  }
  blur?.drawImage(
    sprite,
    (bubble.x - drawHalf) / BLUR_CELL,
    (bubble.y - drawHalf) / BLUR_CELL,
    drawSize / BLUR_CELL,
    drawSize / BLUR_CELL
  );

  ctx.drawImage(sprite, -drawHalf, -drawHalf, drawSize, drawSize);
  if (bubble.rarity > 0) {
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
      ctx.strokeStyle = `rgba(255, 255, 255, ${(0.88 * pulse).toFixed(2)})`;
      ctx.lineWidth = 1.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(sx - starR, sy);
      ctx.lineTo(sx + starR, sy);
      ctx.moveTo(sx, sy - starR);
      ctx.lineTo(sx, sy + starR);
      ctx.stroke();
    }
  }

  ctx.globalAlpha = 1;

  if (bubble.kind === 'boss') {
    drawBossOverlay(ctx, bubble, r, liveHue, time, reducedMotion);
  } else if (isFrosted) {
    drawCrystalCoreOverlay(ctx, bank, bubble, r, liveHue);
  }

  if (bubble.hitFlash > 0.03) {
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.96, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255, 255, 255, ${(bubble.hitFlash * 0.44).toFixed(3)})`;
    ctx.fill();
  }

  ctx.restore();
}

function drawSplashWaves(ctx: CanvasRenderingContext2D, waves: SplashWave[]): void {
  for (let i = 0; i < waves.length; i++) {
    const wave = waves[i];
    if (!wave.active || wave.delay > 0) continue;
    const t = Math.min(1, wave.radius / Math.max(1, wave.maxRadius));
    const alpha = (1 - t * 0.82) * (wave.isEcho ? 0.78 : 0.94);

    ctx.save();
    ctx.beginPath();
    ctx.arc(wave.x, wave.y, wave.radius, 0, Math.PI * 2);
    ctx.fillStyle = `hsla(${wave.hue}, 95%, 86%, ${(alpha * (wave.isEcho ? 0.1 : 0.14)).toFixed(3)})`;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(wave.x, wave.y, wave.radius, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(255, 255, 255, ${alpha.toFixed(3)})`;
    ctx.lineWidth = Math.max(1.5, (wave.isEcho ? 3.8 : 5.4) * (1 - t * 0.65));
    ctx.stroke();

    if (wave.radius > 12) {
      ctx.beginPath();
      ctx.arc(wave.x, wave.y, wave.radius * 0.88, 0, Math.PI * 2);
      ctx.strokeStyle = `hsla(${wave.hue}, 96%, 72%, ${(alpha * 0.74).toFixed(3)})`;
      ctx.lineWidth = Math.max(1, 2.8 * (1 - t * 0.6));
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawSkySpikes(
  ctx: CanvasRenderingContext2D,
  bank: BubbleSpriteBank,
  spikes: SkySpike[],
  reducedMotion: boolean
): void {
  for (const spike of spikes) {
    const { reach, tips, flash } = spike;
    ctx.save();
    ctx.translate(spike.x, spike.y);

    if (flash > 0.04) {
      const glowR = reach * (1.3 + (1 - flash) * 0.7);
      const glow = ctx.createRadialGradient(0, 0, reach * 0.3, 0, 0, glowR);
      glow.addColorStop(0, `rgba(255, 255, 255, ${(flash * 0.85).toFixed(3)})`);
      glow.addColorStop(1, 'rgba(150, 240, 255, 0)');
      ctx.beginPath();
      ctx.arc(0, 0, glowR, 0, Math.PI * 2);
      ctx.fillStyle = glow;
      ctx.fill();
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
      const h = bank.spikeTip.height * length;
      ctx.drawImage(bank.spikeTip, -bank.spikeTip.width / 2, -h, bank.spikeTip.width, h);
      ctx.rotate((Math.PI * 2) / tips.length);
    }
    const facets = bank.spikeFacets;
    ctx.drawImage(facets, -facets.width / 2, -facets.height / 2);
    ctx.restore();

    const coreSize = bank.spikeCore.width * scale;
    ctx.drawImage(bank.spikeCore, -coreSize / 2, -coreSize / 2, coreSize, coreSize);
    ctx.restore();
  }
}

function drawChainArcs(ctx: CanvasRenderingContext2D, arcs: ChainArc[]): void {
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
    ctx.strokeStyle = `hsla(${arc.hue}, 98%, 74%, ${(alpha * 0.65).toFixed(3)})`;
    ctx.lineWidth = 9 * (1 - t * 0.45);
    ctx.stroke();

    // Inner razor-crisp sunlit filament
    ctx.beginPath();
    ctx.moveTo(arc.x1, arc.y1);
    ctx.quadraticCurveTo(cx, cy, arc.x2, arc.y2);
    ctx.strokeStyle = `rgba(255, 255, 255, ${(alpha * 0.98).toFixed(3)})`;
    ctx.lineWidth = 3 * (1 - t * 0.38);
    ctx.stroke();

    // Starburst contact flare at target bubble
    const flareR = (11 + (1 - t) * 8) * alpha;
    ctx.beginPath();
    ctx.arc(arc.x2, arc.y2, flareR * 0.55, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255, 255, 255, ${(alpha * 0.94).toFixed(3)})`;
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(arc.x2 - flareR, arc.y2);
    ctx.lineTo(arc.x2 + flareR, arc.y2);
    ctx.moveTo(arc.x2, arc.y2 - flareR);
    ctx.lineTo(arc.x2, arc.y2 + flareR);
    ctx.strokeStyle = `rgba(255, 255, 255, ${(alpha * 0.88).toFixed(3)})`;
    ctx.lineWidth = 1.7;
    ctx.stroke();

    ctx.restore();
  }
}

/** Crisp sunlit water-light tracer beams firing from Rapid aura cursor to locked bubbles */
function drawRapidBeams(ctx: CanvasRenderingContext2D, beams: RapidBeam[]): void {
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
    ctx.strokeStyle = `hsla(${beam.hue}, 96%, 76%, ${(alpha * 0.62).toFixed(3)})`;
    ctx.lineWidth = 6.5 * (1 - t * 0.5);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(beam.x1, beam.y1);
    ctx.lineTo(beam.x2, beam.y2);
    ctx.strokeStyle = `rgba(255, 255, 255, ${(alpha * 0.96).toFixed(3)})`;
    ctx.lineWidth = 2.2 * (1 - t * 0.4);
    ctx.stroke();

    // Bright zap node at hit bubble
    ctx.beginPath();
    ctx.arc(beam.x2, beam.y2, 6 * alpha, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255, 255, 255, ${(alpha * 0.95).toFixed(3)})`;
    ctx.fill();

    ctx.restore();
  }
}

/** Reworked Rapid sweeping aura field around cursor/finger with live reach radius & recharge arc */
function drawRapidReticle(
  ctx: CanvasRenderingContext2D,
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

/** Warm sunset light over the sky while Bubble Fever runs, easing in and out */
function drawFeverSky(ctx: CanvasRenderingContext2D, world: BubbleWorld): void {
  if (world.feverLeft <= 0) return;
  const elapsed = getFeverSeconds(world.upgrades.fever) - world.feverLeft;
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
  ctx: CanvasRenderingContext2D,
  world: BubbleWorld,
  reducedMotion: boolean
): void {
  if (world.feverLeft <= 0) return;
  const elapsed = getFeverSeconds(world.upgrades.fever) - world.feverLeft;
  if (elapsed > 1.5) return;
  const settle = reducedMotion ? 1 : Math.min(1, elapsed / 0.2);
  const scale = 1 + 0.5 * (1 - settle) * (1 - settle);
  const size = Math.min(54, world.width * 0.115);

  ctx.save();
  ctx.globalAlpha = elapsed < 0.9 ? 1 : Math.max(0, 1 - (elapsed - 0.9) / 0.6);
  ctx.translate(world.width / 2, world.height * 0.42);
  ctx.scale(scale, scale);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgb(158, 74, 10)';
  ctx.fillStyle = 'rgb(255, 244, 196)';
  ctx.font = `700 ${size}px "Outfit", "Segoe UI", sans-serif`;
  ctx.lineWidth = size * 0.16;
  ctx.strokeText('Bubble Fever', 0, 0);
  ctx.fillText('Bubble Fever', 0, 0);
  const sub = `Every pop pays ×${getFeverMultiplier(world.upgrades.fever)}`;
  ctx.font = `700 ${size * 0.48}px "Outfit", "Segoe UI", sans-serif`;
  ctx.lineWidth = size * 0.1;
  ctx.strokeText(sub, 0, size * 0.92);
  ctx.fillText(sub, 0, size * 0.92);
  ctx.restore();
}

export function renderBubbleWorld(
  ctx: CanvasRenderingContext2D,
  world: BubbleWorld,
  options: RenderOptions
): void {
  const bank = getSpriteBank();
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

  // 1. Staged expanding Splash Waves & echo rings
  drawSplashWaves(ctx, world.waves);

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
    ctx.strokeStyle = `rgba(255, 255, 255, ${alpha.toFixed(3)})`;
    ctx.lineWidth = Math.max(1, (ring.isShockwave ? 4.4 : 4.2) * (1 - t));
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(ring.x, ring.y, radius * 0.92, 0, Math.PI * 2);
    ctx.strokeStyle = `hsla(${ring.hue}, 92%, 56%, ${(alpha * 0.8).toFixed(3)})`;
    ctx.lineWidth = Math.max(0.8, (ring.isShockwave ? 2.8 : 2.6) * (1 - t));
    ctx.stroke();
  }
  ctx.restore();

  // 3. Traveling Prism Chain lightning arcs & Rapid water-light beams
  drawChainArcs(ctx, world.arcs);
  drawRapidBeams(ctx, world.rapidBeams);

  // 4. Floating glossy bubbles
  const blur = beginBlurLayer(world);
  for (let i = 0; i < world.bubbles.length; i++) {
    const bubble = world.bubbles[i];
    drawGlassyBubble(
      ctx,
      bank,
      bubble,
      world.time,
      bubble.id === options.hoveredBubbleId,
      options.reducedMotion,
      blur
    );
  }

  for (let i = 0; i < world.bubbles.length; i++) {
    if (world.bubbles[i].kind === 'boss') drawBossName(ctx, world.bubbles[i], world.width);
  }

  // 5. Sky Spikes
  drawSkySpikes(ctx, bank, world.pins, options.reducedMotion);

  // 6. Sparkling droplet bursts & glass crack sparks
  ctx.save();
  for (let i = 0; i < world.droplets.length; i++) {
    const p = world.droplets[i];
    if (!p.active) continue;
    const t = p.life / p.maxLife;
    const alpha = (1 - t) * 0.94;
    const r = Math.max(0.8, p.radius * (1 - t * 0.45));

    if (p.shard) {
      // Curved sliver of bubble film, bowed outward along its direction of travel
      const heading = Math.atan2(p.vy, p.vx);
      const bow = p.radius * 3;
      const spread = 0.62 * (1 - t * 0.5);
      const ox = p.x - Math.cos(heading) * bow;
      const oy = p.y - Math.sin(heading) * bow;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(ox, oy, bow, heading - spread, heading + spread);
      ctx.strokeStyle = `hsla(${p.hue}, 90%, 52%, ${alpha.toFixed(3)})`;
      ctx.lineWidth = r * 1.15;
      ctx.stroke();
      ctx.strokeStyle = `rgba(255, 255, 255, ${(alpha * 0.9).toFixed(3)})`;
      ctx.lineWidth = r * 0.45;
      ctx.stroke();
      continue;
    }

    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fillStyle = `hsla(${p.hue}, 95%, 76%, ${alpha.toFixed(3)})`;
    ctx.fill();

    ctx.strokeStyle = `hsla(${p.hue}, 78%, 42%, ${(alpha * 0.45).toFixed(3)})`;
    ctx.lineWidth = 0.8;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(p.x - r * 0.3, p.y - r * 0.3, Math.max(0.5, r * 0.34), 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255, 255, 255, ${alpha.toFixed(3)})`;
    ctx.fill();
  }
  ctx.restore();

  // 7. Reworked Rapid sweeping aura reticle
  if (world.equippedMode === 'rapid' && world.modes.rapid > 0) {
    drawRapidReticle(ctx, world.rapid, world.modes.rapid, options.pointerPos);
  }

  // 8. Crisp floating "+value" pop cues
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let activeCues = 0;
  for (let i = 0; i < world.cues.length; i++) {
    if (world.cues[i].active) activeCues += 1;
  }
  const crowded = activeCues > 12;
  for (let i = 0; i < world.cues.length; i++) {
    const c = world.cues[i];
    if (!c.active) continue;
    const t = c.life / c.maxLife;
    const alpha = t < 0.5 ? 1 : 1 - (t - 0.5) / 0.5;
    const isFresh = !c.isBoss && c.freshMult >= 1.25;
    const isMinor = !c.isBoss && !c.isCrystal && c.rarity < 0.45;
    let fontSize = c.isBoss ? 34 : c.isCrystal ? 26 : c.rarity >= 0.45 ? 25 : c.rarity > 0 || isFresh ? 21 : 20;
    // In a storm of pops, keep ordinary rewards small so the big ones stand out
    if (crowded && isMinor) fontSize = 15;
    const settle = options.reducedMotion ? 1 : Math.min(1, c.life / 0.13);
    const scale = 1 + (c.isBoss ? 0.55 : 0.35) * (1 - settle) * (1 - settle);

    ctx.save();
    ctx.globalAlpha = alpha * (crowded && isMinor ? 0.8 : 1);
    ctx.font = `700 ${fontSize}px "Outfit", "Segoe UI", sans-serif`;
    const halfW = ctx.measureText(c.text).width * 0.5 + 6;
    ctx.translate(Math.max(halfW, Math.min(world.width - halfW, c.x)), c.y);
    ctx.scale(scale, scale);
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(2.5, fontSize * 0.15);
    ctx.strokeStyle = c.isBoss ? 'rgb(122, 70, 4)' : isFresh ? 'rgb(6, 92, 74)' : 'rgb(8, 84, 146)';
    ctx.strokeText(c.text, 0, 0);
    ctx.fillStyle = c.isBoss
      ? 'rgb(255, 236, 140)'
      : isFresh
        ? 'rgb(214, 255, 226)'
        : c.rarity > 0
          ? `hsl(${c.hue}, 100%, 92%)`
          : '#ffffff';
    ctx.fillText(c.text, 0, 0);
    ctx.restore();
  }
  ctx.restore();

  drawFeverTitle(ctx, world, options.reducedMotion);

  if (shaking) {
    ctx.restore();
  }
}
