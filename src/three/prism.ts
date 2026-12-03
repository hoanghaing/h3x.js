import { BufferGeometry, Float32BufferAttribute, Vector3 } from 'three';
import type { Vec2 } from '../core';
import { toWorld } from './coords';
import type { TriangleSink } from './triangulate';

const EPS = 1e-9;

/**
 * A prism over a plan quad between two world heights: 12 triangles wound outward. `always`
 * emits it even when flat (the pick of an empty cut stays a valid, if empty, target).
 */
export function box(
  sink: TriangleSink,
  quad: Vec2[],
  y0: number,
  y1: number,
  always = false,
): void {
  let area = 0;
  quad.forEach((a, i) => {
    const b = quad[(i + 1) % quad.length]!;
    area += a.x * b.y - b.x * a.y;
  });
  if (!always && !(Math.abs(area) > EPS * EPS)) return;
  const ring = area < 0 ? [...quad].reverse() : quad;
  const bot = ring.map((p) => toWorld(p, y0));
  const top = ring.map((p) => toWorld(p, y1));
  const [b0, b1, b2, b3] = bot as [Vector3, Vector3, Vector3, Vector3];
  const [t0, t1, t2, t3] = top as [Vector3, Vector3, Vector3, Vector3];
  sink.quad(t0, t1, t2, t3, new Vector3(0, 1, 0));
  sink.quad(b0, b1, b2, b3, new Vector3(0, -1, 0));
  ring.forEach((a, i) => {
    const j = (i + 1) % ring.length;
    const b = ring[j]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    // The right of a→b in a counter-clockwise plan ring, in world axes (x, 0, -y).
    const out = new Vector3((b.y - a.y) / len, 0, (b.x - a.x) / len);
    sink.quad(bot[i]!, bot[j]!, top[j]!, top[i]!, out);
  });
}

export function toGeometry(sink: TriangleSink): BufferGeometry {
  const geom = new BufferGeometry();
  geom.setAttribute('position', new Float32BufferAttribute(sink.positions, 3));
  geom.setAttribute('normal', new Float32BufferAttribute(sink.normals, 3));
  return geom;
}
