import { Group, Mesh, type BufferGeometry, type Object3D } from 'three';
import {
  itemBox,
  itemSolids,
  layoutStair,
  openingGeometry,
  stairRise,
  type Floor,
  type Id,
  type Item,
  type ItemRole,
  type PresetResolver,
  type OpeningGeometry,
  type Vec2,
} from '../core';
import { buildRoof, gableProfileFrom, type RoofGeometry, type Vec3 } from '../core/roofs/geometry';
import { buildColumnGeometry } from './columns';
import { buildFloorGeometry } from './floors';
import type { MaterialLibrary } from './materials';
import { ITEM_ROLES, buildItemParts } from './itemParts';
import { fitModel } from './models';
import { buildOpeningParts, type OpeningParts } from './openingParts';
import { toWorld } from './coords';
import { buildRoofParts } from './roofs';
import { buildSlabGeometry } from './slab';
import { buildHandrailGeometry, buildStairGeometry } from './stairs';
import { buildJoinGeometry } from './walls/joinGeometry';
import { computeJoins } from './walls/joins';
import { buildWallGeometry } from './walls/wallGeometry';

/**
 * userData.h3xKind of the meshes an H3xScene creates. Every mesh also carries
 * `userData.h3xId` (entity id, unique only within its floor) and `userData.h3xFloorId`.
 */
export type H3xKind =
  'wall' | 'room' | 'join' | 'column' | 'slab' | 'stair' | 'roof' | 'opening' | 'item';

/** The meshes of an opening, in this order; `h3x-opening-<id>-<part>`. */
export const OPENING_PARTS = ['frame', 'leaf', 'glass', 'pick'] as const;
export type OpeningPart = (typeof OPENING_PARTS)[number];

/** What a floor's geometry needs from its neighbours. */
export interface FloorContext {
  /** The floor above (stairs climb to it; none: stairs are not drawn). */
  above?: Readonly<Floor>;
  /** Plan polygons cut out of the slab and room floors (the stair bays of the floor below). */
  openings?: Vec2[][];
  /** Resolves item presets (sizes and symbols); without it items are not drawn. */
  presets?: PresetResolver;
  /** What a preset's model reference loads (`resolveAssetUrl`); without it no models. */
  assetUrl?: (ref: string | undefined) => string | undefined;
  /** Loaded models by URL: the model, undefined while loading (starts it) or the error. */
  models?: { get(url: string): Object3D | Error | undefined };
}

interface Built {
  geom: BufferGeometry;
  material: Mesh['material'];
}

/** The meshes of one item, per role, and the key of the solids they were built from. */
interface ItemView {
  key: string;
  meshes: Map<ItemRole, Mesh>;
  /** The fitted copy of the preset's model, drawn instead of the meshes once loaded. */
  model?: Group;
}

/** Detaches a fitted model copy; its geometry and materials belong to the model cache. */
function dropModel(view: ItemView): void {
  view.model?.removeFromParent();
  delete view.model;
}

/** The meshes of one opening and the geometry they were built from. */
interface OpeningView {
  key: string;
  meshes: Map<OpeningPart, Mesh>;
}

/**
 * The meshes of one floor, under one Group (`h3x-floor-<id>`, at the origin: geometry
 * already bakes in the floor elevation). Internal to H3xScene.
 */
export class FloorView {
  readonly group = new Group();
  private readonly wallsGroup = new Group();
  private readonly floorsGroup = new Group();
  private readonly joinsGroup = new Group();
  private readonly columnsGroup = new Group();
  private readonly stairsGroup = new Group();
  /** Roof bodies, frames and posts; hidden as a whole by `roofsVisible`. */
  private readonly roofsGroup = new Group();
  private readonly openingsGroup = new Group();
  private readonly itemsGroup = new Group();
  readonly wallMeshes = new Map<Id, Mesh>();
  readonly floorMeshes = new Map<Id, Mesh>();
  private readonly joinMeshes = new Map<Id, Mesh>();
  readonly columnMeshes = new Map<Id, Mesh>();
  private readonly slabMeshes = new Map<Id, Mesh>();
  /** Main stair mass per stair id; the handrail is a separate mesh (same userData). */
  readonly stairMeshes = new Map<Id, Mesh>();
  private readonly railMeshes = new Map<Id, Mesh>();
  /** Roof body per roof id (`h3x-roof-<id>`); frame and posts are separate meshes. */
  readonly roofMeshes = new Map<Id, Mesh>();
  readonly roofFrameMeshes = new Map<Id, Mesh>();
  readonly roofPostMeshes = new Map<Id, Mesh>();
  readonly openings = new Map<Id, OpeningView>();
  readonly items = new Map<Id, ItemView>();

