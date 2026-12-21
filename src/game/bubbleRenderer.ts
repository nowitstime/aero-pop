import {
  getBubbleLiveHue,
  getRapidFireRate,
  getRapidReach,
  PIN_HALF_BASE_PX,
  PIN_LENGTH_PX,
  type Bubble,
  type BubbleWorld,
  type CeilingPin,
  type ChainArc,
  type RapidBeam,
  type RapidPointerState,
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
  pinSprite: HTMLCanvasElement;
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

function createPinSprite(): HTMLCanvasElement {
  const halfBase = PIN_HALF_BASE_PX;
  const len = PIN_LENGTH_PX;
  const w = Math.ceil(halfBase * 2 + 8);
  const h = len + 6;
  const off = document.createElement('canvas');
  off.width = w;
  off.height = h;
  const ctx = off.getContext('2d');
  if (!ctx) return off;

  const cx = w * 0.5;
  const leftGrad = ctx.createLinearGradient(cx - halfBase, 0, cx, len);
  leftGrad.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
  leftGrad.addColorStop(0.65, 'rgba(218, 248, 255, 0.86)');
  leftGrad.addColorStop(1, 'rgba(255, 255, 255, 0.98)');
  ctx.beginPath();
  ctx.moveTo(cx - halfBase, 0);
  ctx.lineTo(cx, 0);
  ctx.lineTo(cx, len);
  ctx.closePath();
  ctx.fillStyle = leftGrad;
  ctx.fill();

  const rightGrad = ctx.createLinearGradient(cx, 0, cx + halfBase, len);
  rightGrad.addColorStop(0, 'rgba(148, 224, 255, 0.88)');
  rightGrad.addColorStop(0.6, 'rgba(26, 158, 232, 0.74)');
  rightGrad.addColorStop(1, 'rgba(196, 246, 255, 0.94)');
  ctx.beginPath();
  ctx.moveTo(cx, 0);
  ctx.lineTo(cx + halfBase, 0);
  ctx.lineTo(cx, len);
  ctx.closePath();
  ctx.fillStyle = rightGrad;
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(cx - halfBase, 0);
  ctx.lineTo(cx, len);
  ctx.lineTo(cx + halfBase, 0);
  ctx.strokeStyle = 'rgba(10, 108, 174, 0.48)';
  ctx.lineWidth = 1.1;
  ctx.lineJoin = 'round';
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(cx, 1);
  ctx.lineTo(cx, len - 2);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.lineWidth = 1.1;
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(cx, 2, halfBase + 1.4, 2.8, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.86)';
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
    pinSprite: createPinSprite(),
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

function drawCrystalCoreOverlay(
  ctx: CanvasRenderingContext2D,
  bubble: Bubble,
  r: number,
  liveHue: number,
  time: number,
  reducedMotion: boolean
): void {
  const damageTaken = bubble.maxHp - bubble.hp;
  const spin = reducedMotion ? 0.35 : time * 0.9 + bubble.crackSeed;

  // Thickened double-walled crystal shell ring
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.86, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.62)';
  ctx.lineWidth = Math.max(1.6, r * 0.055);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, r * 0.81, 0, Math.PI * 2);
  ctx.strokeStyle = `hsla(${liveHue}, 92%, 72%, 0.44)`;
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Luminous faceted inner diamond crystal
  const gemR = r * 0.34;
  ctx.save();
  ctx.rotate(Math.sin(spin) * 0.22);

  ctx.beginPath();
  ctx.moveTo(0, -gemR * 1.18);
  ctx.lineTo(gemR * 0.88, 0);
  ctx.lineTo(0, gemR * 1.18);
  ctx.lineTo(-gemR * 0.88, 0);
  ctx.closePath();
  ctx.fillStyle = `hsla(${liveHue}, 96%, 82%, 0.46)`;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(0, -gemR * 1.18);
  ctx.lineTo(gemR * 0.88, 0);
  ctx.lineTo(0, -gemR * 0.14);
  ctx.lineTo(-gemR * 0.88, 0);
  ctx.closePath();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.56)';
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(0, -gemR * 1.18);
  ctx.lineTo(0, gemR * 1.18);
  ctx.moveTo(-gemR * 0.88, 0);
  ctx.lineTo(gemR * 0.88, 0);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.62)';
  ctx.lineWidth = 0.95;
  ctx.stroke();
  ctx.restore();

  // Progressive translucent glass fracture cracks when damaged
  if (damageTaken > 0) {
    const damageRatio = damageTaken / Math.max(1, bubble.maxHp - 1);
    const branchCount = Math.min(7, 2 + Math.ceil(damageRatio * 4));

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 0; i < branchCount; i++) {
      const baseAngle = bubble.crackSeed + i * 1.48 + (i % 2 === 0 ? 0.25 : -0.18);
      const startR = r * 0.22;
      const midR = r * (0.48 + (i % 3) * 0.08);
      const endR = r * Math.min(0.94, 0.62 + damageRatio * 0.3);
      const kink = (i % 2 === 0 ? 1 : -1) * 0.18;

      const x0 = Math.cos(baseAngle) * startR;
      const y0 = Math.sin(baseAngle) * startR;
      const x1 = Math.cos(baseAngle + kink) * midR;
      const y1 = Math.sin(baseAngle + kink) * midR;
      const x2 = Math.cos(baseAngle - kink * 0.45) * endR;
      const y2 = Math.sin(baseAngle - kink * 0.45) * endR;

      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.strokeStyle = 'rgba(8, 86, 146, 0.46)';
      ctx.lineWidth = 2.1;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.94)';
      ctx.lineWidth = 1.15;
      ctx.stroke();

      if (damageRatio >= 0.45) {
        const fx = x1 + Math.cos(baseAngle + kink * 2.6) * (r * 0.22);
        const fy = y1 + Math.sin(baseAngle + kink * 2.6) * (r * 0.22);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(fx, fy);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
        ctx.lineWidth = 0.95;
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // HP display: glass bead pips for <= 6 HP, crisp remaining-HP arc + number for huge endgame megacrystals
  if (bubble.maxHp <= 6) {
    const spread = Math.min(1.15, (bubble.maxHp - 1) * 0.24);
    const pipR = Math.max(2.3, r * 0.068);
    const arcR = r * 0.69;
    for (let i = 0; i < bubble.maxHp; i++) {
      const frac = bubble.maxHp === 1 ? 0 : i / (bubble.maxHp - 1) - 0.5;
      const angle = Math.PI * 0.5 + frac * spread;
      const px = Math.cos(angle) * arcR;
      const py = Math.sin(angle) * arcR;
      const filled = i < bubble.hp;

      ctx.beginPath();
      ctx.arc(px, py, pipR, 0, Math.PI * 2);
      if (filled) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
        ctx.fill();
        ctx.strokeStyle = `hsla(${liveHue}, 82%, 44%, 0.7)`;
        ctx.lineWidth = 1;
        ctx.stroke();
      } else {
        ctx.fillStyle = 'rgba(10, 80, 134, 0.24)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
        ctx.lineWidth = 0.85;
        ctx.stroke();
      }
    }
  } else {
    const ratio = Math.max(0, Math.min(1, bubble.hp / bubble.maxHp));
    const arcR = r * 0.72;
    const span = Math.PI * 0.62;
    const startA = Math.PI * 0.5 - span * 0.5;
    ctx.beginPath();
    ctx.arc(0, 0, arcR, startA, startA + span);
    ctx.strokeStyle = 'rgba(8, 72, 128, 0.28)';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, arcR, startA, startA + span * ratio);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.96)';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.stroke();

    const fontSize = Math.max(10, Math.round(r * 0.24));
    ctx.font = `700 ${fontSize}px "Outfit", "Segoe UI", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const labelY = r * 0.56;
    ctx.fillStyle = 'rgba(6, 72, 126, 0.65)';
    ctx.fillText(String(bubble.hp), 0, labelY + 1);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.98)';
    ctx.fillText(String(bubble.hp), 0, labelY);
  }
}

function drawGlassyBubble(
  ctx: CanvasRenderingContext2D,
  bank: BubbleSpriteBank,
  bubble: Bubble,
  time: number,
  isHovered: boolean,
  reducedMotion: boolean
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

  if (bubble.rarity <= 0) {
    const sprite = isHovered ? bank.baseHovered : bank.baseNormal;
    ctx.drawImage(sprite, -drawHalf, -drawHalf, drawSize, drawSize);
  } else {
    const exactStop = (((liveHue % 360) + 360) % 360 / 360) * SPECTRUM_STOPS;
    const stopIdx = Math.round(exactStop) % SPECTRUM_STOPS;
    ctx.drawImage(bank.spectrum[stopIdx], -drawHalf, -drawHalf, drawSize, drawSize);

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

  if (bubble.maxHp > 1) {
    drawCrystalCoreOverlay(ctx, bubble, r, liveHue, time, reducedMotion);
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

function drawCeilingPins(
  ctx: CanvasRenderingContext2D,
  bank: BubbleSpriteBank,
  width: number,
  pins: CeilingPin[]
): void {
  if (pins.length === 0) return;

  ctx.fillStyle = 'rgba(220, 248, 255, 0.56)';
  ctx.fillRect(0, 0, width, 5);

  ctx.beginPath();
  ctx.moveTo(0, 1);
  ctx.lineTo(width, 1);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
  ctx.lineWidth = 1.3;
  ctx.stroke();

  const halfW = bank.pinSprite.width * 0.5;

  for (let i = 0; i < pins.length; i++) {
    const pin = pins[i];
    const x = pin.x;
    const len = pin.length;

    if (pin.flash > 0.04) {
      const glowR = 16 + (1 - pin.flash) * 14;
      ctx.beginPath();
      ctx.arc(x, len - 2, glowR, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(182, 248, 255, ${(pin.flash * 0.52).toFixed(3)})`;
      ctx.fill();
    }

    ctx.drawImage(bank.pinSprite, x - halfW, 0);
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

