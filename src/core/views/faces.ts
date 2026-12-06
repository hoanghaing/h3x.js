import { GEOM_TOL } from '../constants';
import { floorOutline } from '../floors/outline';
import { dot, leftNormal, normalize, sub } from '../geometry/vec';
import { openingCut } from '../openings/geometry';
import { itemSolids } from '../items/solids';
import { gableProfile, roofGeometry, type Vec3 } from '../roofs/geometry';
import { layoutStair } from '../stairs/layout';
import type { Floor, Id, PresetResolver, Project, Vec2 } from '../types';
import { stairRise } from '../validate/stairs';
import { computeJoins } from '../walls/joins';
import { wallTop } from '../walls/top';
import { openingLines } from './openingLines';

export type ElevationKind =
  | 'wall'
  | 'slab'
  | 'column'
  | 'roof'
  | 'parapet'
  | 'post'
  | 'opening'
  | 'stair'
  | 'item'
  | 'ground';

/**
 * A planar face of the model: plan x / y and absolute height z. Vertical faces are wound so
 * their normal (Newell) points outward. `edges` are detail lines drawn on the face; `over` is
 * the index (in the same list) of a face this one must be drawn after.
 */
export interface Face3 {
  kind: ElevationKind;
  id?: Id;
  floorId: Id;
  pts: Vec3[];
  edges?: [Vec3, Vec3][];
  over?: number;
}

/** Sides of a round solid drawn as a polygon. */
const ROUND_SIDES = 16;
/** How far an opening face stands in front of its wall face, metres (draw order tie-break). */
const OPENING_HAIR = 1e-4;

const v3 = (p: Vec2, z: number): Vec3 => ({ x: p.x, y: p.y, z });

/**
 * A vertical quad on the plan segment p -> q from z0 up to `top` (one height, or a height per
 * plan point), its outward normal on the right of p -> q. `mid` adds top points between q and p.
 */
function vquad(p: Vec2, q: Vec2, z0: number, top: (pt: Vec2) => number, mid: Vec2[] = []): Vec3[] {
  return [v3(p, z0), v3(q, z0), v3(q, top(q)), ...mid.map((m) => v3(m, top(m))), v3(p, top(p))];
}

/** The side faces of a vertical prism over a CCW plan outline. */
function prism(outline: Vec2[], z0: number, z1: number): Vec3[][] {
  return outline.map((p, i) => vquad(p, outline[(i + 1) % outline.length]!, z0, () => z1));
}

function rectangle(c: Vec2, w: number, d: number, rotation: number): Vec2[] {
  const cs = Math.cos(rotation);
  const sn = Math.sin(rotation);
  return [
    [-w / 2, -d / 2],
    [w / 2, -d / 2],
    [w / 2, d / 2],
    [-w / 2, d / 2],
  ].map(([x, y]) => ({ x: c.x + x! * cs - y! * sn, y: c.y + x! * sn + y! * cs }));
}

function ellipse(c: Vec2, w: number, d: number, rotation: number): Vec2[] {
  const cs = Math.cos(rotation);
  const sn = Math.sin(rotation);
  return Array.from({ length: ROUND_SIDES }, (_, i) => {
    const t = (2 * Math.PI * i) / ROUND_SIDES;
    const x = (w / 2) * Math.cos(t);
    const y = (d / 2) * Math.sin(t);
    return { x: c.x + x * cs - y * sn, y: c.y + x * sn + y * cs };
  });
}

/** Faces whose normal is closer to horizontal than this (|n.z|, unit normal) are vertical. */
const VERTICAL = 1e-6;

/**
 * The visible surfaces of a roof `thickness` thick over its underside faces (as `roofGeometry`
 * gives them): each sloped or flat face raised by `thickness / cos(pitch)`, and a vertical band
 * under every edge not shared with another face (eaves, rakes, gable tops, hole sides). Vertical
 * faces (gable patches) are left to the walls.
 */
