import { getCanvasVersion, type DrawContext } from './drawContext';

type Surface = HTMLCanvasElement | OffscreenCanvas;

/** Floats per corner: x, y, u, v, colour (packed), qx, qy, reach */
const STRIDE = 8;
const MAX_VERTICES = 65535;
/** Reach that keeps every pixel, for shapes that need no edge */
const NO_EDGE = 1e6;
const ATLAS_WIDTH = 2048;
const ATLAS_GAP = 2;
/** Frames an image may go undrawn before its texture is freed */
const TEXTURE_IDLE_FRAMES = 240;
const MAX_CACHED_COLORS = 4000;

const VERTEX_SHADER = `
attribute vec2 aPos;
attribute vec2 aUv;
attribute vec4 aColor;
attribute vec3 aEdge;
uniform vec2 uSize;
varying vec2 vUv;
varying vec4 vColor;
varying vec3 vEdge;
void main() {
  vUv = aUv;
  vColor = aColor;
  vEdge = aEdge;
  gl_Position = vec4(aPos.x / uSize.x * 2.0 - 1.0, 1.0 - aPos.y / uSize.y * 2.0, 0.0, 1.0);
}`;

/** vEdge.xy is the distance from the middle of a line or circle, vEdge.z where it ends */
const FRAGMENT_SHADER = `
precision highp float;
varying vec2 vUv;
varying vec4 vColor;
varying vec3 vEdge;
uniform sampler2D uImage;
void main() {
  float coverage = clamp(vEdge.z - length(vEdge.xy) + 0.5, 0.0, 1.0);
  gl_FragColor = texture2D(uImage, vUv) * vColor * coverage;
}`;

interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

const colorCache = new Map<string, Rgba>();

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hue = ((h % 360) + 360) % 360;
  const amount = s * Math.min(l, 1 - l);
  const channel = (n: number) => {
    const k = (n + hue / 30) % 12;
    return l - amount * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [channel(0), channel(8), channel(4)];
}

/** Reads the colour forms the game uses: #rgb, #rrggbb, rgb(), rgba(), hsl() and hsla() with commas */
export function parseColor(text: string): Rgba {
  const cached = colorCache.get(text);
  if (cached) return cached;
  let color: Rgba;
  if (text.startsWith('#')) {
    let hex = text.slice(1);
    if (hex.length === 3) {
      hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
    }
    if (hex.length !== 6 || !/^[0-9a-fA-F]{6}$/.test(hex)) {
      throw new Error(`Unsupported colour: ${text}`);
    }
    const n = Number.parseInt(hex, 16);
    color = { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255, a: 1 };
  } else {
    const parts = text.slice(text.indexOf('(') + 1, -1).split(',').map(Number.parseFloat);
    const a = parts.length > 3 ? parts[3] : 1;
    if (text.startsWith('hsl')) {
      const [r, g, b] = hslToRgb(parts[0], parts[1] / 100, parts[2] / 100);
      color = { r, g, b, a };
    } else {
      color = { r: parts[0] / 255, g: parts[1] / 255, b: parts[2] / 255, a };
    }
  }
  if (Object.values(color).some(Number.isNaN)) throw new Error(`Unsupported colour: ${text}`);
  if (colorCache.size > MAX_CACHED_COLORS) colorCache.clear();
  colorCache.set(text, color);
  return color;
}

const WHITE: Rgba = { r: 1, g: 1, b: 1, a: 1 };

/** Premultiplied colour as four bytes in one number */
function packColor(color: Rgba, alpha: number): number {
  const a = Math.max(0, Math.min(1, color.a * alpha));
  const byte = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * a * 255);
  return ((Math.round(a * 255) << 24) | (byte(color.b) << 16) | (byte(color.g) << 8) | byte(color.r)) >>> 0;
}

class VerticalGradient {
  readonly stops: { offset: number; color: Rgba }[] = [];
  constructor(
    readonly y0: number,
    readonly y1: number
  ) {}
  addColorStop(offset: number, color: string): void {
    this.stops.push({ offset, color: parseColor(color) });
  }
}

/** The transform in use. Edited in place: a fresh one per call would keep the garbage collector busy. */
class Matrix {
  a = 1;
  b = 0;
  c = 0;
  d = 1;
  e = 0;
  f = 0;

  set(a: number, b: number, c: number, d: number, e: number, f: number): void {
    this.a = a;
    this.b = b;
    this.c = c;
    this.d = d;
    this.e = e;
    this.f = f;
  }

  copy(m: Matrix): void {
    this.set(m.a, m.b, m.c, m.d, m.e, m.f);
  }
}

/** A circle in the coordinates of its own `matrix` */
class Circle {
  /** False while there is no circle */
  active = false;
  x = 0;
  y = 0;
  r = 0;
  readonly matrix = new Matrix();

  set(x: number, y: number, r: number, matrix: Matrix): void {
    this.active = true;
    this.x = x;
    this.y = y;
    this.r = r;
    this.matrix.copy(matrix);
  }

  copy(circle: Circle): void {
    this.active = circle.active;
    if (circle.active) this.set(circle.x, circle.y, circle.r, circle.matrix);
  }
}

