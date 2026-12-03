import { stairBay, type Floor, type Project, type Vec2 } from '../../core';

export type PaperName = 'A4' | 'A3' | 'A2' | 'A1';
export type Paper = PaperName | { width: number; height: number };
export interface SizeMm {
  width: number;
  height: number;
}
export interface RectMm {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** ISO A sizes (mm), landscape. */
const PAPERS: Record<PaperName, SizeMm> = {
  A4: { width: 297, height: 210 },
  A3: { width: 420, height: 297 },
  A2: { width: 594, height: 420 },
  A1: { width: 841, height: 594 },
};

/** Sheet margins (mm): a wider left edge for binding. */
export const MARGIN_MM = { left: 20, top: 10, right: 10, bottom: 10 } as const;
/** Title block size (mm), in the bottom-right corner of the frame. */
export const TITLE_MM = { width: 120, height: 32 } as const;
/** Drawing millimetres per SVG unit (1 px of the plan's screen styling = 0.25 mm). */
export const MM_PER_PX = 0.25;
/** Paper space (mm) kept around the content for the dimension chain rows. */
const CHAIN_MM = 24;
/** Paper space (mm) for axis bubbles beyond their ends and level mark labels. */
const LABEL_MM = 12;

export function paperSize(
  paper: Paper,
  orientation: 'landscape' | 'portrait' = 'landscape',
): SizeMm {
  const p = typeof paper === 'string' ? PAPERS[paper] : paper;
  const long = Math.max(p.width, p.height);
  const short = Math.min(p.width, p.height);
  return orientation === 'landscape'
    ? { width: long, height: short }
    : { width: short, height: long };
}

export interface SheetLayout {
  frame: RectMm;
  title: RectMm;
  /** Where the drawing goes: the frame above the title block. */
  area: RectMm;
  /** The other place it may go: the frame beside (left of) the title block. */
  side: RectMm;
}

export function sheetLayout(size: SizeMm): SheetLayout {
  const frame = {
    x: MARGIN_MM.left,
    y: MARGIN_MM.top,
    width: size.width - MARGIN_MM.left - MARGIN_MM.right,
    height: size.height - MARGIN_MM.top - MARGIN_MM.bottom,
  };
  const title = {
    x: frame.x + frame.width - TITLE_MM.width,
    y: frame.y + frame.height - TITLE_MM.height,
    width: TITLE_MM.width,
    height: TITLE_MM.height,
  };
  return {
    frame,
    title,
    area: { ...frame, height: frame.height - TITLE_MM.height },
    side: { ...frame, width: frame.width - TITLE_MM.width },
  };
}

/** Plan-space bounds of what a sheet shows of `floor`, with room for labels and (optionally) chain rows. */
export function contentBounds(
  project: Readonly<Project>,
  floor: Readonly<Floor>,
  opts: { scale: number; chains: boolean },
): { min: Vec2; max: Vec2 } {
  const pts: Vec2[] = [...Object.values(floor.nodes)];
  for (const p of project.site?.points ?? []) pts.push(p);
  for (const x of Object.values(project.axes ?? {})) pts.push(x.a, x.b);
  for (const d of Object.values(floor.dimensions)) pts.push(d.a, d.b);
  for (const m of Object.values(floor.levelMarks)) pts.push(m);
  for (const c of Object.values(floor.columns)) {
    const r = Math.max(c.width, c.depth ?? c.width) / 2;
    pts.push({ x: c.x - r, y: c.y - r }, { x: c.x + r, y: c.y + r });
  }
  for (const it of Object.values(floor.items)) if (it.mount === 'floor') pts.push(it);
  for (const s of Object.values(floor.stairs)) pts.push(...stairBay(s));
  for (const r of Object.values(floor.roofs)) {
    const o = Math.max(r.overhang ?? 0, 0);
    for (const p of r.points ?? [])
      pts.push({ x: p.x - o, y: p.y - o }, { x: p.x + o, y: p.y + o });
  }
  for (const t of Object.values(floor.texts)) {
    const lines = t.text.split('\n');
    const w = Math.max(...lines.map((l) => l.length)) * t.size * 0.6;
    const a = (t.rotation * Math.PI) / 180;
    const at = (u: number, v: number): Vec2 => ({
      x: t.x + u * Math.cos(a) - v * Math.sin(a),
      y: t.y + u * Math.sin(a) + v * Math.cos(a),
    });
    const top = t.size;
    const bottom = -(lines.length - 1) * t.size - 0.2 * t.size;
    pts.push(at(0, bottom), at(w, bottom), at(w, top), at(0, top));
  }
  if (pts.length === 0) return { min: { x: -1, y: -1 }, max: { x: 1, y: 1 } };
  const m = (mm: number): number => (mm * opts.scale) / 1000;
  const pad = m(LABEL_MM) + (opts.chains ? m(CHAIN_MM) : 0);
  const min = {
    x: Math.min(...pts.map((p) => p.x)) - pad,
    y: Math.min(...pts.map((p) => p.y)) - pad,
  };
  const max = {
    x: Math.max(...pts.map((p) => p.x)) + pad,
    y: Math.max(...pts.map((p) => p.y)) + pad,
  };
  return { min, max };
}

/** Pixel size of a PNG of a `widthMm` × `heightMm` sheet at `dpi`. */
export function pngSize(widthMm: number, heightMm: number, dpi: number): SizeMm {
  return { width: Math.round((widthMm / 25.4) * dpi), height: Math.round((heightMm / 25.4) * dpi) };
}
