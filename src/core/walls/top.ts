import { GEOM_TOL } from '../constants';
import type { Vec2 } from '../types';

/** A raised wall top: height above the floor at an axis distance, and the profile breaks. */
export interface WallTop {
  at: (x: number) => number;
  breaks: number[];
}

/**
 * The wall top under a gable profile `(axis distance, absolute height)`: the profile clamped to
 * its own range, never below the wall height `h`. Null when the profile never rises above h.
 */
export function wallTop(profile: Vec2[] | null, h: number, elevation: number): WallTop | null {
  if (!profile || profile.length === 0) return null;
  const pts = [...profile].sort((p, q) => p.x - q.x);
  if (pts.every((p) => p.y - elevation <= h + GEOM_TOL)) return null;
  const first = pts[0]!;
  const last = pts[pts.length - 1]!;
  const raw = (x: number): number => {
    if (x <= first.x) return first.y;
    if (x >= last.x) return last.y;
    for (let i = 0; i + 1 < pts.length; i++) {
      const p = pts[i]!;
      const q = pts[i + 1]!;
      if (x > q.x) continue;
      // Vertical steps (equal x): take the higher side.
      if (q.x - p.x <= 1e-12) return Math.max(p.y, q.y);
      return p.y + ((q.y - p.y) * (x - p.x)) / (q.x - p.x);
    }
    return last.y;
  };
  const at = (x: number): number => Math.max(h, raw(x) - elevation);
  // Where the profile crosses the wall height the clamped top bends too.
  const breaks = pts.map((p) => p.x);
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]!.y - elevation - h;
    const b = pts[i + 1]!.y - elevation - h;
    if (a * b < 0) breaks.push(pts[i]!.x + ((pts[i + 1]!.x - pts[i]!.x) * a) / (a - b));
  }
  breaks.sort((p, q) => p - q);
  return { at, breaks: breaks.filter((x, i) => i === 0 || x - breaks[i - 1]! > GEOM_TOL) };
}
