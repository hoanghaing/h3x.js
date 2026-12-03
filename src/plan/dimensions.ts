import type { Dimension, Floor, Id, Vec2 } from '../core';
import { MIN_DIMENSION_LENGTH } from '../core/constants';
import { add, dot, leftNormal, normalize, scale, sub } from '../core/geometry/vec';
import type { Selection } from './types';
import type { View } from './view';

/** Pixel gap between the wall face and its dimension line. */
const DIMENSION_GAP_PX = 18;

const wallsAtNode = (floor: Floor, node: Id): Id[] =>
  Object.values(floor.walls)
    .filter((w) => w.a === node || w.b === node)
    .map((w) => w.id);

/** What decides which dimensions show; editing state is supplied by tools. */
export interface DimensionState {
  selection: Selection | null;
  draggingNode: Id | null;
  /** Exterior dimension chains are shown: the automatic exterior wall labels give way to them. */
  chains?: boolean;
}

/** Walls whose length label should currently be visible. */
export function wallsShowingDimensions(floor: Floor, state: DimensionState): Id[] {
  if (state.draggingNode) return wallsAtNode(floor, state.draggingNode);
  const sel = state.selection;
  if (sel?.kind === 'wall') return [sel.id];
  if (sel?.kind === 'node') return wallsAtNode(floor, sel.id);
  if (state.chains) return [];
  const count: Record<Id, number> = {};
  for (const room of Object.values(floor.rooms)) {
    for (const id of new Set(room.walls)) count[id] = (count[id] ?? 0) + 1;
  }
  return Object.keys(floor.walls).filter((id) => (count[id] ?? 0) < 2);
}

export function dimensionLabel(
  floor: Floor,
  wallId: Id,
  view: View,
): { text: string; at: Vec2; angle: number; line: [Vec2, Vec2] } {
  const wall = floor.walls[wallId];
  const a = wall && floor.nodes[wall.a];
  const b = wall && floor.nodes[wall.b];
  if (!wall || !a || !b) {
    const z = { x: 0, y: 0 };
    return { text: '0.00', at: z, angle: 0, line: [z, z] };
  }
  const nodes = Object.values(floor.nodes);
  const centroid = {
    x: nodes.reduce((s, n) => s + n.x, 0) / nodes.length,
    y: nodes.reduce((s, n) => s + n.y, 0) / nodes.length,
  };
  const delta = sub(b, a);
  const d = normalize(delta);
  const mid = scale(add(a, b), 0.5);
  const n = leftNormal(d);
  const sign = dot(n, sub(mid, centroid)) >= 0 ? 1 : -1;
  const off = scale(n, sign * (wall.thickness / 2 + DIMENSION_GAP_PX / view.scale));
  const line: [Vec2, Vec2] = [add(a, off), add(b, off)];
  let angle = (Math.atan2(delta.y, delta.x) * 180) / Math.PI;
  if (angle > 90) angle -= 180;
  else if (angle <= -90) angle += 180;
  return {
    text: Math.hypot(delta.x, delta.y).toFixed(2),
    at: add(mid, off),
    angle,
    line,
  };
}

/** Screen gap (px) between a measured point and its extension line, and the overshoot past the dimension line. */
const EXT_GAP_PX = 2;
const EXT_OVER_PX = 3;
/** Half length (px) of the 45° tick at each end of a dimension line. */
const TICK_PX = 4;
/** Distance (px) of the length text from the dimension line. */
const TEXT_GAP_PX = 8;

export interface ManualDimensionShape {
  /** The dimension line, parallel to a-b at the offset. */
  line: [Vec2, Vec2];
  /** Path of the dimension line and its ticks. */
  path: string;
  /** Path of the two extension lines ('' when the offset is 0). */
  ext: string;
  text: string;
  at: Vec2;
  angle: number;
}

const seg = (p: Vec2, q: Vec2): string => `M${p.x},${p.y}L${q.x},${q.y}`;

/** How a manual dimension is drawn at `view`'s scale. */
export function manualDimensionShape(d: Dimension, view: View): ManualDimensionShape {
  const delta = sub(d.b, d.a);
  if (Math.hypot(delta.x, delta.y) < MIN_DIMENSION_LENGTH) {
    // Its ends met (anchors moved together): nothing to draw until they part again.
    const p = { x: d.a.x, y: d.a.y };
    return { line: [p, p], path: '', ext: '', text: '', at: p, angle: 0 };
  }
  const dir = normalize(delta);
  const n = leftNormal(dir);
  const off = scale(n, d.offset);
  const line: [Vec2, Vec2] = [add(d.a, off), add(d.b, off)];
  const px = 1 / view.scale;
  const sign = d.offset >= 0 ? 1 : -1;
  const tick = scale(normalize(add(dir, n)), TICK_PX * px);
  const ticks = line.map((p) => seg(sub(p, tick), add(p, tick))).join('');
  let ext = '';
  if (Math.abs(d.offset) > EXT_GAP_PX * px) {
    const from = scale(n, sign * EXT_GAP_PX * px);
    const over = scale(n, sign * EXT_OVER_PX * px);
    ext = seg(add(d.a, from), add(line[0], over)) + seg(add(d.b, from), add(line[1], over));
  }
  let angle = (Math.atan2(delta.y, delta.x) * 180) / Math.PI;
  if (angle > 90) angle -= 180;
  else if (angle <= -90) angle += 180;
  return {
    line,
    path: seg(line[0], line[1]) + ticks,
    ext,
    text: Math.hypot(delta.x, delta.y).toFixed(2),
    at: add(scale(add(line[0], line[1]), 0.5), scale(n, sign * TEXT_GAP_PX * px)),
    angle,
  };
}
