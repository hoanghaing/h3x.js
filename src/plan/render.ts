import type {
  Column,
  Dimension,
  Floor,
  FloorImage,
  GridAxis,
  Id,
  Item,
  LevelMark,
  TextNote,
  Opening,
  PlanNode,
  PresetResolver,
  Room,
  Site,
  Roof,
  RoofGeometry,
  Stair,
  Vec2,
  Wall,
} from '../core';
import { roofGeometry, roomShape } from '../core';
import type { WallCorners } from '../shared/walls/joins';
import {
  createOpeningSymbol,
  drawOpeningSymbol,
  openingShape,
  type OpeningShape,
} from './openings';
import { itemFrame, itemImageTransform, itemSymbolPaths } from './items';
import { columnShape, itemFootprint, roomLabel, roomPath, wallOutline } from './shapes';
import { roofOwnShapes } from './roofs';
import { manualDimensionShape } from './dimensions';
import { levelMarkParts, textTransform } from './annotations';
import { stairOwnShapes, type StairLabels } from './stairs';
import { AXIS_BUBBLE_PX, NODE_RADIUS_PX } from './style';
import { NON_SCALING, pointsAttr, screenSpaceTransform, setAttr, setText, svgEl } from './svg';
import type { PlanKind, Rect } from './types';
import { planToScreen, screenToPlan, type View } from './view';

export {
  NON_SCALING,
  SVG_NS,
  pointsAttr,
  screenSpaceTransform,
  setAttr,
  setText,
  svgEl,
} from './svg';

/** Minor grid lines per meter (0.1 m apart) and the on-screen gap (px) below which they hide. */
const MINOR_PER_M = 10;
const MINOR_MIN_PX = 6;
/** Padding (px) around a dimension label's text for its hit rect. */
const LABEL_PAD_PX = 3;
/** Average glyph advance as a fraction of the font size (labels are digits and a dot). */
const GLYPH_ADVANCE = 0.6;

/** Plan → screen as an SVG transform (+y up, so the y axis is mirrored). */
export function rootTransform(v: View): string {
  return `matrix(${v.scale},0,0,${-v.scale},${v.width / 2 - v.cx * v.scale},${v.height / 2 + v.cy * v.scale})`;
}

/** Grid lines every `1 / perUnit` m across the visible area, skipping every `skipEvery`-th. */
function linesPath(v: View, perUnit: number, skipEvery: number): string {
  if (v.width <= 0 || v.height <= 0) return '';
  const lo = screenToPlan(v, { x: 0, y: v.height });
  const hi = screenToPlan(v, { x: v.width, y: 0 });
  const segs: string[] = [];
  for (let k = Math.ceil(lo.x * perUnit); k <= Math.floor(hi.x * perUnit); k++) {
    if (skipEvery && k % skipEvery === 0) continue;
    segs.push(`M${k / perUnit},${lo.y}V${hi.y}`);
  }
  for (let k = Math.ceil(lo.y * perUnit); k <= Math.floor(hi.y * perUnit); k++) {
    if (skipEvery && k % skipEvery === 0) continue;
    segs.push(`M${lo.x},${k / perUnit}H${hi.x}`);
  }
  return segs.join('');
}

/** Path data (plan space) for the visible grid: 1 m major lines, 0.1 m minor lines. */
export function gridPaths(v: View): { major: string; minor: string } {
  const showMinor = v.scale / MINOR_PER_M >= MINOR_MIN_PX;
  return {
    major: linesPath(v, 1, 0),
    minor: showMinor ? linesPath(v, MINOR_PER_M, MINOR_PER_M) : '',
  };
}

/** Axis-aligned screen rect of a label centred at plan `at`, rotated by `angleDeg`. */
export function labelRect(v: View, at: Vec2, angleDeg: number, text: string, fontPx: number): Rect {
  const c = planToScreen(v, at);
  const w = text.length * fontPx * GLYPH_ADVANCE + 2 * LABEL_PAD_PX;
  const h = fontPx + 2 * LABEL_PAD_PX;
  const a = (angleDeg * Math.PI) / 180;
  const cos = Math.abs(Math.cos(a));
  const sin = Math.abs(Math.sin(a));
  const bw = w * cos + h * sin;
  const bh = w * sin + h * cos;
  return { x: c.x - bw / 2, y: c.y - bh / 2, width: bw, height: bh };
}