  constructor(
    readonly floorId: Id,
    private readonly materials: MaterialLibrary,
  ) {
    this.group.name = 'h3x-floor-' + floorId;
    this.group.userData = { h3xFloorId: floorId };
    this.wallsGroup.name = 'h3x-walls';
    this.floorsGroup.name = 'h3x-floors';
    this.joinsGroup.name = 'h3x-joins';
    this.columnsGroup.name = 'h3x-columns';
    this.stairsGroup.name = 'h3x-stairs';
    this.roofsGroup.name = 'h3x-roofs';
    this.openingsGroup.name = 'h3x-openings';
    this.itemsGroup.name = 'h3x-items';
    this.group.add(
      this.wallsGroup,
      this.floorsGroup,
      this.joinsGroup,
      this.columnsGroup,
      this.stairsGroup,
      this.roofsGroup,
      this.openingsGroup,
      this.itemsGroup,
    );
  }

  get roofsVisible(): boolean {
    return this.roofsGroup.visible;
  }

  set roofsVisible(v: boolean) {
    this.roofsGroup.visible = v;
  }

  get slabMesh(): Mesh | undefined {
    return this.slabMeshes.get(this.floorId);
  }

  /**
   * Rebuilds this floor's geometry. Meshes keep their identity per id: geometry is
   * swapped (old one disposed) and materials are updated in place; meshes are only
   * created or removed when ids appear or disappear.
   */
  rebuild(floor: Readonly<Floor>, ctx: FloorContext = {}): void {
    const f = floor as Floor;
    const openings = ctx.openings ?? [];
    const { corners, junctions, risers } = computeJoins(f);

    // Each roof is built once: its bodies feed the roof meshes, its gable faces the walls.
    const built = new Map<Id, RoofGeometry>();
    const gables: Vec3[][] = [];
    for (const roof of Object.values(f.roofs)) {
      try {
        const b = buildRoof(roof, f);
        built.set(roof.id, b.geometry);
        if (roof.kind === 'pitched') gables.push(...b.gables);
      } catch {
        // buildRoofParts draws nothing for this roof; its walls keep their height
      }
    }
    const walls = new Map<Id, Built>();
    for (const wall of Object.values(f.walls)) {
      const wallCorners = corners[wall.id];
      if (!wallCorners) continue;
      walls.set(wall.id, {
        geom: buildWallGeometry(f, wall.id, wallCorners, profileOf(f, wall.id, gables)),
        material: [
          this.materials.wall(wall.finishLeft),
          this.materials.wall(wall.finishRight),
          this.materials.trim(),
        ],
      });
    }
    const floors = new Map<Id, Built>();
    for (const room of Object.values(f.rooms)) {
      const geom = buildFloorGeometry(f, room, openings);
      if (geom) floors.set(room.id, { geom, material: this.materials.floor(room.floorFinish) });
    }
    const joins = new Map<Id, Built>();
    for (const nodeId of new Set([...Object.keys(junctions), ...Object.keys(risers)])) {
      joins.set(nodeId, {
        geom: buildJoinGeometry(junctions[nodeId], f.elevation, risers[nodeId]),
        material: this.materials.trim(),
      });
    }
    const columns = new Map<Id, Built>();
    for (const column of Object.values(f.columns)) {
      columns.set(column.id, {
        geom: buildColumnGeometry(f, column),
        material: this.materials.wall(),
      });
    }
    const slabs = new Map<Id, Built>();
    const slab = buildSlabGeometry(f, openings);
    if (slab) slabs.set(this.floorId, { geom: slab, material: this.materials.trim() });
    const stairs = new Map<Id, Built>();
    const rails = new Map<Id, Built>();
    const rise = stairRise(f, ctx.above as Floor | undefined);
    for (const stair of Object.values(f.stairs)) {
      const layout = layoutStair(stair, rise);
      if (!layout.ok) continue; // no floor above / does not fit: no stair mesh
      stairs.set(stair.id, {
        geom: buildStairGeometry(layout, f),
        material: this.materials.wall(),
      });
      const rail = buildHandrailGeometry(layout, f);
      if (rail) rails.set(stair.id, { geom: rail, material: this.materials.trim() });
    }
    const roofs = new Map<Id, Built>();
    const frames = new Map<Id, Built>();
    const posts = new Map<Id, Built>();
    for (const roof of Object.values(f.roofs)) {
      const geo = built.get(roof.id);
      if (!geo) continue;
      const parts = buildRoofParts(roof, f, geo);
      if (parts.body)
        roofs.set(roof.id, { geom: parts.body, material: this.materials.roof(roof.material) });
      if (parts.frame) frames.set(roof.id, { geom: parts.frame, material: this.materials.steel() });
      if (parts.posts) posts.set(roof.id, { geom: parts.posts, material: this.materials.steel() });
    }

    sync(this.wallMeshes, this.wallsGroup, 'wall', this.floorId, walls);
    sync(this.floorMeshes, this.floorsGroup, 'room', this.floorId, floors);
    sync(this.joinMeshes, this.joinsGroup, 'join', this.floorId, joins);
    sync(this.columnMeshes, this.columnsGroup, 'column', this.floorId, columns);
    sync(this.slabMeshes, this.group, 'slab', this.floorId, slabs);
    sync(this.stairMeshes, this.stairsGroup, 'stair', this.floorId, stairs);
    sync(this.railMeshes, this.stairsGroup, 'stair', this.floorId, rails);
    if (this.slabMesh) this.slabMesh.name = 'h3x-slab';
    for (const m of this.stairMeshes.values()) m.name = 'h3x-stair';
    for (const m of this.railMeshes.values()) m.name = 'h3x-handrail';
    sync(this.roofMeshes, this.roofsGroup, 'roof', this.floorId, roofs);
    sync(this.roofFrameMeshes, this.roofsGroup, 'roof', this.floorId, frames);
    sync(this.roofPostMeshes, this.roofsGroup, 'roof', this.floorId, posts);
    for (const [id, m] of this.roofMeshes) {
      m.name = 'h3x-roof-' + id;
      // Translucent roofs neither cast shadows nor hide what is under them.
      const mat = m.material as { transparent?: boolean };
      m.castShadow = !mat.transparent;
    }
    for (const [id, m] of this.roofFrameMeshes) m.name = 'h3x-roof-' + id + '-frame';
    for (const [id, m] of this.roofPostMeshes) m.name = 'h3x-roof-' + id + '-posts';
    this.syncOpenings(f);
    this.syncItems(f, ctx);
  }