class State {
  readonly matrix = new Matrix();
  globalAlpha = 1;
  globalCompositeOperation: GlobalCompositeOperation = 'source-over';
  fillStyle: string | CanvasGradient | CanvasPattern = '';
  strokeStyle: string | CanvasGradient | CanvasPattern = '';
  lineWidth = 1;
  lineCap: CanvasLineCap = 'butt';
  lineJoin: CanvasLineJoin = 'miter';
  lineDash: number[] = [];
  readonly clipCircle = new Circle();
}

/** x, y pairs in surface pixels, from `first` up to `end` in the path's list of points */
interface Subpath {
  first: number;
  end: number;
  closed: boolean;
}

interface ImageRegion {
  texture: WebGLTexture;
  x: number;
  y: number;
  textureWidth: number;
  textureHeight: number;
}

interface OwnTexture extends ImageRegion {
  version: number;
  lastUsed: number;
}

interface Batch {
  texture: WebGLTexture;
  erase: boolean;
  firstIndex: number;
  indexCount: number;
}

function matrixScale(m: Matrix): number {
  return Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));
}

/** Line pieces needed for a curve of this radius to look round */
function countArcSteps(radius: number, sweep: number): number {
  const step = 2 * Math.acos(Math.max(0, 1 - 0.12 / Math.max(0.5, radius)));
  return Math.max(4, Math.ceil(Math.abs(sweep) / step));
}

/** Whether a circle stays a circle under this matrix */
function isEvenlyScaled({ a, b, c, d }: Matrix): boolean {
  const slack = 1e-4 * (Math.abs(a) + Math.abs(b));
  return Math.abs(a - d) <= slack && Math.abs(b + c) <= slack;
}

const circleDirections = new Map<number, Float32Array>();

/** cos and sin of evenly spaced angles, kept because the game draws the same few circle sizes a lot */
function getCircleDirections(steps: number): Float32Array {
  let directions = circleDirections.get(steps);
  if (!directions) {
    directions = new Float32Array(steps * 2);
    for (let i = 0; i < steps; i++) {
      const angle = (i * Math.PI * 2) / steps;
      directions[i * 2] = Math.cos(angle);
      directions[i * 2 + 1] = Math.sin(angle);
    }
    circleDirections.set(steps, directions);
  }
  return directions;
}

/**
 * Canvas-style drawing on WebGL. Calls only fill one list of triangles; flush() then draws the whole
 * frame in a few batches, where the normal canvas makes the browser process every call separately.
 */
export class GlContext2D implements DrawContext {
  globalAlpha = 1;
  globalCompositeOperation: GlobalCompositeOperation = 'source-over';
  fillStyle: string | CanvasGradient | CanvasPattern = '#000000';
  strokeStyle: string | CanvasGradient | CanvasPattern = '#000000';
  lineWidth = 1;
  lineCap: CanvasLineCap = 'butt';
  lineJoin: CanvasLineJoin = 'miter';

  // Everything below is reused from call to call and frame to frame. The game makes thousands of
  // calls a frame, and cleaning up after them would cost a late frame every now and then.
  private readonly matrix = new Matrix();
  private lineDash: number[] = [];
  private readonly clipCircle = new Circle();
  private readonly stack: State[] = [];
  private stackDepth = 0;

  /** Points of all subpaths; only the first `pointsEnd` numbers count */
  private readonly points: number[] = [];
  private pointsEnd = 0;
  private readonly subpaths: Subpath[] = [];
  private subpathCount = 0;
  /** Set while the path is exactly one full circle: cheaper to draw, so its points stay out of `points` */
  private readonly pathCircle = new Circle();

  private readonly floats = new Float32Array(MAX_VERTICES * STRIDE);
  private readonly colors = new Uint32Array(this.floats.buffer);
  private readonly indices = new Uint16Array(MAX_VERTICES * 3);
  private vertexCount = 0;
  private indexCount = 0;
  private readonly batches: Batch[] = [];
  private batchCount = 0;
  private clearedThisFrame = false;

  private atlas!: WebGLTexture;
  private atlasWidth = ATLAS_WIDTH;
  private atlasHeight = 1;
  /** Middle of the atlas's white corner, for shapes without a picture */
  private whiteU = 0;
  private whiteV = 0;
  private atlasTextures: WebGLTexture[] = [];
  private readonly atlasRegions = new Map<HTMLCanvasElement, ImageRegion>();
  private readonly ownTextures = new Map<HTMLCanvasElement, OwnTexture>();
  private pendingDeleteTextures: WebGLTexture[] = [];
  private program: WebGLProgram | null = null;
  private vertexBuffer: WebGLBuffer | null = null;
  private indexBuffer: WebGLBuffer | null = null;
  private onContextLost: ((event: Event) => void) | null = null;
  private onContextRestored: (() => void) | null = null;
  private sizeLocation: WebGLUniformLocation | null = null;
  private frame = 0;
  private lost = false;

  private constructor(
    private readonly surface: Surface,
    private readonly gl: WebGLRenderingContext,
    private readonly sprites: HTMLCanvasElement[]
  ) {}

