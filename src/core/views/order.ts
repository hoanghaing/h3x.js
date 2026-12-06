import { signedArea } from '../geometry/polygon';
import type { Vec3 } from '../roofs/geometry';
import type { Id, Vec2 } from '../types';
import type { ElevationKind, Face3 } from './faces';
import { toView, type ViewFrame } from './frame';

/**
 * A face as an elevation draws it: `polygon` in drawing metres (x = u to the viewer's right,
 * y = v, the absolute height), `depth` its nearest distance from the viewer plane.
 */
export interface ElevationFace {
  kind: ElevationKind;
  id?: Id;
  floorId: Id;
  polygon: Vec2[];
  depth: number;
  /** Per polygon edge (i to i + 1): false where it is a joint with a face in the same plane. */
  outline: boolean[];
  edges: [Vec2, Vec2][];
}

/** Projected area (m²) under which a face is dropped (edge-on or degenerate). */
const MIN_AREA = 1e-6;
/** Depth difference (m) under which two faces do not order each other. */
const DEPTH_TOL = 1e-6;
/** Distance (m) from a polygon's boundary inside which a point is not strictly inside. */
const EDGE_TOL = 1e-7;

interface Projected {
  face: Face3;
  poly: Vec2[];
  depths: number[];
  mean: number;
  box: [number, number, number, number];
  /** depth = c0 + cu·u + cv·v on the face's plane. */
  plane: [number, number, number];
}

/**
 * Per face, whether each edge is drawn: not where it is shared with another face of the same
 * kind in the same plane (a wall split in segments, slab bands along several walls). Slab edges
 * against walls stay, so floor lines show on the facade.
 */
function outlines(faces: Face3[]): boolean[][] {
  const r = (n: number): string => (Math.round(n * 1e5) / 1e5 + 0).toFixed(5);
  const pt = (p: Vec3): string => `${r(p.x)},${r(p.y)},${r(p.z)}`;
  const keys = faces.map((f) => {
    const n = normal(f.pts);
    const len = Math.hypot(n.x, n.y, n.z) || 1;
    const u = { x: n.x / len, y: n.y / len, z: n.z / len };
    const p = f.pts[0]!;
    const plane = `${f.kind}|${r(u.x)},${r(u.y)},${r(u.z)}|${r(u.x * p.x + u.y * p.y + u.z * p.z)}`;
    return f.pts.map((a, i) => {
      const [x, y] = [pt(a), pt(f.pts[(i + 1) % f.pts.length]!)].sort();
      return `${plane}|${x}|${y}`;
    });
  });
  const count = new Map<string, number>();
  faces.forEach((f, i) => {
    if (f.kind === 'opening') return;
    for (const k of new Set(keys[i])) count.set(k, (count.get(k) ?? 0) + 1);
  });
  return keys.map((ks, i) => ks.map((k) => faces[i]!.kind === 'opening' || count.get(k) === 1));
}

/** Newell normal of a planar polygon. */
function normal(pts: Vec3[]): Vec3 {
  const n = { x: 0, y: 0, z: 0 };
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length]!;
    n.x += (p.y - q.y) * (p.z + q.z);
    n.y += (p.z - q.z) * (p.x + q.x);
    n.z += (p.x - q.x) * (p.y + q.y);
  });
  return n;
}

function segDistance(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
}

