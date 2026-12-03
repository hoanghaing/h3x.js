export type Id = string;
export interface Vec2 {
  x: number;
  y: number;
}
export interface PlanNode {
  id: Id;
  x: number;
  y: number;
}
export interface Wall {
  id: Id;
  a: Id;
  b: Id;
  thickness: number;
  height: number;
  finishLeft?: string;
  finishRight?: string;
  /** Locked: every edit but unlocking is rejected (`setLocked`). */
  locked?: boolean;
}
export type OpeningType =
  | 'door-swing'
  | 'door-double'
  | 'door-sliding'
  | 'door-folding'
  | 'door-rolling'
  | 'opening'
  | 'window-casement'
  | 'window-sliding'
  | 'window-awning'
  | 'window-fixed';
/** The wall end (`a` or `b`) nearer the hinge. */
export type Hinge = 'a' | 'b';
/** The side of the wall `a -> b` an opening opens to. */
export type Swing = 'left' | 'right';
/** An opening parameter that applies to some types only. */
export type OpeningParam = 'hinge' | 'swing' | 'leaves' | 'split';
export interface Opening {
  id: Id;
  wall: Id;
  preset: string;
  offset: number;
  width: number;
  height: number;
  sill: number;
  type: OpeningType;
  hinge: Hinge;
  swing: Swing;
  /** Leaf count; the type's default when absent. */
  leaves?: number;
  /** Share of the larger leaf of a double door, 0.5 <= split < 1. */
  split?: number;
  /** Locked: every edit but unlocking is rejected (`setLocked`). */
  locked?: boolean;
}
export interface Room {
  id: Id;
  walls: Id[];
  name: string;
  floorFinish?: string;
  /** Closed wall loops inside the room (atriums, free-standing blocks); each stored clockwise. */
  holes?: Id[][];
}
export interface Footprint {
  w: number;
  d: number;
  h: number;
}
export type Mount = 'floor' | 'wall' | 'ceiling' | 'opening';
interface ItemBase {
  id: Id;
  preset: string;
  variant?: string;
  /** Locked: every edit but unlocking is rejected (`setLocked`). */
  locked?: boolean;
  /**
   * Width (m) of this item when its preset is resizable (`PresetInfo.resize`), instead of the
   * preset's: along the item's x, along the wall for wall items.
   */
  width?: number;
}
export interface FloorItem extends ItemBase {
  mount: 'floor';
  x: number;
  y: number;
  rotation: number;
}
export interface WallItem extends ItemBase {
  mount: 'wall';
  wall: Id;
  side: 'left' | 'right';
  offset: number;
  elevation: number;
}
export interface CeilingItem extends ItemBase {
  mount: 'ceiling';
  x: number;
  y: number;
  rotation: number;
}
export type Item = FloorItem | WallItem | CeilingItem;
export interface Column {
  id: Id;
  x: number;
  y: number;
  shape: 'round' | 'square';
  /** Diameter for round; side along local x for square. */
  width: number;
  /** Square only; defaults to width. */
  depth?: number;
  /** Radians CCW; square only. */
  rotation: number;
  /** Defaults to the floor wallHeight. */
  height?: number;
  /** Locked: every edit but unlocking is rejected (`setLocked`). */
  locked?: boolean;
}
export type StairType = 'straight' | 'L' | 'U' | 'spiral';
export interface Stair {
  id: Id;
  /** Centre of the footprint rectangle. */
  x: number;
  y: number;
  /** Footprint size along local x / y. */
  width: number;
  depth: number;
  /** Radians CCW. */
  rotation: number;
  type: StairType;
  /** Turn style for L and U stairs. */
  turn: 'landing' | 'winder';
  /** Turn direction for L / U, rotation sense for spiral. */
  hand: 'left' | 'right';
  /** Width of each flight; ignored for spiral. */
  flightWidth: number;
  /** Locked: every edit but unlocking is rejected (`setLocked`). */
  locked?: boolean;
}
export type RoofMaterial = 'tile' | 'metal' | 'concrete' | 'glass' | 'polycarbonate';
export type RoofEdge =
  | {
      kind: 'slope';
      /** Degrees, 0 < pitch < 90. */
      pitch: number;
      /** Metres above the eaves where the slope changes to `upperPitch` (broken roof). */
      breakHeight?: number;
      upperPitch?: number;
    }
  | { kind: 'gable' };
