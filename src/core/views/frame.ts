import { leftNormal, normalize, sub } from '../geometry/vec';
import type { ProjectMeta, Vec2 } from '../types';

export type Facing = 'north' | 'south' | 'east' | 'west';

/**
 * What an elevation shows: the facade that faces a compass direction (from the project north),
 * or the building seen from the left side of a plan line `a -> b`, looking across it.
 */
export type ElevationView = { facing: Facing } | { line: [Vec2, Vec2] };

/** Unit plan vectors: the viewing direction and the viewer's right (+u on the drawing). */
export interface ViewFrame {
  look: Vec2;
  right: Vec2;
}

/** Turns `v` by `deg` degrees counter-clockwise. */
function turn(v: Vec2, deg: number): Vec2 {
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  // Snapped so the compass directions come out exact (cos 90° is not 0 in floating point).
  const snap = (n: number): number => Math.round(n * 1e12) / 1e12 + 0;
  return { x: snap(v.x * c - v.y * s), y: snap(v.x * s + v.y * c) };
}

const FACING_TURN: Record<Facing, number> = { north: 0, west: 90, south: 180, east: -90 };

export function viewFrame(meta: ProjectMeta, view: ElevationView): ViewFrame {
  let look: Vec2;
  if ('facing' in view) {
    const normal = turn({ x: 0, y: 1 }, (meta.north ?? 0) + FACING_TURN[view.facing]);
    look = { x: -normal.x, y: -normal.y };
  } else {
    const [a, b] = view.line;
    const d = sub(b, a);
    if (Math.hypot(d.x, d.y) < 1e-9) throw new RangeError('elevation: the view line has no length');
    const n = leftNormal(normalize(d));
    look = { x: -n.x, y: -n.y };
  }
  return { look, right: { x: look.y, y: -look.x } };
}

/** A point in plan metres at absolute height `z`, in the view: u right, v up, depth away. */
export function toView(f: ViewFrame, p: Vec2, z: number): { u: number; v: number; depth: number } {
  return {
    u: p.x * f.right.x + p.y * f.right.y,
    v: z,
    depth: p.x * f.look.x + p.y * f.look.y,
  };
}