  /** The meshes of an opening in `OPENING_PARTS` order; empty when it is not drawn. */
  openingMeshes(id: Id): Mesh[] {
    const view = this.openings.get(id);
    if (!view) return [];
    return OPENING_PARTS.flatMap((part) => {
      const mesh = view.meshes.get(part);
      return mesh ? [mesh] : [];
    });
  }

  /**
   * Rebuilds the parts of the openings whose geometry (or the floor elevation) changed since
   * the last rebuild; the others keep their buffers.
   */
  private syncOpenings(f: Floor): void {
    const seen = new Set<Id>();
    for (const o of Object.values(f.openings)) {
      const g = openingGeometry(f, o);
      if (!g) continue;
      seen.add(o.id);
      const key = openingKey(f.elevation, g);
      let view = this.openings.get(o.id);
      if (view?.key === key) continue;
      if (!view) {
        view = { key, meshes: new Map() };
        this.openings.set(o.id, view);
      }
      view.key = key;
      const parts = buildOpeningParts(f, g);
      for (const part of OPENING_PARTS) {
        const geom = parts[part as keyof OpeningParts];
        const mesh = view.meshes.get(part);
        if (!geom) {
          if (mesh) {
            mesh.geometry.dispose();
            mesh.removeFromParent();
            view.meshes.delete(part);
          }
          continue;
        }
        if (mesh) {
          const old = mesh.geometry;
          mesh.geometry = geom;
          old.dispose();
          continue;
        }
        const created = new Mesh(geom, this.openingMaterial(part));
        // Glass lets light through; the pick is never drawn.
        created.castShadow = part === 'frame' || part === 'leaf';
        created.receiveShadow = part !== 'pick';
        created.name = 'h3x-opening-' + o.id + '-' + part;
        created.userData = { h3xKind: 'opening', h3xId: o.id, h3xFloorId: this.floorId };
        this.openingsGroup.add(created);
        view.meshes.set(part, created);
      }
    }
    for (const [id, view] of this.openings) {
      if (seen.has(id)) continue;
      disposeAll(view.meshes);
      this.openings.delete(id);
    }
  }

