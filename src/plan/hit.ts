import type {
  Floor,
  GridAxis,
  Hinge,
  Id,
  PresetResolver,
  Room,
  RoofGeometry,
  Site,
  Vec2,
} from '../core';
import { H3xValidationError, openingHit, roomShape, stairOutline } from '../core';
import { GEOM_TOL } from '../core/constants';
import { closestPointOnSegment } from '../core/geometry/segment';
import { pointInPolygon } from '../core/geometry/polygon';
import type { Junction, WallCorners } from '../shared/walls/joins';
import { openingShape, type OpeningShape } from './openings';
import { roofHit } from './roofs';
import { axisBubbles } from './render';
import { manualDimensionShape } from './dimensions';
import { imageHit, levelMarkHit, textHit } from './annotations';
import { AXIS_BUBBLE_PX } from './style';
import { columnShape, inRoomShape, itemFootprint, wallOutline } from './shapes';
import type { PlanKind, Rect, ScreenPoint } from './types';
import { planToScreen, screenToPlan, type View } from './view';

export type HitTarget =
  | { kind: PlanKind; id: Id }
  /** The length label of a wall (typing a length). */
  | { kind: 'wallLength'; id: Id }
  /** The label bubble at end `end` of an axis. */
  | { kind: 'axisEnd'; id: Id; end: 'a' | 'b' }
  /** A jamb handle of the selected opening. */
  | { kind: 'openingHandle'; id: Id; end: Hinge }
  /** A clear-distance label of the selected opening. */
  | { kind: 'openingDistance'; id: Id; end: Hinge }
  /** An end handle of the selected resizable item. */
  | { kind: 'itemHandle'; id: Id; end: ItemEnd }
  | null;

/** An end of an item along its width: `start` at its -x (a wall item's wall-start side). */
export type ItemEnd = 'start' | 'end';

/** The end handles of the selected resizable item (plan). */
export interface ItemEditHits {
  id: Id;
  handles: ReadonlyArray<{ end: ItemEnd; at: Vec2 }>;
}

/** The edit aids of the selected opening: jamb handles (plan) and distance labels (screen px). */
export interface OpeningEditHits {
  id: Id;
  handles: ReadonlyArray<{ end: Hinge; at: Vec2 }>;
  labels: ReadonlyArray<{ end: Hinge; rect: Rect }>;
}

export interface HitScene {
  floor: Floor;
  view: View;
  corners: Record<Id, WallCorners>;
  /** The junction fills drawn between wall ends, by node id: they hit a wall of that node. */
  junctions?: Readonly<Record<Id, Junction>>;
  /** Dimension label rectangles in screen px, keyed by wall id. */
  dimensions: Array<{ wallId: Id; rect: Rect }>;
  presets?: PresetResolver;
  site?: Readonly<Site>;
  axes?: Readonly<Record<Id, GridAxis>>;
  /** Rise of `floor`'s stairs to the floor above (`stairRise`); NaN / absent: stairs hit on their bay. */
  stairRise?: number;
  /** false: roofs are hidden and never hit (default true). */
  roofsVisible?: boolean;
  /** Roof geometry cached at render time by roof id; missing entries are computed. */
  roofGeometry?: ReadonlyMap<Id, RoofGeometry>;
  /** Opening shapes cached at render time by opening id; missing entries are computed. */
  openingShapes?: ReadonlyMap<Id, OpeningShape>;
  /** The selected image: picked before the rooms over it. */
  selectedImage?: Id;
  /** Handles and labels of the selected opening; they are drawn on top and hit first. */
  openingEdit?: OpeningEditHits | null;
  /** End handles of the selected resizable item; drawn on top and hit first. */
  itemEdit?: ItemEditHits | null;
}

const NODE_TOLERANCE_PX = 8;
/** Reach (px) of an opening's jamb handle. */
export const OPENING_HANDLE_PX = 8;
const WALL_TOLERANCE_PX = 4;
/** Reach (px) around the centre of a manual dimension's length text. */
const DIMENSION_TEXT_REACH_PX = 12;

