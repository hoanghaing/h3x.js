import type { Floor, GridAxis, Id, Vec2 } from '../core';
import { openingGeometry } from '../core';
import type { WallCorners } from '../shared/walls/joins';

export type ChainSide = 'bottom' | 'top' | 'left' | 'right';

/** One row of an exterior dimension chain. */
export interface ChainRow {
  side: ChainSide;
  /** 1: walls and openings, 2: axes, 3: overall (outward in that order). */
  row: 1 | 2 | 3;
  /** Sorted tick positions along the side (x for bottom / top, y for left / right). */
  ticks: number[];
  /** The bounding-box edge the row stands off from (y for bottom / top, x for left / right). */
  edge: number;
}

const TICK_TOL = 0.001;
const COS45 = Math.SQRT1_2;

const SIDES: Record<ChainSide, { along: 'x' | 'y'; out: Vec2 }> = {
  bottom: { along: 'x', out: { x: 0, y: -1 } },
  top: { along: 'x', out: { x: 0, y: 1 } },
  left: { along: 'y', out: { x: -1, y: 0 } },
  right: { along: 'y', out: { x: 1, y: 0 } },
};

function ticksOf(values: number[]): number[] {
  const out: number[] = [];
  for (const v of [...values].sort((a, b) => a - b)) {
    if (out.length === 0 || v - out[out.length - 1]! > TICK_TOL) out.push(v);
  }
  return out;
}

const dot = (p: Vec2, q: Vec2): number => p.x * q.x + p.y * q.y;

/**
 * Exterior dimension chains of a floor, on the four sides of its wall-outline bounding box:
 * row 1 the outer-face corners of the exterior walls facing that side (the outer face being the one
 * away from the centre of the bounding box) and the jambs of their
 * openings (left out when it would only repeat row 3), row 2 where axes cross the side (with two
 * or more), row 3 the overall extent.
 */
export function dimensionChains(
  floor: Readonly<Floor>,
  axes: Readonly<Record<Id, GridAxis>>,
  corners: Readonly<Record<Id, WallCorners>>,
): ChainRow[] {
  const outlines = Object.values(corners);
  if (outlines.length === 0) return [];
  const pts = outlines.flatMap((c) => [c.startLeft, c.startRight, c.endLeft, c.endRight]);
  const min = { x: Math.min(...pts.map((p) => p.x)), y: Math.min(...pts.map((p) => p.y)) };
  const max = { x: Math.max(...pts.map((p) => p.x)), y: Math.max(...pts.map((p) => p.y)) };

  const centre = { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2 };
  const rooms: Record<Id, number> = {};
  for (const r of Object.values(floor.rooms)) {
    for (const id of new Set(r.walls)) rooms[id] = (rooms[id] ?? 0) + 1;
  }

  const rows: ChainRow[] = [];
  for (const side of Object.keys(SIDES) as ChainSide[]) {
    const { along, out } = SIDES[side];
    const across = along === 'x' ? 'y' : 'x';
    const edge = dot(out, { x: 1, y: 1 }) > 0 ? max[across] : min[across];
    const overall = [min[along], max[along]];

    const row1: number[] = [...overall];
    for (const w of Object.values(floor.walls)) {
      const c = corners[w.id];
      const a = floor.nodes[w.a];
      const b = floor.nodes[w.b];
      if (!c || !a || !b || (rooms[w.id] ?? 0) >= 2) continue;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len === 0) continue;
      // The outer face is the one away from the centre of the floor.
      const left = { x: -(b.y - a.y) / len, y: (b.x - a.x) / len };
      const mid = { x: (a.x + b.x) / 2 - centre.x, y: (a.y + b.y) / 2 - centre.y };
      const outerLeft = dot(left, mid) >= 0;
      if ((outerLeft ? 1 : -1) * dot(left, out) < COS45) continue;
      const face = outerLeft ? [c.startLeft, c.endLeft] : [c.startRight, c.endRight];
      row1.push(...face.map((p) => p[along]));
      for (const o of Object.values(floor.openings)) {
        if (o.wall !== w.id) continue;
        const g = openingGeometry(floor as Floor, o);
        if (g) row1.push(...g.cut.map((p) => p[along]));
      }
    }
    const r1 = ticksOf(row1);
    if (r1.length > 2) rows.push({ side, row: 1, ticks: r1, edge });

    const row2: number[] = [];
    for (const x of Object.values(axes)) {
      const d = { x: x.b.x - x.a.x, y: x.b.y - x.a.y };
      const len = Math.hypot(d.x, d.y);
      if (len === 0 || Math.abs(d[along]) / len > COS45) continue;
      row2.push(x.a[along] + ((edge - x.a[across]) * d[along]) / d[across]);
    }
    const r2 = ticksOf(row2.filter(Number.isFinite));
    if (r2.length >= 2) rows.push({ side, row: 2, ticks: r2, edge });

    rows.push({ side, row: 3, ticks: ticksOf(overall), edge });
  }
  return rows;
}

/** Screen distance (px) of rows 1, 2 and 3 from the bounding box. */
const ROW_PX = [30, 54, 78] as const;
const TICK_PX = 4;
const CROSS_PX = 5;
const TEXT_PX = 8;

/** Draws `rows` into `g` (its children are replaced): one `<g data-h3x-chain>` per row. */
export function renderChains(
  g: SVGGElement,
  rows: readonly ChainRow[],
  view: { scale: number },
  prefix: string,
  make: {
    el: (tag: 'g' | 'path' | 'text', attrs?: Record<string, string>) => SVGElement;
    textTransform: (p: Vec2, angle: number) => string;
  },
): void {
  const px = 1 / view.scale;
  const kids: SVGElement[] = [];
  for (const r of rows) {
    const { along, out } = SIDES[r.side];
    const sign = along === 'x' ? out.y : out.x;
    const c = r.edge + sign * ROW_PX[r.row - 1]! * px;
    const at = (t: number, k = 0): Vec2 =>
      along === 'x' ? { x: t, y: c + k } : { x: c + k, y: t };
    const first = at(r.ticks[0]!);
    const last = at(r.ticks[r.ticks.length - 1]!);
    let d = `M${first.x},${first.y}L${last.x},${last.y}`;
    const tk = TICK_PX * px;
    const cr = CROSS_PX * px;
    for (const t of r.ticks) {
      const p = at(t);
      d += `M${p.x - tk},${p.y - tk}L${p.x + tk},${p.y + tk}`;
      const q0 = at(t, -cr);
      const q1 = at(t, cr);
      d += `M${q0.x},${q0.y}L${q1.x},${q1.y}`;
    }
    const row = make.el('g', {
      class: `${prefix}-chain`,
      'data-h3x-chain': `${r.side}-${r.row}`,
    });
    row.append(make.el('path', { d, 'vector-effect': 'non-scaling-stroke' }));
    for (let i = 1; i < r.ticks.length; i++) {
      const t0 = r.ticks[i - 1]!;
      const t1 = r.ticks[i]!;
      const text = make.el('text', {
        transform: make.textTransform(
          at((t0 + t1) / 2, sign * TEXT_PX * px),
          along === 'x' ? 0 : 90,
        ),
      });
      text.textContent = (t1 - t0).toFixed(2);
      row.append(text);
    }
    kids.push(row);
  }
  g.replaceChildren(...kids);
}