  /** The meshes of an item in `ITEM_ROLES` order; empty when it is not drawn. */
  itemMeshes(id: Id): Mesh[] {
    const view = this.items.get(id);
    if (!view) return [];
    if (view.model) {
      const meshes: Mesh[] = [];
      view.model.traverse((o) => o instanceof Mesh && meshes.push(o));
      return meshes;
    }
    return ITEM_ROLES.flatMap((r) => view.meshes.get(r) ?? []);
  }

  /**
   * Draws `item` from its preset's model when it is loaded (procedural meshes removed); false
   * when it has none, it is still loading or failed, so the procedural meshes are drawn.
   */
  private syncItemModel(f: Floor, item: Item, ctx: FloorContext, presets: PresetResolver): boolean {
    const info = presets(item.preset);
    const url = ctx.assetUrl?.(info?.assets?.model);
    const template = url !== undefined ? ctx.models?.get(url) : undefined;
    const box = itemBox(item, f, presets);
    if (!template || template instanceof Error || !box) return false;
    const fit = info?.assets?.fit ?? 'stretch';
    const key = `model|${url}|${fit}|${f.elevation}|${JSON.stringify(box)}`;
    let view = this.items.get(item.id);
    if (view?.key === key) return true;
    if (!view) {
      view = { key, meshes: new Map() };
      this.items.set(item.id, view);
    }
    view.key = key;
    disposeAll(view.meshes);
    dropModel(view);
    const model = fitModel(template, { w: box.w, d: box.d, h: box.z1 - box.z0 }, fit);
    model.position.copy(toWorld(box.centre, f.elevation + box.z0));
    // glTF front (+Z) turned to the item's front: plan (x, y) is world (x, -z).
    model.rotation.y = Math.atan2(box.front.x, -box.front.y);
    model.name = 'h3x-item-' + item.id + '-model';
    const data = { h3xKind: 'item', h3xId: item.id, h3xFloorId: this.floorId };
    model.userData = { ...data };
    model.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      o.castShadow = true;
      o.receiveShadow = true;
      o.userData = { ...data };
    });
    this.itemsGroup.add(model);
    view.model = model;
    return true;
  }

  /** Rebuilds the meshes of the items whose solids (or the floor elevation) changed. */
  private syncItems(f: Floor, ctx: FloorContext): void {
    const presets = ctx.presets;
    const seen = new Set<Id>();
    for (const item of presets ? Object.values(f.items) : []) {
      const solids = itemSolids(item, f, presets!);
      if (solids.length === 0) continue;
      seen.add(item.id);
      if (this.syncItemModel(f, item, ctx, presets!)) continue;
      const key = f.elevation + '|' + JSON.stringify(solids);
      let view = this.items.get(item.id);
      if (view?.key === key) continue;
      if (!view) {
        view = { key, meshes: new Map() };
        this.items.set(item.id, view);
      }
      view.key = key;
      dropModel(view);
      const parts = buildItemParts(f, solids);
      for (const role of ITEM_ROLES) {
        const geom = parts[role];
        const mesh = view.meshes.get(role);
        if (!geom) {
          if (mesh) {
            mesh.geometry.dispose();
            mesh.removeFromParent();
            view.meshes.delete(role);
          }
          continue;
        }
        if (mesh) {
          const old = mesh.geometry;
          mesh.geometry = geom;
          old.dispose();
          continue;
        }
        const created = new Mesh(geom, this.materials.item(role));
        created.castShadow = role !== 'light';
        created.receiveShadow = true;
        created.name = 'h3x-item-' + item.id + '-' + role;
        created.userData = { h3xKind: 'item', h3xId: item.id, h3xFloorId: this.floorId };
        this.itemsGroup.add(created);
        view.meshes.set(role, created);
      }
    }
    for (const [id, view] of this.items) {
      if (seen.has(id)) continue;
      disposeAll(view.meshes);
      dropModel(view);
      this.items.delete(id);
    }
  }

  private openingMaterial(part: OpeningPart): Mesh['material'] {
    if (part === 'frame') return this.materials.openingFrame();
    if (part === 'leaf') return this.materials.openingLeaf();
    if (part === 'glass') return this.materials.openingGlass();
    return this.materials.pick();
  }

  /** Disposes every geometry and detaches the group. Materials belong to the library. */
  dispose(): void {
    for (const meshes of [
      this.wallMeshes,
      this.floorMeshes,
      this.joinMeshes,
      this.columnMeshes,
      this.slabMeshes,
      this.stairMeshes,
      this.railMeshes,
      this.roofMeshes,
      this.roofFrameMeshes,
      this.roofPostMeshes,
    ]) {
      for (const mesh of meshes.values()) {
        mesh.geometry.dispose();
        mesh.removeFromParent();
      }
      meshes.clear();
    }
    for (const view of this.openings.values()) disposeAll(view.meshes);
    this.openings.clear();
    for (const view of this.items.values()) {
      disposeAll(view.meshes);
      dropModel(view);
    }
    this.items.clear();
    this.group.removeFromParent();
  }
}