export interface Roof {
  id: Id;
  /** 'pitched' uses edges; 'flat' is a horizontal slab with an optional parapet. */
  kind: 'pitched' | 'flat';
  /** Informational: the preset the roof was created from. */
  preset?: string;
  /** true = the outline follows the walls of `rooms`. */
  follow: boolean;
  /** Independent mode: CCW outline at wall-top level (outer wall faces); holes CW. */
  points?: Vec2[];
  holes?: Vec2[][];
  /** Independent mode: one spec per outline edge (edge i = points[i] to points[i + 1]). */
  edges?: RoofEdge[];
  /** Independent mode: specs per hole edge; missing = slope at `pitch`. */
  holeEdges?: RoofEdge[][];
  /** Follow mode: the rooms whose union is the outline. */
  rooms?: Id[];
  /** Follow mode: overrides keyed by wall id; other edges use `pitch`. */
  wallEdges?: Record<Id, RoofEdge>;
  /** Default slope, degrees. */
  pitch: number;
  /** Default break for every slope edge (mansard). */
  breakHeight?: number;
  upperPitch?: number;
  /** Metres above floor elevation + wall height. */
  base: number;
  /** Eaves overhang, metres horizontal from the outline. */
  overhang: number;
  /** Rake overhang at gable edges, metres. */
  gableOverhang: number;
  thickness: number;
  material: RoofMaterial;
  /** Flat only: parapet height, metres. */
  parapet?: number;
  /** Automatic steel posts. */
  supports?: 'posts';
  /** Locked: every edit but unlocking is rejected (`setLocked`). */
  locked?: boolean;
  postSize?: number;
  postSpacing?: number;
}
export interface Site {
  id: 'site';
  /** Counter-clockwise ground outline. */
  points: Vec2[];
}
/** A labelled axis line (trục) shared by every floor. */
export interface GridAxis {
  id: Id;
  label: string;
  a: Vec2;
  b: Vec2;
}
/** One end of a dimension: its point, optionally anchored to a node or to the crossing of two axes. */
export interface DimEnd {
  x: number;
  y: number;
  node?: Id;
  axes?: [Id, Id];
}
/** Aligned dimension a-b, its line drawn parallel at `offset` m (positive: left of a->b). */
export interface Dimension {
  id: Id;
  a: DimEnd;
  b: DimEnd;
  offset: number;
}
/** A level mark (cốt): shows `value`, or the floor elevation when it has none. */
export interface LevelMark {
  id: Id;
  x: number;
  y: number;
  value?: number;
}
/** A text note; `size` is the text height in m, `rotation` degrees counter-clockwise. */
export interface TextNote {
  id: Id;
  x: number;
  y: number;
  text: string;
  size: number;
  rotation: number;
}
/** A reference image under a floor: centre `x, y` and size in m, rotation degrees counter-clockwise. */
export interface FloorImage {
  id: Id;
  /** Data URL or URL of the picture. */
  href: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  /** 0 to 1. */
  opacity: number;
  /** Locked images are never picked in the plan. */
  locked?: boolean;
}
export interface Floor {
  id: Id;
  level: number;
  elevation: number;
  wallHeight: number;
  /** Slab thickness in meters; the slab occupies [elevation - slabThickness, elevation]. */
  slabThickness: number;
  nodes: Record<Id, PlanNode>;
  walls: Record<Id, Wall>;
  openings: Record<Id, Opening>;
  rooms: Record<Id, Room>;
  items: Record<Id, Item>;
  columns: Record<Id, Column>;
  stairs: Record<Id, Stair>;
  roofs: Record<Id, Roof>;
  dimensions: Record<Id, Dimension>;
  levelMarks: Record<Id, LevelMark>;
  texts: Record<Id, TextNote>;
  images: Record<Id, FloorImage>;
}
export type FloorProps = Pick<Floor, 'id' | 'level' | 'elevation' | 'wallHeight' | 'slabThickness'>;
export interface ProjectMeta {
  name: string;
  created: string; // ISO 8601
  /** Degrees counter-clockwise from plan +y to north. */
  north?: number;
}
export interface Project {
  version: number;
  unit: 'm';
  meta: ProjectMeta;
  floors: Floor[];
  site?: Site;
  /** Axis grid shared by every floor. */
  axes?: Record<Id, GridAxis>;
  /** Item presets saved with the project (uploaded by users), resolved after the host's. */
  presets?: Record<Id, ProjectPreset>;
  /** Files embedded in the project (`asset:<id>` references). */
  assets?: Record<Id, Asset>;
}
/** A file a preset uses: `asset:<id>` for a file embedded in the project, otherwise a URL. */
export type AssetRef = string;
/** A file embedded in the project: `data` is a base64 `data:` URL of `mime`. */
export interface Asset {
  id: Id;
  /** `image/svg+xml` or `model/gltf-binary`. */
  mime: string;
  data: string;
  name?: string;
}
/** The files an item preset is drawn with instead of its built-in drawing. */
export interface PresetAssets {
  /** Plan symbol (SVG), top view, the item's front at the bottom of the image. */
  symbol?: AssetRef;
  /** 3D model (GLB). */
  model?: AssetRef;
  /** `'stretch'` (default) scales each axis to the footprint; `'uniform'` keeps proportions. */
  fit?: 'stretch' | 'uniform';
}
/** An item preset stored in the project. */
export type ProjectPreset = PresetInfo & { id: Id; name?: string };
/** The 2D symbol an item preset is drawn with (true scale, fitted to its footprint). */
export type ItemSymbol =
  | 'outlet'
  | 'switch'
  | 'light'
  | 'basin'
  | 'table'
  | 'chair'
  | 'sofa'
  | 'bed'
  | 'wardrobe'
  | 'counter'
  | 'wall-cabinet'
  | 'wc'
  | 'rug';
export interface PresetInfo {
  mount: Mount;
  footprint: Footprint;
  /** Item presets: the plan symbol; without one only the outline is drawn. */
  symbol?: ItemSymbol;
  /** Item presets: SVG / GLB files drawn instead of the built-in drawing. */
  assets?: PresetAssets;
  layer?: 'covering';
  /** Wall item presets: the default height (m) of the item's bottom above the floor. */
  elevation?: number;
  /** Item presets: each item may set its own width (`Item.width`) within this range (m). */
  resize?: { min: number; max: number };
  sill?: number;
  /** Initial type and parameters of an opening preset. */
  opening?: Partial<Pick<Opening, 'type' | OpeningParam>>;
}
export type PresetResolver = (presetId: string) => PresetInfo | undefined;
export type EntityKind =
  | 'node'
  | 'wall'
  | 'opening'
  | 'room'
  | 'item'
  | 'column'
  | 'stair'
  | 'roof'
  | 'dimension'
  | 'levelMark'
  | 'text'
  | 'image'
  | 'site'
  | 'axis'
  | 'meta'
  | 'preset'
  | 'asset'
  | 'floor';
export interface Issue {
  code: string;
  ids: Id[];
  message: string;
}
