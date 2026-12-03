import { MIN_DIMENSION_LENGTH } from '../constants';
import type { EntityChange } from '../document/changes';
import type { DimEnd, Floor, GridAxis, Id, Project, Vec2 } from '../types';

/** Where the infinite lines through two axes cross, or null when they are (nearly) parallel. */
export function axisCrossing(s: GridAxis | undefined, t: GridAxis | undefined): Vec2 | null {
  if (!s || !t) return null;
  const r = { x: s.b.x - s.a.x, y: s.b.y - s.a.y };
  const q = { x: t.b.x - t.a.x, y: t.b.y - t.a.y };
  const den = r.x * q.y - r.y * q.x;
  const size = Math.hypot(r.x, r.y) * Math.hypot(q.x, q.y);
  if (size === 0 || Math.abs(den) <= 1e-9 * size) return null;
  const u = ((t.a.x - s.a.x) * q.y - (t.a.y - s.a.y) * q.x) / den;
  return { x: s.a.x + u * r.x, y: s.a.y + u * r.y };
}

/**
 * The end as its anchor puts it now: a node's position or the crossing of two axes. An anchor
 * that no longer resolves (removed node or axis, parallel axes) is dropped and the end keeps its
 * last coordinates.
 */
export function followEnd(project: Readonly<Project>, floor: Readonly<Floor>, e: DimEnd): DimEnd {
  if (e.node !== undefined) {
    const n = floor.nodes[e.node];
    return n ? { x: n.x, y: n.y, node: e.node } : { x: e.x, y: e.y };
  }
  if (e.axes) {
    const p = axisCrossing(project.axes?.[e.axes[0]], project.axes?.[e.axes[1]]);
    return p ? { x: p.x, y: p.y, axes: [e.axes[0], e.axes[1]] } : { x: e.x, y: e.y };
  }
  return { x: e.x, y: e.y };
}

const sameEnd = (p: DimEnd, q: DimEnd): boolean =>
  p.x === q.x &&
  p.y === q.y &&
  p.node === q.node &&
  p.axes?.[0] === q.axes?.[0] &&
  p.axes?.[1] === q.axes?.[1];

/**
 * Re-syncs anchored dimension ends after `changes` (already applied to `project`): only when
 * they touch nodes (on that floor) or axes (every floor). Returns the dimension changes.
 */
export function followDimensions(
  project: Readonly<Project>,
  changes: readonly EntityChange[],
): EntityChange[] {
  const nodeFloors = new Set<Id | undefined>();
  let axes = false;
  for (const c of changes) {
    if (c.kind === 'node') nodeFloors.add(c.floorId);
    else if (c.kind === 'axis') axes = true;
  }
  if (!axes && nodeFloors.size === 0) return [];
  const out: EntityChange[] = [];
  for (const floor of project.floors) {
    if (!axes && !nodeFloors.has(floor.id)) continue;
    for (const d of Object.values(floor.dimensions)) {
      const a = followEnd(project, floor, d.a);
      const b = followEnd(project, floor, d.b);
      if (sameEnd(a, d.a) && sameEnd(b, d.b)) continue;
      if (Math.hypot(b.x - a.x, b.y - a.y) < MIN_DIMENSION_LENGTH) {
        // Its ends met (e.g. an anchor moved onto the other end): it measures nothing any more.
        out.push({
          kind: 'dimension',
          id: d.id,
          floorId: floor.id,
          before: structuredClone(d),
          after: null,
        });
        continue;
      }
      out.push({
        kind: 'dimension',
        id: d.id,
        floorId: floor.id,
        before: structuredClone(d),
        after: { ...structuredClone(d), a, b },
      });
    }
  }
  return out;
}