function roofSlab(polys: Vec3[][], thickness: number): Vec3[][] {
  const pieces: { poly: Vec3[]; d: number }[] = [];
  for (const raw of polys) {
    if (raw.length < 3) continue;
    let nx = 0;
    let ny = 0;
    let nz = 0;
    raw.forEach((p, i) => {
      const q = raw[(i + 1) % raw.length]!;
      nx += (p.y - q.y) * (p.z + q.z);
      ny += (p.z - q.z) * (p.x + q.x);
      nz += (p.x - q.x) * (p.y + q.y);
    });
    const len = Math.hypot(nx, ny, nz);
    if (len === 0 || Math.abs(nz) / len <= VERTICAL) continue;
    // CCW from above, so the right of each edge is outward.
    const poly = nz < 0 ? [...raw].reverse() : raw;
    pieces.push({ poly, d: thickness / (Math.abs(nz) / len) });
  }
  const key = (p: Vec3): string => `${p.x.toFixed(5)},${p.y.toFixed(5)}`;
  const edgeKey = (a: Vec3, b: Vec3): string => [key(a), key(b)].sort().join('|');
  const uses = new Map<string, number>();
  for (const { poly } of pieces) {
    poly.forEach((a, i) => {
      const k = edgeKey(a, poly[(i + 1) % poly.length]!);
      uses.set(k, (uses.get(k) ?? 0) + 1);
    });
  }
  const out: Vec3[][] = [];
  for (const { poly, d } of pieces) {
    const up = (p: Vec3): Vec3 => ({ x: p.x, y: p.y, z: p.z + d });
    out.push(poly.map(up));
    poly.forEach((a, i) => {
      const b = poly[(i + 1) % poly.length]!;
      if (uses.get(edgeKey(a, b))! > 1 || Math.hypot(b.x - a.x, b.y - a.y) < GEOM_TOL) return;
      out.push([a, b, up(b), up(a)]);
    });
  }
  return out;
}

/**
 * A round solid (an ellipse `w` × `d` turned by `rotation`, from z0 to z1): its silhouette seen
 * along `look`, a rectangle facing the viewer through its nearest point, or a prism without one.
 */
function round(
  c: Vec2,
  w: number,
  d: number,
  rotation: number,
  z0: number,
  z1: number,
  look: Vec2 | undefined,
): Vec3[][] {
  if (!look) return prism(ellipse(c, w, d, rotation), z0, z1);
  const right = { x: look.y, y: -look.x };
  // Half extents of the ellipse along a unit direction.
  const extent = (v: Vec2): number => {
    const a = v.x * Math.cos(rotation) + v.y * Math.sin(rotation);
    const b = -v.x * Math.sin(rotation) + v.y * Math.cos(rotation);
    return Math.hypot((w / 2) * a, (d / 2) * b);
  };
  const half = extent(right);
  const near = extent(look);
  const m = { x: c.x - look.x * near, y: c.y - look.y * near };
  const p = { x: m.x + right.x * half, y: m.y + right.y * half };
  const q = { x: m.x - right.x * half, y: m.y - right.y * half };
  // Outward normal (right of q -> p) is -look: toward the viewer.
  return [vquad(q, p, z0, () => z1)];
}

function degree(floor: Floor, nodeId: Id): number {
  let n = 0;
  for (const w of Object.values(floor.walls)) if (w.a === nodeId || w.b === nodeId) n++;
  return n;
}

/** Wall faces of one floor; returns the index of each wall's left and right face in `out`. */
function wallFaces(floor: Floor, out: Face3[]): Map<Id, { left?: number; right?: number }> {
  const at = new Map<Id, { left?: number; right?: number }>();
  const { corners } = computeJoins(floor);
  const elev = floor.elevation;
  for (const wall of Object.values(floor.walls)) {
    const c = corners[wall.id];
    const a = floor.nodes[wall.a];
    const b = floor.nodes[wall.b];
    if (!c || !a || !b) continue;
    const dir = normalize(sub(b, a));
    const along = (p: Vec2): number => dot(sub(p, a), dir);
    const top = wallTop(gableProfile(floor, wall.id), wall.height, elev);
    const hAt = (p: Vec2): number => elev + (top ? top.at(along(p)) : wall.height);
    /** Profile breaks strictly between p and q, as plan points ordered from q to p. */
    const mid = (p: Vec2, q: Vec2): Vec2[] => {
      if (!top) return [];
      const sp = along(p);
      const sq = along(q);
      const lo = Math.min(sp, sq) + GEOM_TOL;
      const hi = Math.max(sp, sq) - GEOM_TOL;
      const xs = top.breaks.filter((x) => x > lo && x < hi);
      xs.sort((x, y) => (sq < sp ? x - y : y - x));
      return xs.map((x) => {
        const t = (x - sp) / (sq - sp);
        return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t };
      });
    };
    const face = (p: Vec2, q: Vec2): Face3 => ({
      kind: 'wall',
      id: wall.id,
      floorId: floor.id,
      pts: vquad(p, q, elev, hAt, mid(p, q)),
    });
    const slot: { left?: number; right?: number } = {};
    if (dot(sub(c.endLeft, c.startLeft), dir) > GEOM_TOL) {
      slot.left = out.push(face(c.endLeft, c.startLeft)) - 1;
    }
    if (dot(sub(c.endRight, c.startRight), dir) > GEOM_TOL) {
      slot.right = out.push(face(c.startRight, c.endRight)) - 1;
    }
    at.set(wall.id, slot);
    const n = leftNormal(dir);
    for (const o of Object.values(floor.openings)) {
      if (o.wall !== wall.id) continue;
      const cut = openingCut(o, a, dir, wall.height, c);
      const w = cut.x1 - cut.x0;
      const h = cut.z1 - cut.z0;
      if (w <= GEOM_TOL || h <= GEOM_TOL) continue;
      const lines = openingLines(o, w, h);
      for (const side of ['left', 'right'] as const) {
        const index = slot[side];
        if (index === undefined) continue;
        const off = (side === 'left' ? 1 : -1) * (wall.thickness / 2 + OPENING_HAIR);
        const at3 = (s: number, z: number): Vec3 => ({
          x: a.x + dir.x * (cut.x0 + s) + n.x * off,
          y: a.y + dir.y * (cut.x0 + s) + n.y * off,
          z: elev + cut.z0 + z,
        });
        // Wound like its wall face: the left face runs b -> a, the right face a -> b.
        const pts =
          side === 'left'
            ? [at3(w, 0), at3(0, 0), at3(0, h), at3(w, h)]
            : [at3(0, 0), at3(w, 0), at3(w, h), at3(0, h)];
        out.push({
          kind: 'opening',
          id: o.id,
          floorId: floor.id,
          pts,
          edges: lines.map(([p, q]) => [at3(p[0], p[1]), at3(q[0], q[1])]),
          over: index,
        });
      }
    }
    if (degree(floor, wall.a) === 1) out.push(face(c.startLeft, c.startRight));
    if (degree(floor, wall.b) === 1) out.push(face(c.endRight, c.endLeft));
  }
  return at;
}

