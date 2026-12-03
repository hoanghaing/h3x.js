import { svgEl } from './svg';
import type { View } from './view';

/** Preferred on-screen width (px) of the scale bar. */
const SCALE_BAR_PX = 100;
const MARGIN_PX = 40;

/** The 1, 2 or 5 x 10^n m step whose width at `scale` px/m is closest to `targetPx`. */
export function scaleBarStep(scale: number, targetPx = SCALE_BAR_PX): number {
  const raw = targetPx / scale;
  const pow = 10 ** Math.floor(Math.log10(raw));
  let best = pow;
  for (const k of [1, 2, 5, 10]) {
    if (Math.abs(k * pow * scale - targetPx) < Math.abs(best * scale - targetPx)) best = k * pow;
  }
  return Number(best.toPrecision(12));
}

export interface DecorationOptions {
  /** Degrees counter-clockwise from plan +y to north; null hides the arrow. */
  north: number | null;
  scaleBar: boolean;
  /** Pixels kept clear along each edge (e.g. under host toolbars). */
  insets?: Partial<Record<'top' | 'right' | 'bottom' | 'left', number>>;
}

/** Draws the north arrow (top right) and the scale bar (bottom left) in screen pixels into `g`. */
export function renderDecorations(
  g: SVGGElement,
  view: View,
  opts: DecorationOptions,
  prefix: string,
): void {
  const kids: SVGElement[] = [];
  const { top = 0, right = 0, bottom = 0, left = 0 } = opts.insets ?? {};
  if (opts.north !== null) {
    const arrow = svgEl('g', {
      class: `${prefix}-north`,
      'data-h3x-north': '',
      transform: `translate(${view.width - right - MARGIN_PX},${top + MARGIN_PX}) rotate(${-opts.north})`,
    });
    arrow.append(
      svgEl('circle', { r: '16' }),
      svgEl('polygon', { points: '0,-14 6,8 0,3 -6,8' }),
      Object.assign(svgEl('text', { y: '-20' }), { textContent: 'N' }),
    );
    kids.push(arrow);
  }
  if (opts.scaleBar) {
    const step = scaleBarStep(view.scale);
    const w = step * view.scale;
    const bar = svgEl('g', {
      class: `${prefix}-scalebar`,
      'data-h3x-scalebar': '',
      transform: `translate(${left + MARGIN_PX / 2},${view.height - bottom - MARGIN_PX / 2})`,
    });
    bar.append(
      svgEl('rect', {
        x: '0',
        y: '-4',
        width: String(w / 2),
        height: '4',
        class: `${prefix}-scalebar-dark`,
      }),
      svgEl('rect', { x: String(w / 2), y: '-4', width: String(w / 2), height: '4' }),
      Object.assign(svgEl('text', { x: '0', y: '-8' }), { textContent: '0' }),
      Object.assign(svgEl('text', { x: String(w), y: '-8' }), { textContent: `${step} m` }),
    );
    kids.push(bar);
  }
  g.replaceChildren(...kids);
}

/** The hatch pattern for walls, in screen pixels: `scale(1 / view.scale)` keeps it constant on screen. */
export function createHatchPattern(prefix: string): SVGPatternElement {
  const p = svgEl('pattern', {
    id: `${prefix}-hatch-pattern`,
    patternUnits: 'userSpaceOnUse',
    width: '6',
    height: '6',
  });
  p.append(svgEl('rect', { width: '6', height: '6', class: `${prefix}-hatch-bg` }));
  p.append(svgEl('line', { x1: '0', y1: '0', x2: '0', y2: '6', class: `${prefix}-hatch-line` }));
  return p;
}

export const hatchTransform = (view: View): string =>
  `scale(${Number((1 / view.scale).toPrecision(12))}) rotate(45)`;