export function hitTest(scene: HitScene, s: ScreenPoint): HitTarget {
  const { floor, view } = scene;
  const p = screenToPlan(view, s);

  const itemEdit = scene.itemEdit;
  if (itemEdit) {
    let best = OPENING_HANDLE_PX;
    let end: ItemEnd | undefined;
    for (const h of itemEdit.handles) {
      const q = planToScreen(view, h.at);
      const d = Math.hypot(q.x - s.x, q.y - s.y);
      if (d <= best) {
        end = h.end;
        best = d;
      }
    }
    if (end) return { kind: 'itemHandle', id: itemEdit.id, end };
  }

  const edit = scene.openingEdit;
  if (edit) {
    let end: Hinge | undefined;
    let best = OPENING_HANDLE_PX;
    for (const h of edit.handles) {
      const q = planToScreen(view, h.at);
      const d = Math.hypot(q.x - s.x, q.y - s.y);
      if (d <= best) {
        end = h.end;
        best = d;
      }
    }
    if (end) return { kind: 'openingHandle', id: edit.id, end };
    for (const { end, rect: r } of edit.labels) {
      if (s.x >= r.x && s.x <= r.x + r.width && s.y >= r.y && s.y <= r.y + r.height) {
        return { kind: 'openingDistance', id: edit.id, end };
      }
    }
  }

  let nearestNode: Id | undefined;
  let nearestNodeDist = NODE_TOLERANCE_PX;
  for (const node of Object.values(floor.nodes)) {
    const q = planToScreen(view, node);
    const d = Math.hypot(q.x - s.x, q.y - s.y);
    if (d <= nearestNodeDist) {
      nearestNode = node.id;
      nearestNodeDist = d;
    }
  }
  if (nearestNode !== undefined) return { kind: 'node', id: nearestNode };

  for (const c of Object.values(floor.columns)) {
    const shape = columnShape(c);
    const inside =
      shape.kind === 'circle'
        ? Math.hypot(p.x - shape.cx, p.y - shape.cy) <= shape.r
        : pointInPolygon(p, shape.points);
    if (inside) return { kind: 'column', id: c.id };
  }

  for (const d of scene.dimensions) {
    const r = d.rect;
    if (s.x >= r.x && s.x <= r.x + r.width && s.y >= r.y && s.y <= r.y + r.height) {
      return { kind: 'wallLength', id: d.wallId };
    }
  }

  for (const m of Object.values(floor.levelMarks ?? {})) {
    if (levelMarkHit(m, p, view)) return { kind: 'levelMark', id: m.id };
  }
  for (const t of Object.values(floor.texts ?? {})) {
    if (textHit(t, p, WALL_TOLERANCE_PX / view.scale)) return { kind: 'text', id: t.id };
  }
  for (const d of Object.values(floor.dimensions ?? {})) {
    const shape = manualDimensionShape(d, view);
    if (!shape.path) continue; // drawn as nothing while its ends meet
    const cp = closestPointOnSegment(p, shape.line[0], shape.line[1]).point;
    const nearLine = Math.hypot(cp.x - p.x, cp.y - p.y) * view.scale <= WALL_TOLERANCE_PX;
    const nearText =
      Math.hypot(shape.at.x - p.x, shape.at.y - p.y) * view.scale <= DIMENSION_TEXT_REACH_PX;
    // Extension lines, on their half next to the dimension line (the other half reaches the
    // measured points, often on walls).
    const nearExt = [
      [d.a, shape.line[0]],
      [d.b, shape.line[1]],
    ].some(([from, to]) => {
      const mid = { x: (from!.x + to!.x) / 2, y: (from!.y + to!.y) / 2 };
      const q = closestPointOnSegment(p, mid, to!).point;
      return Math.hypot(q.x - p.x, q.y - p.y) * view.scale <= WALL_TOLERANCE_PX;
    });
    if (nearLine || nearText || nearExt) return { kind: 'dimension', id: d.id };
  }

  const axes = Object.values(scene.axes ?? {});

  const openings = Object.values(floor.openings).map((o) => ({
    id: o.id,
    ...(scene.openingShapes?.get(o.id) ?? openingShape(floor, o)),
  }));
  // An opening wholly beyond its wall is picked on the box drawn for it.
  const openingWithin = (reach: number): Id | undefined =>
    openings.find(({ geometry, stray }) =>
      stray ? pointInPolygon(p, stray) : geometry && openingHit(geometry, p, reach),
    )?.id;
  // What is drawn under the pointer comes before any pick aid: an opening's cut, panel or line,
  // then a wall body or junction fill, and only then the reach around a leaf.
  const onOpening = openingWithin(GEOM_TOL);
  if (onOpening !== undefined) return { kind: 'opening', id: onOpening };

  for (const w of Object.values(floor.walls)) {
    const c = scene.corners[w.id];
    if (c && pointInPolygon(p, wallOutline(c))) return { kind: 'wall', id: w.id };
  }
  for (const [node, j] of Object.entries(scene.junctions ?? {})) {
    if (!pointInPolygon(p, j.points)) continue;
    const id = nearestWallAt(floor, node, p);
    if (id !== undefined) return { kind: 'wall', id };
  }
  const nearLeaf = openingWithin(WALL_TOLERANCE_PX / view.scale);
  if (nearLeaf !== undefined) return { kind: 'opening', id: nearLeaf };
  // Pick aid for walls drawn thinner than 2 × WALL_TOLERANCE_PX: within that distance of the
  // centre line. For a wall drawn wider this band lies inside its outline, so it adds nothing.
  let nearestWall: Id | undefined;
  let nearestWallDist = WALL_TOLERANCE_PX / view.scale;
  for (const w of Object.values(floor.walls)) {
    const a = floor.nodes[w.a];
    const b = floor.nodes[w.b];
    if (!a || !b) continue;
    const cp = closestPointOnSegment(p, a, b).point;
    const d = Math.hypot(cp.x - p.x, cp.y - p.y);
    if (d <= nearestWallDist) {
      nearestWall = w.id;
      nearestWallDist = d;
    }
  }
  if (nearestWall !== undefined) return { kind: 'wall', id: nearestWall };

  // Axis bubbles come after what they may lie on (openings, walls).
  for (const x of axes) {
    const [pa, pb] = axisBubbles(x, view);
    for (const [end, c] of [
      ['a', pa],
      ['b', pb],
    ] as const) {
      if (Math.hypot(c.x - p.x, c.y - p.y) * view.scale <= AXIS_BUBBLE_PX) {
        return { kind: 'axisEnd', id: x.id, end };
      }
    }
  }

  // Topmost first (drawn last), and a covering (a rug) only where nothing stands on it.
  const items = Object.values(floor.items).reverse();
  const covering = (it: (typeof items)[number]): boolean =>
    scene.presets?.(it.preset)?.layer === 'covering';
  for (const item of [...items.filter((it) => !covering(it)), ...items.filter(covering)]) {
    const fp = itemFootprint(item, floor, scene.presets);
    if (fp && pointInPolygon(p, fp)) return { kind: 'item', id: item.id };
  }

  const rise = scene.stairRise ?? NaN;
  for (const stair of Object.values(floor.stairs)) {
    if (pointInPolygon(p, stairOutline(stair, rise))) return { kind: 'stair', id: stair.id };
  }

  if (scene.roofsVisible !== false) {
    const roofReach = WALL_TOLERANCE_PX / view.scale;
    for (const roof of Object.values(floor.roofs)) {
      if (roofHit(roof, floor, p, roofReach, scene.roofGeometry?.get(roof.id)))
        return { kind: 'roof', id: roof.id };
    }
  }

  for (const x of axes) {
    const cp = closestPointOnSegment(p, x.a, x.b).point;
    if (Math.hypot(cp.x - p.x, cp.y - p.y) * view.scale <= WALL_TOLERANCE_PX) {
      return { kind: 'axis', id: x.id };
    }
  }

  // The selected image is picked before the rooms over it (so it can be dragged there).
  const chosen = scene.selectedImage ? floor.images?.[scene.selectedImage] : undefined;
  if (chosen && !chosen.locked && imageHit(chosen, p)) return { kind: 'image', id: chosen.id };

  for (const room of Object.values(floor.rooms)) {
    const shape = closedRoomShape(floor, room);
    if (shape && inRoomShape(p, shape)) return { kind: 'room', id: room.id };
  }

  const pts = scene.site?.points ?? [];
  const reach = WALL_TOLERANCE_PX / view.scale;
  for (let i = 0; i < pts.length; i++) {
    const cp = closestPointOnSegment(p, pts[i]!, pts[(i + 1) % pts.length]!).point;
    if (Math.hypot(cp.x - p.x, cp.y - p.y) <= reach) return { kind: 'site', id: 'site' };
  }

  // Reference images are picked last, where nothing else is, and never when locked.
  const images = Object.values(floor.images ?? {}).filter((im) => !im.locked);
  for (let i = images.length - 1; i >= 0; i--) {
    if (imageHit(images[i]!, p)) return { kind: 'image', id: images[i]!.id };
  }

  return null;
}