/** Inside and not on the boundary. */
function strictlyInside(p: Vec2, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (segDistance(p, a, b) <= EDGE_TOL) return false;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

function crossing(a: Vec2, b: Vec2, c: Vec2, d: Vec2): Vec2 | null {
  const r = { x: b.x - a.x, y: b.y - a.y };
  const s = { x: d.x - c.x, y: d.y - c.y };
  const den = r.x * s.y - r.y * s.x;
  if (Math.abs(den) < 1e-15) return null;
  const t = ((c.x - a.x) * s.y - (c.y - a.y) * s.x) / den;
  const u = ((c.x - a.x) * r.y - (c.y - a.y) * r.x) / den;
  if (t <= 0 || t >= 1 || u <= 0 || u >= 1) return null;
  return { x: a.x + r.x * t, y: a.y + r.y * t };
}

/** A point strictly inside both polygons, or null when they only touch or do not overlap. */
function overlapPoint(a: Vec2[], b: Vec2[]): Vec2 | null {
  const cands: Vec2[] = [];
  for (const p of a) if (strictlyInside(p, b)) cands.push(p);
  for (const p of b) if (strictlyInside(p, a)) cands.push(p);
  a.forEach((p, i) => {
    const q = a[(i + 1) % a.length]!;
    b.forEach((r, j) => {
      const x = crossing(p, q, r, b[(j + 1) % b.length]!);
      if (x) cands.push(x);
    });
  });
  if (cands.length === 0) return null;
  const mid = {
    x: cands.reduce((s, p) => s + p.x, 0) / cands.length,
    y: cands.reduce((s, p) => s + p.y, 0) / cands.length,
  };
  const inBoth = (p: Vec2): boolean => strictlyInside(p, a) && strictlyInside(p, b);
  if (inBoth(mid)) return mid;
  for (const p of cands) {
    for (const t of [0.01, 0.1, 0.5]) {
      const q = { x: p.x + (mid.x - p.x) * t, y: p.y + (mid.y - p.y) * t };
      if (inBoth(q)) return q;
    }
  }
  return null;
}

function project(face: Face3, frame: ViewFrame): Projected | null {
  const n = normal(face.pts);
  const nd = n.x * frame.look.x + n.y * frame.look.y;
  const len = Math.hypot(n.x, n.y, n.z);
  if (len === 0 || nd >= -1e-9 * len) return null;
  const vs = face.pts.map((p) => toView(frame, p, p.z));
  const poly = vs.map((p) => ({ x: p.u, y: p.v }));
  if (Math.abs(signedArea(poly)) < MIN_AREA) return null;
  const depths = vs.map((p) => p.depth);
  const nu = n.x * frame.right.x + n.y * frame.right.y;
  const p0 = vs[0]!;
  // nu·u + nz·v + nd·depth = k on the plane.
  const k = nu * p0.u + n.z * p0.v + nd * p0.depth;
  const xs = poly.map((p) => p.x);
  const ys = poly.map((p) => p.y);
  return {
    face,
    poly,
    depths,
    mean: depths.reduce((s, d) => s + d, 0) / depths.length,
    box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
    plane: [k / nd, -nu / nd, -n.z / nd],
  };
}

const depthAt = (p: Projected, q: Vec2): number => p.plane[0] + p.plane[1] * q.x + p.plane[2] * q.y;

/**
 * Culls the faces turned away from the viewer, projects the rest and orders them back to
 * front: for each pair overlapping on the drawing, the one farther at a shared point is drawn
 * first; an opening is drawn after its wall face. A cycle is broken by drawing the farthest
 * remaining face (mean depth) next.
 */
export function projectFaces(faces: Face3[], frame: ViewFrame): ElevationFace[] {
  const proj = faces.map((f) => project(f, frame));
  const drawn = outlines(faces);
  // An opening shows only with its wall face.
  faces.forEach((f, i) => {
    if (f.over !== undefined && !proj[f.over]) proj[i] = null;
  });
  const keep = proj.flatMap((p, i) => (p ? [{ p, i }] : []));
  const slot = new Map(keep.map((k, j) => [k.i, j]));
  const n = keep.length;
  const after: number[][] = Array.from({ length: n }, () => []);
  const before = new Array<number>(n).fill(0);
  const link = (far: number, near: number): void => {
    after[far]!.push(near);
    before[near]!++;
  };

  for (let i = 0; i < n; i++) {
    const a = keep[i]!.p;
    const ownWall = a.face.over;
    if (ownWall !== undefined) {
      const w = slot.get(ownWall);
      if (w !== undefined) link(w, i);
    }
    for (let j = i + 1; j < n; j++) {
      const b = keep[j]!.p;
      if (a.face.over === keep[j]!.i || b.face.over === keep[i]!.i) continue;
      if (a.box[0] >= b.box[2] || b.box[0] >= a.box[2]) continue;
      if (a.box[1] >= b.box[3] || b.box[1] >= a.box[3]) continue;
      const q = overlapPoint(a.poly, b.poly);
      if (!q) continue;
      const da = depthAt(a, q);
      const db = depthAt(b, q);
      if (Math.abs(da - db) <= DEPTH_TOL) continue;
      if (da > db) link(i, j);
      else link(j, i);
    }
  }

  const done = new Array<boolean>(n).fill(false);
  const order: number[] = [];
  for (let step = 0; step < n; step++) {
    let pick = -1;
    let forced = -1;
    for (let i = 0; i < n; i++) {
      if (done[i]) continue;
      const m = keep[i]!.p.mean;
      if (before[i] === 0 && (pick < 0 || m > keep[pick]!.p.mean)) pick = i;
      if (forced < 0 || m > keep[forced]!.p.mean) forced = i;
    }
    const next = pick >= 0 ? pick : forced;
    done[next] = true;
    order.push(next);
    for (const k of after[next]!) before[k]!--;
  }

  return order.map((i) => {
    const { face, poly, depths } = keep[i]!.p;
    const flat = (p: Vec3): Vec2 => {
      const v = toView(frame, p, p.z);
      return { x: v.u, y: v.v };
    };
    return {
      kind: face.kind,
      ...(face.id === undefined ? {} : { id: face.id }),
      floorId: face.floorId,
      polygon: poly,
      depth: Math.min(...depths),
      outline: drawn[keep[i]!.i]!,
      edges: (face.edges ?? []).map(([p, q]) => [flat(p), flat(q)] as [Vec2, Vec2]),
    };
  });
}
