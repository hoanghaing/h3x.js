import {
  elevation,
  levelLabel,
  type ElevationFace,
  type ElevationView,
  type H3xDocument,
  type PresetResolver,
} from '../../core';
import { svgEl } from '../svg';
import { paperSize, sheetLayout, type Paper } from './sheet';
import {
  DEFAULT_LABELS,
  px,
  rectPx,
  titleBlock,
  type ExportResult,
  type TitleBlock,
  type TitleLabels,
} from './svg';

export interface ElevationExportOptions {
  view: ElevationView;
  /** Drawing scale denominator: 100 draws at 1:100. */
  scale: number;
  paper: Paper;
  orientation?: 'landscape' | 'portrait';
  title?: TitleBlock;
  titleLabels?: Partial<TitleLabels>;
  /** Item presets; default the document's. */
  presets?: PresetResolver;
  /** Axis bubbles under the ground line (default true). */
  axes?: boolean;
  /** Level marks on the left (default true). */
  levels?: boolean;
}

/** Line widths, mm: the nearest faces, middle distance, far faces, detail lines, ground. */
const LINE_MM = { near: 0.5, mid: 0.35, far: 0.18, detail: 0.13, ground: 0.7 } as const;
/** Depth bands (m) behind the nearest face for the near and middle line widths. */
const NEAR_M = 0.5;
const MID_M = 3;
/** Paper space (mm): left of the drawing for level marks, below it for axes, above it. */
const LEVEL_MM = 24;
const AXIS_MM = 20;
const TOP_MM = 6;
/** Axis bubble radius and the gap between the ground line and the bubble, mm. */
const BUBBLE_MM = 4;
const AXIS_GAP_MM = 8;
/** Level mark triangle half width / height and line length, mm. */
const TRI_MM = 1.5;
const LEVEL_LINE_MM = 16;
const FONT = 'system-ui, sans-serif';
const OPENING_FILL = '#f4f7f9';
/** Width (mm) of the fill-coloured stroke that closes seams between faces. */
const SEAM_MM = 0.1;

/** Numbers each sheet's ids, so sheets inlined in one page never clash. */
let sheetCount = 0;

const num = (n: number): string => String(Math.round(n * 1000) / 1000);
const pointsOf = (pts: { x: number; y: number }[]): string =>
  pts.map((p) => `${num(p.x)},${num(p.y)}`).join(' ');

/**
 * Draws an elevation of the model (`elevation`) on a sheet at scale: faces back to front, line
 * widths by distance, the ground line, level marks and axis bubbles, inside a frame with a title
 * block. Same sheet, scale and result as `exportPlanSvg`, so `exportPlanPng` and `printPlan`
 * take it unchanged. Throws `RangeError` for a scale that is not a positive number.
 */
