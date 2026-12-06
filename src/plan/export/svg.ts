import { H3xDocument, type ElevationView, type Id, type PresetResolver } from '../../core';
import { H3xPlan } from '../H3xPlan';
import type { StairLabels } from '../stairs';
import { MAX_SCALE, MIN_SCALE } from '../view';
import { svgEl } from '../svg';
import { MM_PER_PX, contentBounds, paperSize, sheetLayout, type Paper, type RectMm } from './sheet';

export interface TitleBlock {
  project?: string;
  /** Default: "Floor plan, level <n>" (`labels.drawing`). */
  drawing?: string;
  company?: string;
  designer?: string;
  date?: string;
  sheet?: string;
}

/** Words used in the title block (English by default). */
export interface TitleLabels {
  scale: string;
  date: string;
  sheet: string;
  designer: string;
  /** Default drawing name for a floor of level `n` (0 = ground). */
  drawing: (level: number) => string;
  /** Default drawing name of an elevation (`exportElevationSvg`). */
  elevation: (view: ElevationView) => string;
}

export const DEFAULT_LABELS: TitleLabels = {
  scale: 'Scale',
  date: 'Date',
  sheet: 'Sheet',
  designer: 'Designer',
  drawing: (level) => `Floor plan, level ${level + 1}`,
  elevation: (view) => ('facing' in view ? `Elevation, ${view.facing}` : 'Elevation'),
};

export interface ExportOptions {
  /** Floor to draw; default the active floor. */
  floorId?: Id;
  /** Drawing scale denominator: 100 draws at 1:100. */
  scale: number;
  paper: Paper;
  orientation?: 'landscape' | 'portrait';
  title?: TitleBlock;
  titleLabels?: Partial<TitleLabels>;
  /** Exterior dimension chains (default true). */
  chains?: boolean;
  northArrow?: boolean;
  scaleBar?: boolean;
  /** Default 'hatch'. */
  wallStyle?: 'solid' | 'hatch';
  /** Include the floor's reference images (default false). */
  images?: boolean;
  stairLabels?: StairLabels;
  presets?: PresetResolver;
}

export interface ExportResult {
  /** A standalone SVG document sized in mm. */
  svg: string;
  /** False when the drawing is larger than the space above the title block (exported anyway). */
  fits: boolean;
  widthMm: number;
  heightMm: number;
}

/** Numbers each export's class prefix, so ids never clash with a live plan or another sheet on the page. */
let sheetCount = 0;

export const px = (mm: number): number => mm / MM_PER_PX;
export const rectPx = (r: RectMm) => ({
  x: px(r.x),
  y: px(r.y),
  width: px(r.width),
  height: px(r.height),
});

/** Removes what only helps editing: nodes, overlay, the floor below, selection and issue marks. */
function stripEditing(svg: SVGSVGElement, prefix: string): void {
  for (const name of ['nodes', 'overlay', 'grid']) {
    svg.querySelector(`.${prefix}-layer-${name}`)?.remove();
  }
  svg.querySelector(`.${prefix}-underlay`)?.remove();
  for (const cls of ['selected', 'invalid', 'rejected', 'warning', 'locked']) {
    for (const el of Array.from(svg.querySelectorAll(`.${prefix}-${cls}`))) {
      el.classList.remove(`${prefix}-${cls}`);
    }
  }
}