/** Of the walls meeting at `node`, the one whose centre line is nearest `p`. */
function nearestWallAt(floor: Floor, node: Id, p: Vec2): Id | undefined {
  let best: Id | undefined;
  let bestDist = Infinity;
  for (const w of Object.values(floor.walls)) {
    if (w.a !== node && w.b !== node) continue;
    const a = floor.nodes[w.a];
    const b = floor.nodes[w.b];
    if (!a || !b) continue;
    const c = closestPointOnSegment(p, a, b).point;
    const d = Math.hypot(c.x - p.x, c.y - p.y);
    if (d < bestDist) {
      best = w.id;
      bestDist = d;
    }
  }
  return best;
}

/** The room whose drawn (inner) outline contains `p`, if any. */
export function roomAt(floor: Floor, p: Vec2): Room | undefined {
  for (const room of Object.values(floor.rooms)) {
    const shape = closedRoomShape(floor, room);
    if (shape && inRoomShape(p, shape)) return room;
  }
  return undefined;
}

/** The room's drawn (inner) outline and holes, or undefined for a room that does not close (tolerated on load). */
function closedRoomShape(floor: Floor, room: Room): ReturnType<typeof roomShape> | undefined {
  try {
    return roomShape(floor, room, 'inner');
  } catch (e) {
    if (e instanceof H3xValidationError) return undefined;
    throw e;
  }
}
