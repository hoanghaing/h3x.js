import { Vector3, type BufferGeometry } from 'three';
import type { Floor, ItemRole, ItemSolid, Vec2 } from '../core';
import { toWorld } from './coords';
import { box, toGeometry } from './openingParts';
import { TriangleSink } from './triangulate';

/** The roles an item's meshes are split by, in mesh order (`h3x-item-<id>-<role>`). */
export const ITEM_ROLES: readonly ItemRole[] = [
  'wood',
  'fabric',
  'porcelain',
  'metal',
  'plastic',
  'light',
];

/** Sides of a cylinder solid. */
const SEGMENTS = 24;

/** A point of a solid's frame: `x` across its width, `y` across its depth, from its centre. */
function at(s: ItemSolid, x: number, y: number): Vec2 {
  const c = Math.cos(s.rotation);
  const n = Math.sin(s.rotation);
  return { x: s.centre.x + x * c - y * n, y: s.centre.y + x * n + y * c };
}

/** An upright elliptic cylinder fitting the solid's box, between two world heights. */
function cylinder(sink: TriangleSink, s: ItemSolid, y0: number, y1: number): void {
  const ring: Vec2[] = [];
  for (let i = 0; i < SEGMENTS; i++) {
    const t = (2 * Math.PI * i) / SEGMENTS;
    ring.push(at(s, (Math.cos(t) * s.w) / 2, (Math.sin(t) * s.d) / 2));
  }
  const c0 = toWorld(s.centre, y0);
  const c1 = toWorld(s.centre, y1);
  const up = new Vector3(0, 1, 0);
  const down = new Vector3(0, -1, 0);
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % SEGMENTS]!;
    const a0 = toWorld(a, y0);
    const b0 = toWorld(b, y0);
    const a1 = toWorld(a, y1);
    const b1 = toWorld(b, y1);
    sink.tri(c1, a1, b1, up);
    sink.tri(c0, a0, b0, down);
    // Outward: from the centre towards the edge's midpoint, in world axes (x, 0, -y).
    const mx = (a.x + b.x) / 2 - s.centre.x;
    const my = (a.y + b.y) / 2 - s.centre.y;
    const len = Math.hypot(mx, my) || 1;
    sink.quad(a0, b0, b1, a1, new Vector3(mx / len, 0, -my / len));
  });
}

/** The 3D geometry of an item's solids, one per role that has any, at the floor elevation. */
export function buildItemParts(
  floor: Readonly<Floor>,
  solids: readonly ItemSolid[],
): Partial<Record<ItemRole, BufferGeometry>> {
  const sinks = new Map<ItemRole, TriangleSink>();
  for (const s of solids) {
    let sink = sinks.get(s.role);
    if (!sink) sinks.set(s.role, (sink = new TriangleSink()));
    const y0 = floor.elevation + s.z0;
    const y1 = floor.elevation + s.z1;
    if (s.shape === 'cylinder') cylinder(sink, s, y0, y1);
    else {
      const w = s.w / 2;
      const d = s.d / 2;
      box(sink, [at(s, -w, -d), at(s, w, -d), at(s, w, d), at(s, -w, d)], y0, y1);
    }
  }
  const out: Partial<Record<ItemRole, BufferGeometry>> = {};
  for (const [role, sink] of sinks) if (sink.vertexCount > 0) out[role] = toGeometry(sink);
  return out;
}