/** `text` cut with an ellipsis to about `width` (estimated glyph width 0.55 em). */
function fitText(text: string, width: number, fontPx: number): string {
  const max = Math.floor(width / (fontPx * 0.55));
  return text.length <= max ? text : `${text.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

export function titleBlock(r: RectMm, rows: Array<[string, string?]>): SVGGElement {
  const box = rectPx(r);
  const g = svgEl('g', { 'data-h3x-title': '' });
  const line = { stroke: '#000', 'stroke-width': String(px(0.35)), fill: 'none' };
  g.append(
    svgEl('rect', {
      x: String(box.x),
      y: String(box.y),
      width: String(box.width),
      height: String(box.height),
      ...line,
      fill: '#fff',
    }),
  );
  const rowH = box.height / rows.length;
  rows.forEach(([left, right], i) => {
    const y = box.y + i * rowH;
    if (i > 0) {
      g.append(
        svgEl('line', {
          x1: String(box.x),
          y1: String(y),
          x2: String(box.x + box.width),
          y2: String(y),
          ...line,
        }),
      );
    }
    const big = i === 0;
    const text = svgEl('text', {
      x: String(box.x + px(2)),
      y: String(y + rowH / 2),
      'dominant-baseline': 'central',
      'font-size': String(px(big ? 3.5 : 2.5)),
      'font-weight': big ? 'bold' : 'normal',
      'font-family': 'system-ui, sans-serif',
    });
    text.textContent = fitText(
      left,
      (right !== undefined ? 0.6 : 1) * box.width - px(4),
      px(big ? 3.5 : 2.5),
    );
    g.append(text);
    if (right !== undefined) {
      const split = box.x + box.width * 0.6;
      g.append(
        svgEl('line', {
          x1: String(split),
          y1: String(y),
          x2: String(split),
          y2: String(y + rowH),
          ...line,
        }),
      );
      const t2 = svgEl('text', {
        x: String(split + px(2)),
        y: String(y + rowH / 2),
        'dominant-baseline': 'central',
        'font-size': String(px(2.5)),
        'font-family': 'system-ui, sans-serif',
      });
      t2.textContent = fitText(right, 0.4 * box.width - px(4), px(2.5));
      g.append(t2);
    }
  });
  return g;
}

/**
 * Draws one floor plan on a sheet at scale: the plan as drawn on screen (without editing aids),
 * dimension chains, north arrow and scale bar, inside a frame with a title block. The live document
 * is not touched: the plan is drawn from a copy on a hidden, off-screen container.
 */
export function exportPlanSvg(doc: H3xDocument, opts: ExportOptions): ExportResult {
  const floorId = opts.floorId ?? doc.activeFloorId;
  const source = doc.floorById(floorId);
  if (!source) throw new Error(`exportPlanSvg: no floor with id ${floorId}`);
  const size = paperSize(opts.paper, opts.orientation);
  const sheet = sheetLayout(size);
  const W = px(size.width);
  const H = px(size.height);
  const scalePx = px(1000 / opts.scale); // px per m
  if (!Number.isFinite(scalePx) || scalePx < MIN_SCALE || scalePx > MAX_SCALE) {
    throw new RangeError(
      `exportPlanSvg: scale 1:${opts.scale} is outside 1:${px(1000 / MAX_SCALE)}–1:${px(1000 / MIN_SCALE)}`,
    );
  }
  const chains = opts.chains ?? true;

  const copy = H3xDocument.fromProject(structuredClone(doc.project), {
    presets: opts.presets ?? doc.presets,
  });
  copy.setActiveFloor(floorId);

  const container = document.createElement('div');
  container.style.cssText = `position:absolute;left:-100000px;top:0;width:${W}px;height:${H}px;overflow:hidden`;
  Object.defineProperty(container, 'clientWidth', { configurable: true, value: W });
  Object.defineProperty(container, 'clientHeight', { configurable: true, value: H });
  document.body.appendChild(container);
  let plan: H3xPlan | undefined;
  try {
    plan = new H3xPlan(container, copy, {
      grid: false,
      tool: null,
      classPrefix: `h3x-sheet${++sheetCount}`,
      ...(opts.stairLabels ? { stairLabels: opts.stairLabels } : {}),
    });
    const b = contentBounds(copy.project, copy.floor, { scale: opts.scale, chains });
    const w = (b.max.x - b.min.x) * scalePx;
    const h = (b.max.y - b.min.y) * scalePx;
    const fitsIn = (r: { width: number; height: number }): boolean =>
      w <= r.width + 1e-6 && h <= r.height + 1e-6;
    // Above the title block (full width), else beside it (full height).
    const regions = [rectPx(sheet.area), rectPx(sheet.side)];
    const area = regions.find(fitsIn) ?? regions[0]!;
    const fits = fitsIn(area);
    const centre = { x: (b.min.x + b.max.x) / 2, y: (b.min.y + b.max.y) / 2 };
    const acx = area.x + area.width / 2;
    const acy = area.y + area.height / 2;
    plan.setView({
      scale: scalePx,
      cx: centre.x - (acx - W / 2) / scalePx,
      cy: centre.y + (acy - H / 2) / scalePx,
    });
    plan.setDimensionChains(chains);
    plan.setWallStyle(opts.wallStyle ?? 'hatch');
    const frame = rectPx(sheet.frame);
    plan.setDecorationInsets({
      top: frame.y,
      left: frame.x,
      right: W - frame.x - frame.width,
      bottom: H - area.y - area.height,
    });
    plan.setNorthArrow(opts.northArrow ?? true);
    plan.setScaleBar(opts.scaleBar ?? true);

    const out = plan.svg.cloneNode(true) as SVGSVGElement;
    const prefix = plan.svg.classList.item(0) ?? 'h3x-plan';
    stripEditing(out, prefix);
    if (!opts.images) out.querySelector(`.${prefix}-layer-images`)?.remove();
    out.setAttribute('width', `${size.width}mm`);
    out.setAttribute('height', `${size.height}mm`);
    out.setAttribute('viewBox', `0 0 ${W} ${H}`);
    out.removeAttribute('style');
    out.removeAttribute('tabindex');

    // Clip the drawing to the frame.
    const clipId = `${prefix}-sheet-clip`;
    const defs = out.querySelector('defs') ?? out.insertBefore(svgEl('defs'), out.firstChild);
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
    const drawing = svgEl('g', { 'clip-path': `url(#${clipId})` });
    for (const child of Array.from(out.children)) {
      if (child.tagName === 'style' || child.tagName === 'defs') continue;
      drawing.append(child);
    }
    const paperBg = svgEl('rect', {
      x: '0',
      y: '0',
      width: String(W),
      height: String(H),
      fill: '#fff',
    });
    out.append(paperBg, drawing);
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
        [t.project ?? copy.project.meta.name],
        [t.drawing ?? labels.drawing(source.level)],
        [`${labels.scale} 1:${opts.scale}`, t.date ? `${labels.date}: ${t.date}` : ''],
        [who, t.sheet ? `${labels.sheet}: ${t.sheet}` : ''],
      ]),
    );
    const svg = new XMLSerializer().serializeToString(out);
    return { svg, fits, widthMm: size.width, heightMm: size.height };
  } finally {
    plan?.dispose();
    container.remove();
  }
}
