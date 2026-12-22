import { getSpriteBank } from './bubbleRenderer';
import type { BubbleWorld } from './types';

/**
 * Speed test only. Draws about as many sprites as the real scene in a single WebGL call, to show
 * how much time a WebGL renderer would leave on this device. It is not meant to look right.
 */
export interface WebglProbe {
  gpuName: string;
  draw(world: BubbleWorld, width: number, height: number): ImageBitmap;
  dispose(): void;
}

const MAX_SPRITES = 1200;

const VERTEX_SHADER = `
attribute vec4 a;
varying vec2 uv;
void main() {
  uv = a.zw;
  gl_Position = vec4(a.x * 2.0 - 1.0, 1.0 - a.y * 2.0, 0.0, 1.0);
}`;

const FRAGMENT_SHADER = `
precision mediump float;
varying vec2 uv;
uniform sampler2D t;
void main() { gl_FragColor = texture2D(t, uv); }`;

export function createWebglProbe(): WebglProbe | null {
  if (typeof OffscreenCanvas === 'undefined') return null;
  const surface = new OffscreenCanvas(1, 1);
  const gl = surface.getContext('webgl', { alpha: true, antialias: false, depth: false });
  const program = gl?.createProgram();
  if (!gl || !program) return null;

  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX_SHADER],
    [gl.FRAGMENT_SHADER, FRAGMENT_SHADER],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);

  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, getSpriteBank().baseNormal);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  const vertices = new Float32Array(MAX_SPRITES * 24);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, vertices.byteLength, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(gl.getAttribLocation(program, 'a'), 4, gl.FLOAT, false, 0, 0);

  const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
  const gpuName = String(gl.getParameter(debugInfo?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER));

  return {
    gpuName,
    draw(world, width, height) {
      if (surface.width !== width || surface.height !== height) {
        surface.width = width;
        surface.height = height;
      }
      let n = 0;
      const add = (x: number, y: number, halfW: number, halfH = halfW) => {
        if (n >= MAX_SPRITES) return;
        const l = (x - halfW) / world.width;
        const r = (x + halfW) / world.width;
        const t = (y - halfH) / world.height;
        const b = (y + halfH) / world.height;
        vertices.set([l, t, 0, 0, r, t, 1, 0, l, b, 0, 1, l, b, 0, 1, r, t, 1, 0, r, b, 1, 1], n * 24);
        n += 1;
      };
      for (const b of world.bubbles) {
        const layers = b.maxHp > 1 ? 4 : 1;
        for (let i = 0; i < layers; i++) add(b.x, b.y, b.radius * 1.23);
      }
      for (const s of world.pins) for (let i = 0; i < 6; i++) add(s.x, s.y, s.reach * 0.6);
      for (const p of world.droplets) if (p.active) add(p.x, p.y, p.radius * 2);
      for (const ring of world.rings) if (ring.active) add(ring.x, ring.y, ring.maxRadius);
      for (const c of world.cues) if (c.active) add(c.x, c.y, 50, 15);

      gl.viewport(0, 0, width, height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, vertices.subarray(0, n * 24));
      gl.drawArrays(gl.TRIANGLES, 0, n * 6);
      return surface.transferToImageBitmap();
    },
    dispose() {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