/** What the element updaters read besides the entity itself. */
export interface RenderContext {
  floor: Readonly<Floor>;
  view: View;
  corners: Record<Id, WallCorners>;
  presets: PresetResolver | undefined;
  /** What an item preset's symbol file reference loads (`resolveAssetUrl`); without it none. */
  assetUrl?: (ref: string | undefined) => string | undefined;
  site?: Readonly<Site>;
  axes?: Readonly<Record<Id, GridAxis>>;
  /** Stairs of `floor`: rise to the floor above (NaN when none), labels and class prefix. */
  /** Class prefix, for kinds drawn with their own classes (roofs). */
  prefix?: string;
  /** Where roof geometry is cached for hit testing (written when a roof is drawn). */
  roofGeometry?: Map<Id, RoofGeometry>;
  /** Where opening shapes are cached for hit testing (written when an opening is drawn). */
  openingShapes?: Map<Id, OpeningShape>;
  stairs?: { rise: number; labels: StairLabels; prefix: string };
}

export type KindEntity =
  | { kind: 'node'; entity: PlanNode }
  | { kind: 'wall'; entity: Wall }
  | { kind: 'room'; entity: Room }
  | { kind: 'opening'; entity: Opening }
  | { kind: 'item'; entity: Item }
  | { kind: 'column'; entity: Column }
  | { kind: 'stair'; entity: Stair }
  | { kind: 'roof'; entity: Roof }
  | { kind: 'site'; entity: Site }
  | { kind: 'axis'; entity: GridAxis }
  | { kind: 'dimension'; entity: Dimension }
  | { kind: 'levelMark'; entity: LevelMark }
  | { kind: 'text'; entity: TextNote }
  | { kind: 'image'; entity: FloorImage };

/** The `<g>` of one entity with the (empty) children its updater fills in. */
export function createEntityElement(kind: PlanKind, id: Id, prefix: string): SVGGElement {
  const g = svgEl('g', { class: `${prefix}-${kind}`, 'data-h3x-kind': kind, 'data-h3x-id': id });
  switch (kind) {
    case 'node':
      g.append(svgEl('circle', { r: String(NODE_RADIUS_PX), ...NON_SCALING }));
      break;
    case 'wall':
    case 'site':
      g.append(svgEl('polygon', NON_SCALING));
      break;
    case 'item': {
      const image = svgEl('image', { display: 'none', 'data-h3x-symbol': '' });
      // A file that cannot load is hidden and the built-in drawing shown instead, until the
      // reference changes.
      image.addEventListener('error', () => {
        image.setAttribute('data-h3x-failed', image.getAttribute('href') ?? '');
        image.setAttribute('display', 'none');
        g.children[1]?.removeAttribute('display');
      });
      g.append(svgEl('polygon', NON_SCALING), svgEl('path', NON_SCALING), image);
      break;
    }
    case 'column':
      g.append(svgEl('circle', NON_SCALING), svgEl('polygon', NON_SCALING));
      break;
    case 'dimension':
      g.append(svgEl('path', NON_SCALING), svgEl('path', NON_SCALING), svgEl('text'));
      break;
    case 'levelMark':
      g.append(svgEl('polygon', NON_SCALING), svgEl('path', NON_SCALING), svgEl('text'));
      break;
    case 'text':
      g.append(svgEl('text'));
      break;
    case 'image':
      g.append(svgEl('image', { preserveAspectRatio: 'none' }), svgEl('rect', NON_SCALING));
      break;
    case 'axis':
      g.append(
        svgEl('path', NON_SCALING),
        svgEl('circle', NON_SCALING),
        svgEl('circle', NON_SCALING),
        svgEl('text'),
        svgEl('text'),
      );
      break;
    case 'room':
      g.append(
        svgEl('path', { 'fill-rule': 'evenodd', ...NON_SCALING }),
        svgEl('text', { class: `${prefix}-room-name`, y: '-3' }),
        svgEl('text', { class: `${prefix}-room-area`, y: '11' }),
      );
      break;
    case 'opening':
      createOpeningSymbol(g, prefix);
      break;
  }
  return g;
}

