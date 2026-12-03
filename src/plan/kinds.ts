import type { Floor, GridAxis, Id, RoofGeometry, Site } from '../core';
import type { PlanKind, Rect } from './types';
import type { OpeningShape } from './openings';

/** Layers, bottom to top. */
export const LAYERS = [
  'grid',
  'site',
  'rooms',
  'images',
  'axes',
  'stairs',
  'walls',
  'joins',
  'columns',
  'openings',
  'items',
  'roofs',
  'dimensions',
  'annotations',
  'nodes',
  'overlay',
] as const;
export type LayerName = (typeof LAYERS)[number];

export const LAYER_OF: Record<PlanKind, LayerName> = {
  node: 'nodes',
  wall: 'walls',
  room: 'rooms',
  opening: 'openings',
  item: 'items',
  column: 'columns',
  stair: 'stairs',
  roof: 'roofs',
  site: 'site',
  axis: 'axes',
  dimension: 'dimensions',
  levelMark: 'annotations',
  text: 'annotations',
  image: 'images',
};
export const KINDS = Object.keys(LAYER_OF) as PlanKind[];

/** Floor collection of each floor-level kind (the site is project-level, not in the floor). */
export const COLLECTION = {
  node: 'nodes',
  wall: 'walls',
  room: 'rooms',
  opening: 'openings',
  item: 'items',
  column: 'columns',
  stair: 'stairs',
  roof: 'roofs',
  dimension: 'dimensions',
  levelMark: 'levelMarks',
  text: 'texts',
  image: 'images',
} as const satisfies Record<Exclude<PlanKind, 'site' | 'axis'>, keyof Floor>;

export const isPlanKind = (kind: string): kind is PlanKind => kind in LAYER_OF;

/** The entities of one kind by id; the site is the single entity `site`; axes are project-level. */
export function entitiesOf(
  kind: PlanKind,
  floor: Readonly<Floor>,
  site: Readonly<Site> | undefined,
  axes?: Readonly<Record<Id, GridAxis>>,
): Readonly<Record<Id, unknown>> {
  if (kind === 'site') return site ? { site } : {};
  if (kind === 'axis') return axes ?? {};
  return floor[COLLECTION[kind]] as Record<Id, unknown>;
}

/** The retained SVG a plan maintains: layers, class prefix and the elements by entity. */
export interface PlanDom {
  layers: Record<LayerName, SVGGElement>;
  prefix: string;
  elements: Record<PlanKind, Map<Id, SVGGElement>>;
  /** Junction fills by node id. */
  joins: Map<Id, SVGGElement>;
  /** Dimension labels by wall id, and their screen rects. */
  dimensions: Map<Id, SVGGElement>;
  dimensionRects: Map<Id, Rect>;
  /** Roof geometry computed when each roof was drawn; hit testing reuses it. */
  roofGeometry: Map<Id, RoofGeometry>;
  /** Opening geometry (and stray boxes) computed when each opening was drawn; hit testing reuses it. */
  openingShapes: Map<Id, OpeningShape>;
}