/** The gable profile of a wall; a failure leaves the wall at its own height. */
function profileOf(floor: Floor, wallId: Id, gables: Vec3[][]): Vec2[] | null {
  try {
    return gableProfileFrom(floor, wallId, gables);
  } catch {
    return null;
  }
}

/** What an opening's parts are built from: its geometry at the floor elevation. */
function openingKey(elevation: number, g: OpeningGeometry): string {
  return JSON.stringify([elevation, g.cut, g.z0, g.z1, g.closed]);
}

function disposeAll(meshes: Map<unknown, Mesh>): void {
  for (const mesh of meshes.values()) {
    mesh.geometry.dispose();
    mesh.removeFromParent();
  }
  meshes.clear();
}

function sync(
  meshes: Map<Id, Mesh>,
  group: Group,
  kind: H3xKind,
  floorId: Id,
  built: Map<Id, Built>,
): void {
  for (const [id, mesh] of meshes) {
    if (built.has(id)) continue;
    mesh.geometry.dispose();
    mesh.removeFromParent();
    meshes.delete(id);
  }
  for (const [id, { geom, material }] of built) {
    const mesh = meshes.get(id);
    if (mesh) {
      const old = mesh.geometry;
      mesh.geometry = geom;
      mesh.material = material;
      old.dispose();
      continue;
    }
    const created = new Mesh(geom, material);
    created.castShadow = true;
    created.receiveShadow = true;
    created.userData = { h3xKind: kind, h3xId: id, h3xFloorId: floorId };
    group.add(created);
    meshes.set(id, created);
  }
}