function updateRoom(g: SVGGElement, room: Room, ctx: RenderContext): void {
  const [poly, name, area] = Array.from(g.children);
  try {
    setAttr(poly!, 'd', roomPath(roomShape(ctx.floor, room, 'inner')));
    const label = roomLabel(ctx.floor, room);
    const t = screenSpaceTransform(ctx.view, label.at);
    setAttr(name!, 'transform', t);
    setAttr(area!, 'transform', t);
    setText(name!, label.name);
    setText(area!, label.area);
  } catch {
    // A room whose walls no longer close a loop draws nothing until it is fixed.
    setAttr(poly!, 'd', '');
    setText(name!, '');
    setText(area!, '');
  }
}

/** Re-applies an entity's attributes; values that did not change are not touched. */
export function updateEntityElement(g: SVGGElement, e: KindEntity, ctx: RenderContext): void {
  const first = g.firstElementChild!;
  switch (e.kind) {
    case 'node':
      return setAttr(first, 'transform', screenSpaceTransform(ctx.view, e.entity));
    case 'wall': {
      const c = ctx.corners[e.entity.id];
      const low = e.entity.height < ctx.floor.wallHeight - 1e-6;
      if (ctx.stairs) g.classList.toggle(`${ctx.stairs.prefix}-wall-low`, low);
      return setAttr(first, 'points', c ? pointsAttr(wallOutline(c)) : '');
    }
    case 'room':
      return updateRoom(g, e.entity, ctx);
    case 'opening': {
      const shape = openingShape(ctx.floor, e.entity);
      ctx.openingShapes?.set(e.entity.id, shape);
      return drawOpeningSymbol(g, shape.geometry, shape.stray);
    }
    case 'item': {
      const fp = itemFootprint(e.entity, ctx.floor, ctx.presets);
      setAttr(first, 'points', fp ? pointsAttr(fp) : '');
      const [, symbol, image] = Array.from(g.children);
      if (!symbol || !image) return;
      if (!fp) {
        setAttr(image, 'display', 'none');
        return setAttr(symbol, 'd', '');
      }
      const info = ctx.presets?.(e.entity.preset);
      const frame = itemFrame(fp);
      setAttr(symbol, 'transform', frame.transform);
      setAttr(symbol, 'd', itemSymbolPaths(info?.symbol, frame.w, frame.d));
      const href = ctx.assetUrl?.(info?.assets?.symbol);
      const shown = href !== undefined && image.getAttribute('data-h3x-failed') !== href;
      if (!shown) {
        setAttr(image, 'display', 'none');
        symbol.removeAttribute('display');
        return;
      }
      setAttr(image, 'href', href);
      setAttr(image, 'width', String(frame.w));
      setAttr(image, 'height', String(frame.d));
      setAttr(image, 'transform', itemImageTransform(fp));
      setAttr(
        image,
        'preserveAspectRatio',
        info?.assets?.fit === 'uniform' ? 'xMidYMid meet' : 'none',
      );
      image.removeAttribute('display');
      return setAttr(symbol, 'display', 'none');
    }
    case 'column': {
      const shape = columnShape(e.entity);
      const [circle, poly] = Array.from(g.children);
      const round = shape.kind === 'circle';
      setAttr(circle!, 'display', round ? 'inline' : 'none');
      setAttr(poly!, 'display', round ? 'none' : 'inline');
      if (shape.kind === 'circle') {
        setAttr(circle!, 'cx', String(shape.cx));
        setAttr(circle!, 'cy', String(shape.cy));
        return setAttr(circle!, 'r', String(shape.r));
      }
      return setAttr(poly!, 'points', pointsAttr(shape.points));
    }
    case 'stair': {
      const s = ctx.stairs;
      if (!s) return;
      return g.replaceChildren(...stairOwnShapes(e.entity, { ...s, view: ctx.view }));
    }
    case 'roof': {
      if (!ctx.prefix) return;
      const geo = roofGeometry(e.entity, ctx.floor);
      ctx.roofGeometry?.set(e.entity.id, geo);
      return g.replaceChildren(...roofOwnShapes(e.entity, ctx.floor, ctx.view, ctx.prefix, geo));
    }
    case 'site':
      return setAttr(first, 'points', pointsAttr(e.entity.points));
    case 'levelMark': {
      const s = levelMarkParts(ctx.floor, e.entity, ctx.view);
      const [, line, text] = Array.from(g.children);
      setAttr(first, 'points', pointsAttr(s.triangle));
      setAttr(line!, 'd', `M${s.line[0].x},${s.line[0].y}L${s.line[1].x},${s.line[1].y}`);
      setAttr(text!, 'transform', screenSpaceTransform(ctx.view, s.labelAt));
      setText(text!, s.text);
      return;
    }
    case 'image': {
      const im = e.entity;
      setAttr(first, 'href', im.href);
      setAttr(first, 'x', String(-im.width / 2));
      setAttr(first, 'y', String(-im.height / 2));
      setAttr(first, 'width', String(im.width));
      setAttr(first, 'height', String(im.height));
      setAttr(first, 'opacity', String(im.opacity));
      setAttr(first, 'transform', textTransform(im));
      const frame = g.children[1]!;
      setAttr(frame, 'x', String(-im.width / 2));
      setAttr(frame, 'y', String(-im.height / 2));
      setAttr(frame, 'width', String(im.width));
      setAttr(frame, 'height', String(im.height));
      setAttr(frame, 'transform', textTransform(im));
      return;
    }
    case 'text': {
      const t = e.entity;
      setAttr(first, 'transform', textTransform(t));
      setAttr(first, 'font-size', String(t.size));
      const lines = t.text.split('\n');
      if (lines.length === 1) {
        // Leaving several lines: drop the tspans even when their joined text is the same.
        if (first.childElementCount > 0) first.textContent = t.text;
        else setText(first, t.text);
      } else {
        // Each line at its own y, so blank lines keep their place.
        first.replaceChildren(
          ...lines.map((l, i) => {
            const span = svgEl('tspan', { x: '0', y: String(i * t.size) });
            span.textContent = l || '\u00a0';
            return span;
          }),
        );
      }
      return;
    }
    case 'dimension': {
      const s = manualDimensionShape(e.entity, ctx.view);
      const [, ext, text] = Array.from(g.children);
      setAttr(first, 'd', s.path);
      setAttr(ext!, 'd', s.ext);
      setAttr(text!, 'transform', screenSpaceTransform(ctx.view, s.at, s.angle));
      setText(text!, s.text);
      return;
    }
    case 'axis': {
      const x = e.entity;
      const [, ca, cb, ta, tb] = Array.from(g.children);
      setAttr(first, 'd', `M${x.a.x},${x.a.y}L${x.b.x},${x.b.y}`);
      const [pa, pb] = axisBubbles(x, ctx.view);
      const r = String(AXIS_BUBBLE_PX / ctx.view.scale);
      for (const [c, t, p] of [
        [ca!, ta!, pa],
        [cb!, tb!, pb],
      ] as const) {
        setAttr(c, 'cx', String(p.x));
        setAttr(c, 'cy', String(p.y));
        setAttr(c, 'r', r);
        setAttr(t, 'transform', screenSpaceTransform(ctx.view, p));
        setText(t, x.label);
      }
      return;
    }
  }
}