export function renderBubbleWorld(
  ctx: CanvasRenderingContext2D,
  world: BubbleWorld,
  options: RenderOptions
): void {
  const bank = getSpriteBank();
  ctx.clearRect(0, 0, world.width, world.height);

  // 0. Sunlit Frutiger Aero light rays & serene sky bokeh
  drawAeroLightRays(ctx, world.width, world.height, world.time, options.reducedMotion);
  drawSkyBokeh(ctx, world.width, world.height, world.time, options.reducedMotion);

  // 1. Staged expanding Splash Waves & echo rings
  drawSplashWaves(ctx, world.waves);

  // 2. Optical pop rings
  ctx.save();
  for (let i = 0; i < world.rings.length; i++) {
    const ring = world.rings[i];
    if (!ring.active) continue;
    const t = ring.life / ring.maxLife;
    const easeOut = 1 - Math.pow(1 - t, 3);
    const radius = ring.startRadius + (ring.maxRadius - ring.startRadius) * easeOut;
    const alpha = (1 - t) * (ring.isShockwave ? 0.86 : 0.82);

    ctx.beginPath();
    ctx.arc(ring.x, ring.y, radius, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(255, 255, 255, ${alpha.toFixed(3)})`;
    ctx.lineWidth = Math.max(1, (ring.isShockwave ? 3.8 : 3.0) * (1 - t));
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(ring.x, ring.y, radius * 0.92, 0, Math.PI * 2);
    ctx.strokeStyle = `hsla(${ring.hue}, 94%, 72%, ${(alpha * 0.66).toFixed(3)})`;
    ctx.lineWidth = Math.max(0.8, (ring.isShockwave ? 2.1 : 1.7) * (1 - t));
    ctx.stroke();
  }
  ctx.restore();

  // 3. Traveling Prism Chain lightning arcs & Rapid water-light beams
  drawChainArcs(ctx, world.arcs);
  drawRapidBeams(ctx, world.rapidBeams);

  // 4. Floating glossy bubbles
  for (let i = 0; i < world.bubbles.length; i++) {
    const bubble = world.bubbles[i];
    drawGlassyBubble(
      ctx,
      bank,
      bubble,
      world.time,
      bubble.id === options.hoveredBubbleId,
      options.reducedMotion
    );
  }

  // 5. Crystalline Liquid Glass Ceiling Spikes
  ctx.save();
  drawCeilingPins(ctx, bank, world.width, world.pins);
  ctx.restore();

  // 6. Sparkling droplet bursts & glass crack sparks
  ctx.save();
  for (let i = 0; i < world.droplets.length; i++) {
    const p = world.droplets[i];
    if (!p.active) continue;
    const t = p.life / p.maxLife;
    const alpha = (1 - t) * 0.94;
    const r = Math.max(0.8, p.radius * (1 - t * 0.45));

    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fillStyle = `hsla(${p.hue}, 95%, 86%, ${alpha.toFixed(3)})`;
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
  for (let i = 0; i < world.cues.length; i++) {
    const c = world.cues[i];
    if (!c.active) continue;
    const t = c.life / c.maxLife;
    const alpha = t < 0.18 ? t / 0.18 : 1 - (t - 0.18) / 0.82;
    const fontSize = c.isCrystal ? 25 : c.rarity >= 0.45 ? 23 : c.rarity > 0 ? 20 : 18;
    ctx.font = `700 ${fontSize}px "Outfit", "Segoe UI", sans-serif`;

    ctx.fillStyle = `rgba(6, 72, 126, ${(alpha * 0.58).toFixed(3)})`;
    ctx.fillText(c.text, c.x, c.y + 1.5);
    ctx.fillStyle = c.isCrystal
      ? `rgba(232, 255, 246, ${alpha.toFixed(3)})`
      : c.rarity > 0
        ? `hsla(${c.hue}, 100%, 92%, ${alpha.toFixed(3)})`
        : `rgba(255, 255, 255, ${alpha.toFixed(3)})`;
    ctx.fillText(c.text, c.x, c.y);
  }
  ctx.restore();
}