  /** `sprites` never change after this and share one texture. Null when WebGL is not available. */
  static create(
    surface: Surface,
    sprites: HTMLCanvasElement[],
    onRestored: () => void = () => {}
  ): GlContext2D | null {
    const gl = surface.getContext('webgl', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      // Phones without a usable graphics chip are better off with the normal canvas
      failIfMajorPerformanceCaveat: new URLSearchParams(window.location.search).get('draw') !== 'webgl',
    }) as WebGLRenderingContext | null;
    if (!gl) return null;
    const context = new GlContext2D(surface, gl, sprites);
    if (!context.setUp()) {
      context.dispose();
      return null;
    }

    // Phones may take the graphics chip away while the app is in the background
    context.onContextLost = (event: Event) => {
      event.preventDefault();
      context.lost = true;
    };
    context.onContextRestored = () => {
      context.lost = false;
      // These vanished with the old context; deleting them from the new one is an error
      context.program = null;
      context.vertexBuffer = null;
      context.indexBuffer = null;
      context.atlasTextures = [];
      if (!context.setUp()) {
        context.lost = true;
        return;
      }
      onRestored();
    };
    surface.addEventListener('webglcontextlost', context.onContextLost);
    surface.addEventListener('webglcontextrestored', context.onContextRestored);
    return context;
  }

  dispose(): void {
    if (this.onContextLost) {
      this.surface.removeEventListener('webglcontextlost', this.onContextLost);
      this.onContextLost = null;
    }
    if (this.onContextRestored) {
      this.surface.removeEventListener('webglcontextrestored', this.onContextRestored);
      this.onContextRestored = null;
    }
    const { gl } = this;
    for (const tex of this.atlasTextures) gl.deleteTexture(tex);
    this.atlasTextures = [];
    this.atlasRegions.clear();
    for (const own of this.ownTextures.values()) gl.deleteTexture(own.texture);
    this.ownTextures.clear();
    for (const tex of this.pendingDeleteTextures) gl.deleteTexture(tex);
    this.pendingDeleteTextures = [];
    if (this.vertexBuffer) {
      gl.deleteBuffer(this.vertexBuffer);
      this.vertexBuffer = null;
    }
    if (this.indexBuffer) {
      gl.deleteBuffer(this.indexBuffer);
      this.indexBuffer = null;
    }
    if (this.program) {
      gl.deleteProgram(this.program);
      this.program = null;
    }
  }

  getGpuName(): string {
    const info = this.gl.getExtension('WEBGL_debug_renderer_info');
    return String(this.gl.getParameter(info?.UNMASKED_RENDERER_WEBGL ?? this.gl.RENDERER));
  }

  private setUp(): boolean {
    const { gl } = this;
    try {
      const program = gl.createProgram();
      if (!program) return false;
      for (const [type, source] of [
        [gl.VERTEX_SHADER, VERTEX_SHADER],
        [gl.FRAGMENT_SHADER, FRAGMENT_SHADER],
      ] as const) {
        const shader = gl.createShader(type);
        if (!shader) {
          gl.deleteProgram(program);
          return false;
        }
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        gl.attachShader(program, shader);
        gl.deleteShader(shader);
      }
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        gl.deleteProgram(program);
        return false;
      }
      if (this.program) gl.deleteProgram(this.program);
      this.program = program;
      gl.useProgram(program);
      this.sizeLocation = gl.getUniformLocation(program, 'uSize');

      const vertexBuffer = gl.createBuffer();
      const indexBuffer = gl.createBuffer();
      if (!vertexBuffer || !indexBuffer) {
        if (vertexBuffer) gl.deleteBuffer(vertexBuffer);
        if (indexBuffer) gl.deleteBuffer(indexBuffer);
        return false;
      }
      if (this.vertexBuffer) gl.deleteBuffer(this.vertexBuffer);
      if (this.indexBuffer) gl.deleteBuffer(this.indexBuffer);
      this.vertexBuffer = vertexBuffer;
      this.indexBuffer = indexBuffer;
      gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
      const attributes: [string, number, number, boolean, number][] = [
        ['aPos', 2, gl.FLOAT, false, 0],
        ['aUv', 2, gl.FLOAT, false, 8],
        ['aColor', 4, gl.UNSIGNED_BYTE, true, 16],
        ['aEdge', 3, gl.FLOAT, false, 20],
      ];
      for (const [name, size, type, normalized, offset] of attributes) {
        const location = gl.getAttribLocation(program, name);
        gl.enableVertexAttribArray(location);
        gl.vertexAttribPointer(location, size, type, normalized, STRIDE * 4, offset);
      }

      gl.enable(gl.BLEND);
      gl.clearColor(0, 0, 0, 0);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      this.ownTextures.clear();
      this.pendingDeleteTextures = [];
      return this.buildAtlas();
    } catch {
      return false;
    }
  }

  private createTexture(image: HTMLCanvasElement): WebGLTexture | null {
    const { gl } = this;
    const texture = gl.createTexture();
    if (!texture) return null;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    return texture;
  }

  /** Packs all sprites into one or more texture pages within MAX_TEXTURE_SIZE */
  private buildAtlas(): boolean {
    const maxTex = Number(this.gl.getParameter(this.gl.MAX_TEXTURE_SIZE)) || 2048;
    const pageWidth = Math.min(ATLAS_WIDTH, maxTex);

    for (const tex of this.atlasTextures) this.gl.deleteTexture(tex);
    this.atlasTextures = [];
    this.atlasRegions.clear();

    const sorted = [...this.sprites].sort((a, b) => b.height - a.height);
    let pageIndex = 0;
    let places = new Map<HTMLCanvasElement, { x: number; y: number }>();
    // Page 0 reserves the top left corner as plain white for shapes without a picture
    let x = 8;
    let y = 0;
    let rowHeight = 8;

    const flushPage = (): boolean => {
      const sheetHeight = Math.max(1, y + rowHeight);
      const sheet = document.createElement('canvas');
      sheet.width = pageWidth;
      sheet.height = sheetHeight;
      const ctx = sheet.getContext('2d');
      if (ctx) {
        if (pageIndex === 0) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, 6, 6);
        }
        for (const [sprite, place] of places) ctx.drawImage(sprite, place.x, place.y);
      }
      const texture = this.createTexture(sheet);
      if (!texture) return false;
      this.atlasTextures.push(texture);
      if (pageIndex === 0) {
        this.atlas = texture;
        this.atlasWidth = pageWidth;
        this.atlasHeight = sheet.height;
        this.whiteU = 3 / this.atlasWidth;
        this.whiteV = 3 / this.atlasHeight;
      }
      for (const [sprite, place] of places) {
        this.atlasRegions.set(sprite, {
          texture,
          ...place,
          textureWidth: sheet.width,
          textureHeight: sheet.height,
        });
      }
      pageIndex += 1;
      places = new Map();
      x = 0;
      y = 0;
      rowHeight = 0;
      return true;
    };

    for (const sprite of sorted) {
      if (sprite.width > maxTex || sprite.height > maxTex) continue;
      if (x + sprite.width > pageWidth) {
        x = 0;
        y += rowHeight + ATLAS_GAP;
        rowHeight = 0;
      }
      if (y + sprite.height > maxTex) {
        if (!flushPage()) return false;
      }
      places.set(sprite, { x, y });
      x += sprite.width + ATLAS_GAP;
      rowHeight = Math.max(rowHeight, sprite.height);
    }

    if (pageIndex === 0 || places.size > 0) {
      if (!flushPage()) return false;
    }
    return true;
  }

  private getRegion(image: HTMLCanvasElement): ImageRegion | null {
    const shared = this.atlasRegions.get(image);
    if (shared) return shared;

    const version = getCanvasVersion(image);
    let own = this.ownTextures.get(image);
    if (!own || own.version !== version) {
      // Defer deleting the old texture until after flush so earlier queued batches stay valid
      const nextTexture = this.createTexture(image);
      if (!nextTexture) return own ?? null;
      if (own) this.pendingDeleteTextures.push(own.texture);
      own = {
        texture: nextTexture,
        x: 0,
        y: 0,
        textureWidth: image.width,
        textureHeight: image.height,
        version,
        lastUsed: this.frame,
      };
      this.ownTextures.set(image, own);
    }
    own.lastUsed = this.frame;
    return own;
  }

  // --- State ---

  save(): void {
    const state = (this.stack[this.stackDepth] ??= new State());
    this.stackDepth += 1;
    state.matrix.copy(this.matrix);
    state.globalAlpha = this.globalAlpha;
    state.globalCompositeOperation = this.globalCompositeOperation;
    state.fillStyle = this.fillStyle;
    state.strokeStyle = this.strokeStyle;
    state.lineWidth = this.lineWidth;
    state.lineCap = this.lineCap;
    state.lineJoin = this.lineJoin;
    state.lineDash = this.lineDash;
    state.clipCircle.copy(this.clipCircle);
  }

  restore(): void {
    if (this.stackDepth === 0) return;
    this.stackDepth -= 1;
    const state = this.stack[this.stackDepth];
    this.matrix.copy(state.matrix);
    this.globalAlpha = state.globalAlpha;
    this.globalCompositeOperation = state.globalCompositeOperation;
    this.fillStyle = state.fillStyle;
    this.strokeStyle = state.strokeStyle;
    this.lineWidth = state.lineWidth;
    this.lineCap = state.lineCap;
    this.lineJoin = state.lineJoin;
    this.lineDash = state.lineDash;
    this.clipCircle.copy(state.clipCircle);
  }

  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void {
    this.matrix.set(a, b, c, d, e, f);
  }

  getTransform(): DOMMatrix {
    const { a, b, c, d, e, f } = this.matrix;
    return new DOMMatrix([a, b, c, d, e, f]);
  }

  translate(x: number, y: number): void {
    const m = this.matrix;
    m.e += m.a * x + m.c * y;
    m.f += m.b * x + m.d * y;
  }

  scale(x: number, y: number): void {
    const m = this.matrix;
    m.a *= x;
    m.b *= x;
    m.c *= y;
    m.d *= y;
  }

  rotate(angle: number): void {
    const m = this.matrix;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    m.set(
      m.a * cos + m.c * sin,
      m.b * cos + m.d * sin,
      m.c * cos - m.a * sin,
      m.d * cos - m.b * sin,
      m.e,
      m.f
    );
  }

  setLineDash(segments: Iterable<number>): void {
    this.lineDash = [...segments];
  }

  createLinearGradient(_x0: number, y0: number, _x1: number, y1: number): CanvasGradient {
    return new VerticalGradient(y0, y1);
  }

  // --- Paths ---

  beginPath(): void {
    this.pointsEnd = 0;
    this.subpathCount = 0;
    this.pathCircle.active = false;
  }

  private startSubpath(): Subpath {
    const subpath = (this.subpaths[this.subpathCount] ??= { first: 0, end: 0, closed: false });
    this.subpathCount += 1;
    subpath.first = this.pointsEnd;
    subpath.end = this.pointsEnd;
    subpath.closed = false;
    return subpath;
  }

  /** Adds a point that is already in surface pixels */
  private pushPoint(subpath: Subpath, x: number, y: number): void {
    this.points[this.pointsEnd] = x;
    this.points[this.pointsEnd + 1] = y;
    this.pointsEnd += 2;
    subpath.end = this.pointsEnd;
  }

  private addPoint(x: number, y: number): void {
    const { a, b, c, d, e, f } = this.matrix;
    const last = this.subpathCount > 0 ? this.subpaths[this.subpathCount - 1] : null;
    const subpath = !last || last.closed ? this.startSubpath() : last;
    this.pushPoint(subpath, a * x + c * y + e, b * x + d * y + f);
  }

  moveTo(x: number, y: number): void {
    this.traceCircle();
    this.startSubpath();
    this.addPoint(x, y);
  }

  lineTo(x: number, y: number): void {
    this.traceCircle();
    this.addPoint(x, y);
  }

  closePath(): void {
    if (this.subpathCount > 0) this.subpaths[this.subpathCount - 1].closed = true;
  }

  quadraticCurveTo(cx: number, cy: number, x: number, y: number): void {
    this.traceCircle();
    if (this.subpathCount === 0) return;
    const subpath = this.subpaths[this.subpathCount - 1];
    if (subpath.end === subpath.first) return;
    const { a, b, c, d, e, f } = this.matrix;
    const x0 = this.points[subpath.end - 2];
    const y0 = this.points[subpath.end - 1];
    const x1 = a * cx + c * cy + e;
    const y1 = b * cx + d * cy + f;
    const x2 = a * x + c * y + e;
    const y2 = b * x + d * y + f;
    const steps = Math.max(6, Math.min(32, Math.ceil(Math.hypot(x2 - x0, y2 - y0) / 16)));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const u = 1 - t;
      this.pushPoint(
        subpath,
        u * u * x0 + 2 * u * t * x1 + t * t * x2,
        u * u * y0 + 2 * u * t * y1 + t * t * y2
      );
    }
  }

  arc(x: number, y: number, radius: number, start: number, end: number): void {
    if (this.subpathCount === 0 && !this.pathCircle.active && end - start >= Math.PI * 2 - 1e-6) {
      this.pathCircle.set(x, y, radius, this.matrix);
      return;
    }
    this.ellipse(x, y, radius, radius, 0, start, end);
  }

  /** Turns a circle back into ordinary points, for whatever needs those */
  private traceCircle(): void {
    const circle = this.pathCircle;
    if (!circle.active) return;
    circle.active = false;
    const { a, b, c, d, e, f } = this.matrix;
    this.matrix.copy(circle.matrix);
    this.ellipse(circle.x, circle.y, circle.r, circle.r, 0, 0, Math.PI * 2);
    this.matrix.set(a, b, c, d, e, f);
  }

  ellipse(
    x: number,
    y: number,
    radiusX: number,
    radiusY: number,
    rotation: number,
    start: number,
    end: number
  ): void {
    this.traceCircle();
    const sweep = Math.min(Math.PI * 2, end - start);
    const full = sweep >= Math.PI * 2 - 1e-6;
    const steps = countArcSteps(Math.max(radiusX, radiusY) * matrixScale(this.matrix), sweep);
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);
    // A full circle leaves out the last point, which is the first one again
    for (let i = 0; i <= steps - (full ? 1 : 0); i++) {
      const angle = start + (sweep * i) / steps;
      const px = Math.cos(angle) * radiusX;
      const py = Math.sin(angle) * radiusY;
      this.addPoint(x + px * cos - py * sin, y + px * sin + py * cos);
    }
    if (full) this.closePath();
  }

  clip(): void {
    this.clipCircle.copy(this.pathCircle);
  }

  // --- Triangles ---

  private startShape(texture: WebGLTexture, vertices: number, indices: number): boolean {
    if (vertices > MAX_VERTICES || indices > this.indices.length) {
      return false;
    }
    if (this.vertexCount + vertices > MAX_VERTICES || this.indexCount + indices > this.indices.length) {
      this.drawPending(false);
    }
    const erase = this.globalCompositeOperation === 'destination-out';
    const last = this.batchCount > 0 ? this.batches[this.batchCount - 1] : null;
    if (!last || last.texture !== texture || last.erase !== erase) {
      const batch = this.batches[this.batchCount];
      if (batch) {
        batch.texture = texture;
        batch.erase = erase;
        batch.firstIndex = this.indexCount;
        batch.indexCount = 0;
      } else {
        this.batches.push({ texture, erase, firstIndex: this.indexCount, indexCount: 0 });
      }
      this.batchCount += 1;
    }
    return true;
  }

  private addVertex(
    x: number,
    y: number,
    u: number,
    v: number,
    color: number,
    qx: number,
    qy: number,
    reach: number
  ): number {
    const i = this.vertexCount * STRIDE;
    this.floats[i] = x;
    this.floats[i + 1] = y;
    this.floats[i + 2] = u;
    this.floats[i + 3] = v;
    this.colors[i + 4] = color;
    this.floats[i + 5] = qx;
    this.floats[i + 6] = qy;
    this.floats[i + 7] = reach;
    return this.vertexCount++;
  }

  private addTriangle(a: number, b: number, c: number): void {
    this.indices[this.indexCount++] = a;
    this.indices[this.indexCount++] = b;
    this.indices[this.indexCount++] = c;
    this.batches[this.batchCount - 1].indexCount += 3;
  }

  private addShapeVertex(x: number, y: number, color: number, qx = 0, qy = 0, reach = NO_EDGE): number {
    return this.addVertex(x, y, this.whiteU, this.whiteV, color, qx, qy, reach);
  }

  drawImage(image: HTMLCanvasElement, dx: number, dy: number, dw: number, dh: number): void;
  drawImage(
    image: HTMLCanvasElement,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    dx: number,
    dy: number,
    dw: number,
    dh: number
  ): void;
  drawImage(
    image: HTMLCanvasElement,
    p0: number,
    p1: number,
    p2: number,
    p3: number,
    p4?: number,
    p5 = 0,
    p6 = 0,
    p7 = 0
  ): void {
    if (p4 === undefined) {
      this.drawPart(image, 0, 0, image.width, image.height, p0, p1, p2, p3);
    } else {
      this.drawPart(image, p0, p1, p2, p3, p4, p5, p6, p7);
    }
  }

  private drawPart(
    image: HTMLCanvasElement,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    dx: number,
    dy: number,
    dw: number,
    dh: number
  ): void {
    if (sw <= 0 || sh <= 0 || this.globalAlpha <= 0) return;
    const region = this.getRegion(image);
    if (!region) return;
    if (!this.startShape(region.texture, 4, 6)) return;

    const { a, b, c, d, e, f } = this.matrix;
    const color = packColor(WHITE, this.globalAlpha);
    const clip = this.clipCircle;
    const u0 = (region.x + sx) / region.textureWidth;
    const v0 = (region.y + sy) / region.textureHeight;
    const u1 = (region.x + sx + sw) / region.textureWidth;
    const v1 = (region.y + sy + sh) / region.textureHeight;
    const first = this.vertexCount;
    for (let corner = 0; corner < 4; corner++) {
      const right = corner % 2 === 1;
      const bottom = corner > 1;
      const lx = right ? dx + dw : dx;
      const ly = bottom ? dy + dh : dy;
      const x = a * lx + c * ly + e;
      const y = b * lx + d * ly + f;
      let qx = 0;
      let qy = 0;
      let reach = NO_EDGE;
      if (clip.active) {
        const m = clip.matrix;
        const det = m.a * m.d - m.b * m.c;
        const scale = matrixScale(m);
        qx = ((m.d * (x - m.e) - m.c * (y - m.f)) / det - clip.x) * scale;
        qy = ((m.a * (y - m.f) - m.b * (x - m.e)) / det - clip.y) * scale;
        reach = clip.r * scale;
      }
      this.addVertex(x, y, right ? u1 : u0, bottom ? v1 : v0, color, qx, qy, reach);
    }
    this.addTriangle(first, first + 1, first + 2);
    this.addTriangle(first + 2, first + 1, first + 3);
  }

  /** The whole surface; the game never clears a part */
  clearRect(): void {
    this.vertexCount = 0;
    this.indexCount = 0;
    this.batchCount = 0;
    this.clearedThisFrame = false;
  }

  fillRect(x: number, y: number, w: number, h: number): void {
    const style = this.fillStyle;
    const bands: { y: number; color: Rgba }[] = [];
    if (style instanceof VerticalGradient) {
      const colorAt = (at: number): Rgba => {
        const t = (at - style.y0) / (style.y1 - style.y0);
        const { stops } = style;
        const next = stops.findIndex((stop) => stop.offset >= t);
        if (next === 0) return stops[0].color;
        if (next === -1) return stops[stops.length - 1].color;
        const from = stops[next - 1];
        const to = stops[next];
        const mix = (t - from.offset) / (to.offset - from.offset);
        const blend = (p: number, q: number) => p + (q - p) * mix;
        return {
          r: blend(from.color.r, to.color.r),
          g: blend(from.color.g, to.color.g),
          b: blend(from.color.b, to.color.b),
          a: blend(from.color.a, to.color.a),
        };
      };
      const edges = style.stops
        .map((stop) => style.y0 + (style.y1 - style.y0) * stop.offset)
        .filter((at) => at > y && at < y + h);
      for (const at of [y, ...edges.sort((p, q) => p - q), y + h]) bands.push({ y: at, color: colorAt(at) });
    } else {
      const color = parseColor(String(style));
      bands.push({ y, color }, { y: y + h, color });
    }

    if (!this.startShape(this.atlas, bands.length * 2, bands.length * 6)) return;
    const { a, b, c, d, e, f } = this.matrix;
    bands.forEach((band, i) => {
      const color = packColor(band.color, this.globalAlpha);
      const first = this.vertexCount;
      for (const px of [x, x + w]) {
        this.addShapeVertex(a * px + c * band.y + e, b * px + d * band.y + f, color);
      }
      if (i > 0) {
        this.addTriangle(first - 2, first - 1, first);
        this.addTriangle(first, first - 1, first + 1);
      }
    });
  }

  fill(): void {
    const color = packColor(parseColor(String(this.fillStyle)), this.globalAlpha);
    const circle = this.pathCircle;
    if (circle.active) {
      if (!this.startShape(this.atlas, 4, 6)) return;
      const { a, b, c, d, e, f } = circle.matrix;
      const scale = matrixScale(circle.matrix);
      const half = circle.r + 1 / scale;
      const first = this.vertexCount;
      for (let corner = 0; corner < 4; corner++) {
        const cx = corner % 2 === 1 ? half : -half;
        const cy = corner > 1 ? half : -half;
        const lx = circle.x + cx;
        const ly = circle.y + cy;
        this.addShapeVertex(a * lx + c * ly + e, b * lx + d * ly + f, color, cx * scale, cy * scale, circle.r * scale);
      }
      this.addTriangle(first, first + 1, first + 2);
      this.addTriangle(first + 2, first + 1, first + 3);
      return;
    }
    // Other shapes in the game all bulge outward, so a fan of triangles covers them
    const { points } = this;
    for (let s = 0; s < this.subpathCount; s++) {
      const { first: from, end } = this.subpaths[s];
      const count = (end - from) / 2;
      if (count < 3 || !this.startShape(this.atlas, count, count * 3)) continue;
      const first = this.vertexCount;
      for (let i = from; i < end; i += 2) this.addShapeVertex(points[i], points[i + 1], color);
      for (let i = 2; i < count; i++) this.addTriangle(first, first + i - 1, first + i);
    }
  }

  stroke(): void {
    const scale = matrixScale(this.matrix);
    const color = packColor(parseColor(String(this.strokeStyle)), this.globalAlpha);
    const circle = this.pathCircle;
    if (circle.active && this.lineDash.length === 0 && isEvenlyScaled(circle.matrix)) {
      this.strokeCircle(circle, color, scale);
      return;
    }
    this.traceCircle();
    for (let s = 0; s < this.subpathCount; s++) {
      const { first, end, closed } = this.subpaths[s];
      if (this.lineDash.length > 0) {
        for (const dash of splitDashes(this.points.slice(first, end), closed, this.lineDash, scale)) {
          this.strokeLine(dash, 0, dash.length, false, color, scale);
        }
      } else {
        this.strokeLine(this.points, first, end, closed, color, scale);
      }
    }
  }

  private strokeCircle({ x, y, r, matrix }: Circle, color: number, scale: number): void {
    const { a, b, c, d, e, f } = matrix;
    const circleScale = matrixScale(matrix);
    const steps = countArcSteps(r * circleScale, Math.PI * 2);
    if (!this.startShape(this.atlas, (steps + 1) * 2, steps * 6)) return;
    const directions = getCircleDirections(steps);
    const reach = (this.lineWidth * scale) / 2;
    const side = reach + 1;
    const offset = side / Math.cos(Math.PI / steps) / circleScale;
    const inner = r - offset;
    const outer = r + offset;
    const cx = a * x + c * y + e;
    const cy = b * x + d * y + f;
    for (let i = 0; i <= steps; i++) {
      const at = i === steps ? 0 : i * 2;
      const dx = a * directions[at] + c * directions[at + 1];
      const dy = b * directions[at] + d * directions[at + 1];
      const first = this.vertexCount;
      this.addShapeVertex(cx + dx * inner, cy + dy * inner, color, 0, side, reach);
      this.addShapeVertex(cx + dx * outer, cy + dy * outer, color, 0, -side, reach);
      if (i > 0) {
        this.addTriangle(first - 2, first - 1, first);
        this.addTriangle(first, first - 1, first + 1);
      }
    }
  }

  /** One continuous ribbon along the line, so see-through strokes never double up at the joints */
  private strokeLine(
    points: number[],
    first: number,
    end: number,
    closed: boolean,
    color: number,
    scale: number
  ): void {
    const count = (end - first) / 2;
    const reach = (this.lineWidth * scale) / 2;
    const side = reach + 1;
    const rows = count + (closed ? 1 : 2);
    if (count < 2 || !this.startShape(this.atlas, rows * 2, rows * 6)) return;
    const cap = this.lineCap === 'butt' ? 0.5 : side;

    const firstVertex = this.vertexCount;
    let inX = 0;
    let inY = 0;
    // A closed line starts with the direction it comes back in, from its last point to its first
    for (let i = closed ? -1 : 0; i < count + (closed ? 1 : 0); i++) {
      const from = first + ((i + count) % count) * 2;
      const to = from + 2 < end ? from + 2 : first;
      const x = points[from];
      const y = points[from + 1];
      const isStart = !closed && i === 0;
      const isEnd = !closed && i === count - 1;
      let outX = inX;
      let outY = inY;
      if (!isEnd) {
        const dx = points[to] - x;
        const dy = points[to + 1] - y;
        const distance = Math.sqrt(dx * dx + dy * dy) || 1;
        outX = dx / distance;
        outY = dy / distance;
      }
      if (i < 0) {
        inX = outX;
        inY = outY;
        continue;
      }
      if (isStart) {
        inX = outX;
        inY = outY;
      }
      let nx = -(inY + outY);
      let ny = inX + outX;
      const length = Math.sqrt(nx * nx + ny * ny);
      if (length < 0.2) {
        nx = -outY;
        ny = outX;
      } else {
        // Lengthened at corners so the ribbon keeps its width
        const stretch = Math.min(2, 2 / length) / length;
        nx *= stretch;
        ny *= stretch;
      }
      nx *= side;
      ny *= side;
      if (isStart) this.addRibbonRow(firstVertex, x - outX * cap, y - outY * cap, nx, ny, cap, color, side, reach);
      this.addRibbonRow(firstVertex, x, y, nx, ny, 0, color, side, reach);
      if (isEnd) this.addRibbonRow(firstVertex, x + outX * cap, y + outY * cap, nx, ny, cap, color, side, reach);
      inX = outX;
      inY = outY;
    }
  }

  /** Two edge points of a ribbon that began at `firstVertex`, joined to the two before them */
  private addRibbonRow(
    firstVertex: number,
    x: number,
    y: number,
    nx: number,
    ny: number,
    along: number,
    color: number,
    side: number,
    reach: number
  ): void {
    const vertex = this.vertexCount;
    this.addShapeVertex(x + nx, y + ny, color, along, side, reach);
    this.addShapeVertex(x - nx, y - ny, color, along, -side, reach);
    if (vertex === firstVertex) return;
    this.addTriangle(vertex - 2, vertex - 1, vertex);
    this.addTriangle(vertex, vertex - 1, vertex + 1);
  }

  private drawPending(forceClear: boolean): void {
    const { gl, surface } = this;
    if (this.lost || gl.isContextLost()) {
      this.vertexCount = 0;
      this.indexCount = 0;
      this.batchCount = 0;
      return;
    }
    if (!this.clearedThisFrame && (forceClear || this.indexCount > 0)) {
      gl.viewport(0, 0, surface.width, surface.height);
      gl.clear(gl.COLOR_BUFFER_BIT);
      this.clearedThisFrame = true;
    }
    if (this.indexCount > 0) {
      gl.uniform2f(this.sizeLocation, surface.width, surface.height);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        this.floats.subarray(0, this.vertexCount * STRIDE),
        gl.STREAM_DRAW
      );
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, this.indices.subarray(0, this.indexCount), gl.STREAM_DRAW);
      let previous: Batch | null = null;
      for (let i = 0; i < this.batchCount; i++) {
        const batch = this.batches[i];
        if (batch.texture !== previous?.texture) gl.bindTexture(gl.TEXTURE_2D, batch.texture);
        if (batch.erase !== previous?.erase) {
          gl.blendFunc(batch.erase ? gl.ZERO : gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        }
        previous = batch;
        gl.drawElements(gl.TRIANGLES, batch.indexCount, gl.UNSIGNED_SHORT, batch.firstIndex * 2);
      }
      this.vertexCount = 0;
      this.indexCount = 0;
      this.batchCount = 0;
    }
  }

  /** Draws everything since the last clear onto the surface; false while the graphics chip is away */
  flush(): boolean {
    const { gl } = this;
    this.frame += 1;
    if (this.lost || gl.isContextLost()) {
      this.clearRect();
      return false;
    }
    this.drawPending(true);
    if (this.pendingDeleteTextures.length > 0) {
      for (const tex of this.pendingDeleteTextures) gl.deleteTexture(tex);
      this.pendingDeleteTextures = [];
    }
    if (this.frame % TEXTURE_IDLE_FRAMES === 0) {
      for (const [image, own] of this.ownTextures) {
        if (this.frame - own.lastUsed < TEXTURE_IDLE_FRAMES) continue;
        gl.deleteTexture(own.texture);
        this.ownTextures.delete(image);
      }
    }
    this.clearRect();
    return true;
  }
}

/** Cuts a line into the pieces a dash pattern leaves visible */
function splitDashes(points: number[], closed: boolean, pattern: number[], scale: number): number[][] {
  const line = closed ? [...points, points[0], points[1]] : points;
  const dashes: number[][] = [];
  let part = 0;
  let left = pattern[0] * scale;
  let current: number[] = [line[0], line[1]];
  for (let i = 2; i < line.length; i += 2) {
    let x = line[i - 2];
    let y = line[i - 1];
    let length = Math.hypot(line[i] - x, line[i + 1] - y);
    while (length > left) {
      const t = left / length;
      x += (line[i] - x) * t;
      y += (line[i + 1] - y) * t;
      length -= left;
      if (part % 2 === 0) dashes.push([...current, x, y]);
      part += 1;
      left = pattern[part % pattern.length] * scale;
      current = [x, y];
    }
    left -= length;
    current.push(line[i], line[i + 1]);
  }
  if (part % 2 === 0 && current.length >= 4) dashes.push(current);
  return dashes;
}