function floorFaces(
  project: Project,
  floor: Floor,
  presets: PresetResolver,
  out: Face3[],
  look: Vec2 | undefined,
): void {
  const elev = floor.elevation;
  const add = (kind: ElevationKind, pts: Vec3[], id?: Id): void => {
    out.push({ kind, floorId: floor.id, pts, ...(id === undefined ? {} : { id }) });
  };

  wallFaces(floor, out);

  if (floor.slabThickness > 0) {
    for (const ring of floorOutline(floor)) {
      for (const pts of prism(ring.points, elev - floor.slabThickness, elev)) add('slab', pts);
    }
  }

  for (const col of Object.values(floor.columns)) {
    const z1 = elev + (col.height ?? floor.wallHeight);
    const sides =
      col.shape === 'round'
        ? round(col, col.width, col.width, 0, elev, z1, look)
        : prism(rectangle(col, col.width, col.depth ?? col.width, col.rotation), elev, z1);
    for (const pts of sides) add('column', pts, col.id);
  }

  for (const item of Object.values(floor.items)) {
    for (const s of itemSolids(item, floor, presets)) {
      const z0 = elev + s.z0;
      const z1 = elev + s.z1;
      const sides =
        s.shape === 'cylinder'
          ? round(s.centre, s.w, s.d, s.rotation, z0, z1, look)
          : prism(rectangle(s.centre, s.w, s.d, s.rotation), z0, z1);
      for (const pts of sides) add('item', pts, item.id);
    }
  }

  const above = project.floors.find((f) => f.level === floor.level + 1);
  for (const stair of Object.values(floor.stairs)) {
    const layout = layoutStair(stair, stairRise(floor, above));
    if (!layout.ok) continue;
    for (const piece of [...layout.steps, ...layout.landings]) {
      const z0 = elev + Math.max(0, piece.top - layout.riserHeight);
      for (const pts of prism(piece.outline, z0, elev + piece.top)) add('stair', pts, stair.id);
    }
  }

  for (const roof of Object.values(floor.roofs)) {
    for (const body of roofGeometry(roof, floor).bodies) {
      for (const pts of roofSlab(
        body.faces.map((f) => f.polygon),
        roof.thickness,
      )) {
        add('roof', pts, roof.id);
      }
      for (const p of body.parapets) {
        add(
          'parapet',
          vquad(p.a, p.b, p.bottom, () => p.top),
          roof.id,
        );
        add(
          'parapet',
          vquad(p.b, p.a, p.bottom, () => p.top),
          roof.id,
        );
      }
      const size = roof.postSize ?? 0.1;
      for (const post of body.posts) {
        for (const pts of prism(rectangle(post, size, size, 0), post.bottom, post.top)) {
          add('post', pts, roof.id);
        }
      }
    }
  }
}

/**
 * Every planar face of the model that an elevation may show (horizontal faces excluded). With a
 * viewing direction `look`, round columns and cylinders are their silhouette: one rectangle
 * facing the viewer; without it, a 16-sided prism.
 */
export function modelFaces(project: Project, presets: PresetResolver, look?: Vec2): Face3[] {
  const out: Face3[] = [];
  for (const floor of project.floors) floorFaces(project, floor, presets, out, look);
  return out;
}