/** Centres of an axis' label bubbles: just beyond each end, along the axis. */
export function axisBubbles(x: GridAxis, view: View): [Vec2, Vec2] {
  const len = Math.hypot(x.b.x - x.a.x, x.b.y - x.a.y) || 1;
  const k = AXIS_BUBBLE_PX / view.scale / len;
  const d = { x: (x.b.x - x.a.x) * k, y: (x.b.y - x.a.y) * k };
  return [
    { x: x.a.x - d.x, y: x.a.y - d.y },
    { x: x.b.x + d.x, y: x.b.y + d.y },
  ];
}

/** Fill of the junction area at a node (keyed by node id, not an entity of its own). */
export function createJoinElement(nodeId: Id, prefix: string): SVGGElement {
  const g = svgEl('g', { class: `${prefix}-join`, 'data-h3x-node': nodeId });
  g.append(svgEl('polygon', NON_SCALING));
  return g;
}

/** Length label of a wall: a dimension line (plan space) and its text (screen space). */
export function createDimensionElement(wallId: Id, prefix: string): SVGGElement {
  const g = svgEl('g', {
    class: `${prefix}-dimension ${prefix}-wall-length`,
    'data-h3x-wall': wallId,
  });
  g.append(svgEl('path', NON_SCALING), svgEl('text'));
  return g;
}

export function updateDimensionElement(
  g: SVGGElement,
  label: { text: string; at: Vec2; angle: number; line: [Vec2, Vec2] },
  view: View,
): void {
  const [line, text] = Array.from(g.children);
  const [p, q] = label.line;
  setAttr(line!, 'd', `M${p.x},${p.y}L${q.x},${q.y}`);
  setAttr(text!, 'transform', screenSpaceTransform(view, label.at, label.angle));
  setText(text!, label.text);
}