export function exportElevationSvg(doc: H3xDocument, opts: ElevationExportOptions): ExportResult {
  if (!Number.isFinite(opts.scale) || opts.scale <= 0) {
    throw new RangeError(`exportElevationSvg: scale 1:${opts.scale} is not valid`);
  }
  const e = elevation(doc.project, opts.view, { presets: opts.presets ?? doc.presets });
  const showAxes = (opts.axes ?? true) && e.axes.length > 0;
  const showLevels = (opts.levels ?? true) && e.faces.length > 0;

  const size = paperSize(opts.paper, opts.orientation);
  const sheet = sheetLayout(size);
  const W = px(size.width);
  const H = px(size.height);
  const k = px(1000 / opts.scale); // px per m

  // Drawing extent in m, plus paper margins for the marks.
  const u0 = Math.min(e.bounds.u0, e.ground.u0);
  const u1 = Math.max(e.bounds.u1, e.ground.u1);
  const v0 = Math.min(e.bounds.v0, e.ground.v);
  const v1 = Math.max(e.bounds.v1, e.ground.v);
  const left = showLevels ? px(LEVEL_MM) : 0;
  const below = showAxes ? px(AXIS_MM) : 0;
  const w = (u1 - u0) * k + left;
  const h = (v1 - v0) * k + below + px(TOP_MM);
  const fitsIn = (r: { width: number; height: number }): boolean =>
    w <= r.width + 1e-6 && h <= r.height + 1e-6;
  const regions = [rectPx(sheet.area), rectPx(sheet.side)];
  const area = regions.find(fitsIn) ?? regions[0]!;
  const fits = fitsIn(area);
  const ox = area.x + (area.width - w) / 2 + left;
  const oy = area.y + (area.height - h) / 2 + px(TOP_MM) + (v1 - v0) * k;
  const X = (u: number): number => ox + (u - u0) * k;
  const Y = (v: number): number => oy - (v - v0) * k;
  const at = (p: { x: number; y: number }) => ({ x: X(p.x), y: Y(p.y) });

  const out = svgEl('svg', {
    width: `${size.width}mm`,
    height: `${size.height}mm`,
    viewBox: `0 0 ${W} ${H}`,
  });
  const frame = rectPx(sheet.frame);
  const clipId = `h3x-elevation${++sheetCount}-clip`;
  const defs = svgEl('defs');
  const clip = svgEl('clipPath', { id: clipId });
  clip.append(
    svgEl('rect', {
      x: String(frame.x),
      y: String(frame.y),
      width: String(frame.width),
      height: String(frame.height),
    }),
  );
  defs.append(clip);
  out.append(
    defs,
    svgEl('rect', { x: '0', y: '0', width: String(W), height: String(H), fill: '#fff' }),
  );
  const drawing = svgEl('g', { 'clip-path': `url(#${clipId})`, 'stroke-linejoin': 'round' });
  out.append(drawing);

  const nearest = Math.min(...e.faces.map((f) => f.depth));
  const width = (f: ElevationFace): number =>
    px(
      f.depth - nearest <= NEAR_M
        ? LINE_MM.near
        : f.depth - nearest <= MID_M
          ? LINE_MM.mid
          : LINE_MM.far,
    );
  for (const f of e.faces) {
    const pts = f.polygon.map(at);
    drawing.append(
      svgEl('polygon', {
        points: pointsOf(pts),
        fill: f.kind === 'opening' ? OPENING_FILL : '#fff',
        // Stroked in its own fill so neighbouring faces leave no hairline seam.
        stroke: f.kind === 'opening' ? OPENING_FILL : '#fff',
        'stroke-width': num(px(SEAM_MM)),
        'data-kind': f.kind,
        ...(f.id === undefined ? {} : { 'data-id': f.id }),
      }),
    );
    // Outline without the joints to faces in the same plane.
    const d = pts
      .flatMap((p, i) => {
        if (!f.outline[i]) return [];
        const q = pts[(i + 1) % pts.length]!;
        return [`M${num(p.x)} ${num(p.y)}L${num(q.x)} ${num(q.y)}`];
      })
      .join('');
    drawing.append(
      svgEl('path', {
        d: d || 'M0 0',
        fill: 'none',
        stroke: d ? '#000' : 'none',
        'stroke-width': num(width(f)),
        'stroke-linecap': 'round',
      }),
    );
    for (const [a, b] of f.edges) {
      const p = at(a);
      const q = at(b);
      drawing.append(
        svgEl('line', {
          x1: num(p.x),
          y1: num(p.y),
          x2: num(q.x),
          y2: num(q.y),
          stroke: '#000',
          'stroke-width': num(px(LINE_MM.detail)),
        }),
      );
    }
  }
  if (e.faces.length > 0) {
    drawing.append(
      svgEl('line', {
        x1: num(X(e.ground.u0)),
        y1: num(Y(e.ground.v)),
        x2: num(X(e.ground.u1)),
        y2: num(Y(e.ground.v)),
        stroke: '#000',
        'stroke-width': num(px(LINE_MM.ground)),
        'data-h3x-ground': '',
      }),
    );
  }

  const text = (x: number, y: number, content: string, anchor: string, mm = 2.5): SVGElement => {
    const t = svgEl('text', {
      x: num(x),
      y: num(y),
      'text-anchor': anchor,
      'dominant-baseline': 'central',
      'font-size': num(px(mm)),
      'font-family': FONT,
    });
    t.textContent = content;
    return t;
  };
  const thin = { stroke: '#000', 'stroke-width': num(px(LINE_MM.detail)), fill: 'none' };

  if (showLevels) {
    const xr = X(e.bounds.u0);
    const xm = xr - px(LEVEL_MM) + px(TRI_MM * 2);
    for (const l of e.levels) {
      const y = Y(l.v);
      const g = svgEl('g', { 'data-h3x-level': '' });
      g.append(
        svgEl('line', {
          x1: num(xm),
          y1: num(y),
          x2: num(xr),
          y2: num(y),
          ...thin,
          'stroke-dasharray': num(px(1.5)),
        }),
        svgEl('polygon', {
          points: pointsOf([
            { x: xm, y },
            { x: xm - px(TRI_MM), y: y - px(TRI_MM * 1.6) },
            { x: xm + px(TRI_MM), y: y - px(TRI_MM * 1.6) },
          ]),
          ...thin,
          fill: '#000',
        }),
        svgEl('line', {
          x1: num(xm - px(TRI_MM)),
          y1: num(y - px(TRI_MM * 1.6)),
          x2: num(xm - px(TRI_MM) + px(LEVEL_LINE_MM)),
          y2: num(y - px(TRI_MM * 1.6)),
          ...thin,
        }),
        text(xm + px(TRI_MM * 1.5), y - px(TRI_MM * 1.6 + 2), levelLabel(l.value), 'start'),
      );
      drawing.append(g);
    }
  }

  if (showAxes) {
    const yg = Y(e.ground.v);
    for (const a of e.axes) {
      const x = X(a.u);
      const cy = yg + px(AXIS_GAP_MM + BUBBLE_MM);
      const g = svgEl('g', { 'data-h3x-axis': '' });
      g.append(
        svgEl('line', {
          x1: num(x),
          y1: num(yg),
          x2: num(x),
          y2: num(cy - px(BUBBLE_MM)),
          ...thin,
          'stroke-dasharray': `${num(px(3))} ${num(px(1))} ${num(px(0.5))} ${num(px(1))}`,
        }),
        svgEl('circle', { cx: num(x), cy: num(cy), r: num(px(BUBBLE_MM)), ...thin, fill: '#fff' }),
        text(x, cy, a.label, 'middle', 3),
      );
      drawing.append(g);
    }
  }

  out.append(
    svgEl('rect', {
      x: String(frame.x),
      y: String(frame.y),
      width: String(frame.width),
      height: String(frame.height),
      fill: 'none',
      stroke: '#000',
      'stroke-width': String(px(0.5)),
    }),
  );
  const labels = { ...DEFAULT_LABELS, ...opts.titleLabels };
  const t = opts.title ?? {};
  const who = [t.company, t.designer ? `${labels.designer}: ${t.designer}` : undefined]
    .filter(Boolean)
    .join(' · ');
  out.append(
    titleBlock(sheet.title, [
      [t.project ?? doc.project.meta.name],
      [t.drawing ?? labels.elevation(opts.view)],
      [`${labels.scale} 1:${opts.scale}`, t.date ? `${labels.date}: ${t.date}` : ''],
      [who, t.sheet ? `${labels.sheet}: ${t.sheet}` : ''],
    ]),
  );
  const svg = new XMLSerializer().serializeToString(out);
  return { svg, fits, widthMm: size.width, heightMm: size.height };
}
