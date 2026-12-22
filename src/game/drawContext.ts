/**
 * The part of the canvas drawing API that per-frame game drawing may use. Both the normal canvas
 * and the much faster WebGL version (glContext.ts) support it, so the game looks the same on both.
 *
 * Anything missing here (radial gradients, text, shadows) is slow to draw every frame: paint it once
 * onto a small canvas with the full API and draw that with drawImage. Two limits the types can't show:
 * - clip() works only for one full circle and affects only drawImage
 * - gradients work only top to bottom, in fillRect
 */
export type DrawContext = Pick<
  CanvasRenderingContext2D,
  | 'globalAlpha'
  | 'globalCompositeOperation'
  | 'lineWidth'
  | 'lineCap'
  | 'lineJoin'
  | 'save'
  | 'restore'
  | 'translate'
  | 'rotate'
  | 'scale'
  | 'getTransform'
  | 'beginPath'
  | 'closePath'
  | 'moveTo'
  | 'lineTo'
  | 'quadraticCurveTo'
  | 'arc'
  | 'ellipse'
  | 'stroke'
  | 'setLineDash'
  | 'clearRect'
  | 'fillRect'
  | 'createLinearGradient'
> & {
  fillStyle: string | CanvasGradient | CanvasPattern;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  fill(): void;
  clip(): void;
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void;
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
};

const versions = new WeakMap<HTMLCanvasElement, number>();

/** Call after repainting a canvas that was already drawn, or WebGL keeps showing the old picture */
export function markRepainted(canvas: HTMLCanvasElement): void {
  versions.set(canvas, getCanvasVersion(canvas) + 1);
}

export function getCanvasVersion(canvas: HTMLCanvasElement): number {
  return versions.get(canvas) ?? 0;
}
