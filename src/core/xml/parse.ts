import { DEFAULT_SLAB_THICKNESS, FORMAT_VERSION, MIN_WALL_LENGTH } from '../constants';
import { MIN_DIMENSION_LENGTH } from '../commands/dimensions';
import { DEFAULT_TEXT_SIZE } from '../commands/annotations';
import { DEFAULT_IMAGE_OPACITY } from '../commands/images';
import { H3xParseError, H3xVersionError } from '../errors';
import { createId } from '../ids';
import { detectRooms } from '../rooms/detect';
import { normalizeRoomOrientation } from '../rooms/normalize';
import { checkRefs } from '../validate/refs';
import { validateStairParams } from '../commands/stairs';
import { validateRoofParams } from '../commands/roofs';
import { normalizeOpening, type RawOpening } from '../openings/normalize';
import { validateOpeningParams } from '../openings/params';
import { parseRoofEdge } from '../roofs/edges';
import { signedArea } from '../geometry/polygon';
import { ASSET_MIMES, assetIdOf } from '../assets/resolve';
import { ITEM_SYMBOLS } from '../items/presets';
import type {
  Asset,
  ItemSymbol,
  PresetAssets,
  ProjectPreset,
  Column,
  Stair,
  DimEnd,
  Dimension,
  Floor,
  FloorImage,
  GridAxis,
  LevelMark,
  TextNote,
  Id,
  Hinge,
  Item,
  OpeningType,
  PlanNode,
  Project,
  Roof,
  RoofEdge,
  RoofMaterial,
  Room,
  Site,
  Swing,
  Vec2,
  Wall,
} from '../types';

function req(e: Element, attr: string): string {
  const v = e.getAttribute(attr);
  if (v === null) {
    throw new H3xParseError(`<${e.localName}> is missing attribute "${attr}"`, {
      element: e.localName,
      attribute: attr,
    });
  }
  return v;
}

function num(e: Element, attr: string, fallback?: number): number {
  const raw = e.getAttribute(attr);
  if (raw === null) {
    if (fallback !== undefined) return fallback;
    return Number(req(e, attr));
  }
  const s = raw.trim();
  const n = Number(s);
  if (s === '' || !Number.isFinite(n)) {
    throw new H3xParseError(`<${e.localName}> attribute "${attr}" is not a number: "${raw}"`, {
      element: e.localName,
      attribute: attr,
    });
  }
  return n;
}

const opt = (e: Element, attr: string): string | undefined => e.getAttribute(attr) ?? undefined;

/** A number attribute that must be above 0. */
function positive(e: Element, attr: string): number {
  const v = num(e, attr);
  if (!(v > 0)) {
    throw new H3xParseError(`<${e.localName}> attribute "${attr}" must be above 0: "${v}"`, {
      element: e.localName,
      attribute: attr,
    });
  }
  return v;
}

function children(parent: Element, name: string): Element[] {
  return Array.from(parent.children).filter((c) => c.localName === name);
}

function parseItem(e: Element): Item {
  const base = { id: req(e, 'id'), preset: req(e, 'preset') };
  const variant = opt(e, 'variant');
  const named = variant === undefined ? base : { ...base, variant };
  const withVariant =
    e.getAttribute('width') === null ? named : { ...named, width: positive(e, 'width') };
  const mount = req(e, 'mount');
  switch (mount) {
    case 'floor':
    case 'ceiling':
      return {
        ...withVariant,
        mount,
        x: num(e, 'x'),
        y: num(e, 'y'),
        rotation: num(e, 'rotation', 0),
      };
    case 'wall': {
      const side = req(e, 'side');
      if (side !== 'left' && side !== 'right') {
        throw new H3xParseError(`<item> attribute "side" must be left or right: "${side}"`, {
          element: 'item',
          attribute: 'side',
        });
      }
      return {
        ...withVariant,
        mount,
        wall: req(e, 'wall'),
        side,
        offset: num(e, 'offset'),
        elevation: num(e, 'elevation', 0),
      };
    }
    default:
      throw new H3xParseError(`<item> has unsupported mount "${mount}"`, {
        element: 'item',
        attribute: 'mount',
      });
  }
}

function parseColumn(e: Element): Column {
  const shape = req(e, 'shape');
  if (shape !== 'round' && shape !== 'square') {
    throw new H3xParseError(`<column> attribute "shape" must be round or square: "${shape}"`, {
      element: 'column',
      attribute: 'shape',
    });
  }
  const c: Column = {
    id: req(e, 'id'),
    x: num(e, 'x'),
    y: num(e, 'y'),
    shape,
    width: num(e, 'width'),
    rotation: num(e, 'rotation', 0),
  };
  if (e.getAttribute('depth') !== null) c.depth = num(e, 'depth');
  if (e.getAttribute('height') !== null) c.height = num(e, 'height');
  return c;
}

function parseStair(e: Element): Stair {
  const bad = (attribute: string, message: string): H3xParseError =>
    new H3xParseError(`<stair> attribute "${attribute}" ${message}`, {
      element: 'stair',
      attribute,
    });
  const type = req(e, 'type');
  if (type !== 'straight' && type !== 'L' && type !== 'U' && type !== 'spiral') {
    throw bad('type', `must be straight, L, U or spiral: "${type}"`);
  }
  const turn = opt(e, 'turn') ?? 'landing';
  if (turn !== 'landing' && turn !== 'winder') {
    throw bad('turn', `must be landing or winder: "${turn}"`);
  }
  const hand = opt(e, 'hand') ?? 'right';
  if (hand !== 'left' && hand !== 'right') {
    throw bad('hand', `must be left or right: "${hand}"`);
  }
  const s: Stair = {
    id: req(e, 'id'),
    x: num(e, 'x'),
    y: num(e, 'y'),
    width: num(e, 'width'),
    depth: num(e, 'depth'),
    rotation: num(e, 'rotation', 0),
    type,
    turn,
    hand,
    flightWidth: num(e, 'flightWidth', 0.9),
  };
  for (const k of ['width', 'depth', 'flightWidth'] as const) {
    if (s[k] <= 0) throw bad(k, `must be positive: "${s[k]}"`);
  }
  const issue = validateStairParams(s)[0];
  if (issue)
    throw new H3xParseError(`<stair id="${s.id}">: ${issue.message}`, { element: 'stair' });
  return s;
}

function parseRoof(e: Element): Roof {
  const bad = (attribute: string, message: string): H3xParseError =>
    new H3xParseError(`<roof> attribute "${attribute}" ${message}`, {
      element: 'roof',
      attribute,
    });
  const points = (attribute: string, raw: string): Vec2[] =>
    raw
      .split(/\s+/)
      .filter(Boolean)
      .map((pair) => {
        const parts = pair.split(',');
        const x = Number(parts[0]);
        const y = Number(parts[1]);
        if (
          parts.length !== 2 ||
          parts.some((s) => s.trim() === '') ||
          !Number.isFinite(x) ||
          !Number.isFinite(y)
        ) {
          throw bad(attribute, `has a point that is not "x,y" with finite numbers: "${pair}"`);
        }
        return { x, y };
      });
  const edges = (attribute: string, raw: string): RoofEdge[] =>
    raw
      .split(/\s+/)
      .filter(Boolean)
      .map((spec) => {
        try {
          return parseRoofEdge(spec);
        } catch (err) {
          throw bad(attribute, `is malformed: ${(err as Error).message}`);
        }
      });
  const followRaw = opt(e, 'follow') ?? '1';
  if (!['0', '1', 'true', 'false'].includes(followRaw)) {
    throw bad('follow', `must be 0, 1, true or false: "${followRaw}"`);
  }
  const follow = followRaw === '1' || followRaw === 'true';
  const r: Roof = {
    id: req(e, 'id'),
    kind: (opt(e, 'kind') ?? 'pitched') as Roof['kind'],
    follow,
    pitch: num(e, 'pitch', 30),
    base: num(e, 'base', 0),
    overhang: num(e, 'overhang', 0.5),
    gableOverhang: num(e, 'gableOverhang', 0.3),
    thickness: num(e, 'thickness', 0.1),
    material: (opt(e, 'material') ?? 'tile') as RoofMaterial,
  };
  if (r.kind !== 'pitched' && r.kind !== 'flat') {
    throw bad('kind', `must be pitched or flat: "${r.kind}"`);
  }
  const preset = opt(e, 'preset');
  if (preset !== undefined) r.preset = preset;
  if (follow) {
    r.rooms = (opt(e, 'rooms') ?? '').split(/\s+/).filter(Boolean);
    const raw = opt(e, 'wallEdges');
    if (raw !== undefined) {
      const wallEdges: Record<Id, RoofEdge> = {};
      for (const item of raw.split(/\s+/).filter(Boolean)) {
        const i = item.indexOf(':');
        if (i <= 0) throw bad('wallEdges', `entry is not "wall:spec": "${item}"`);
        wallEdges[item.slice(0, i)] = edges('wallEdges', item.slice(i + 1))[0]!;
      }
      if (Object.keys(wallEdges).length > 0) r.wallEdges = wallEdges;
    }
  } else {
    r.points = points('points', opt(e, 'points') ?? '');
    const holes = opt(e, 'holes');
    if (holes !== undefined) {
      r.holes = holes
        .split(';')
        .filter((h) => h.trim() !== '')
        .map((h) => points('holes', h));
    }
    const es = opt(e, 'edges');
    if (es !== undefined) r.edges = edges('edges', es);
    const hes = opt(e, 'holeEdges');
    if (hes !== undefined) {
      r.holeEdges = hes
        .split(';')
        .filter((h) => h.trim() !== '')
        .map((h) => edges('holeEdges', h));
    }
  }
  for (const k of ['breakHeight', 'upperPitch', 'parapet', 'postSize', 'postSpacing'] as const) {
    if (e.getAttribute(k) !== null) r[k] = num(e, k);
  }
  if (r.breakHeight !== undefined && r.upperPitch === undefined) {
    throw bad('breakHeight', 'needs upperPitch (a break takes both)');
  }
  if (r.upperPitch !== undefined && r.breakHeight === undefined) {
    throw bad('upperPitch', 'needs breakHeight (a break takes both)');
  }
  const supports = opt(e, 'supports');
  if (supports !== undefined) r.supports = supports as 'posts';
  const issue = validateRoofParams(r)[0];
  if (issue) throw new H3xParseError(`<roof id="${r.id}">: ${issue.message}`, { element: 'roof' });
  return r;
}

/** Parses one `x,y` pair of finite numbers, or throws an error naming `element` / `attribute`. */
function parsePair(pair: string, element: string, attribute: string): Vec2 {
  const parts = pair.split(',');
  const x = Number(parts[0]);
  const y = Number(parts[1]);
  if (
    parts.length !== 2 ||
    parts.some((s) => s.trim() === '') ||
    !Number.isFinite(x) ||
    !Number.isFinite(y)
  ) {
    throw new H3xParseError(`<${element}> point is not "x,y" with finite numbers: "${pair}"`, {
      element,
      attribute,
    });
  }
  return { x, y };
}

function parseDimension(e: Element): Dimension {
  const id = req(e, 'id');
  const bad = (message: string, attribute?: string): H3xParseError =>
    new H3xParseError(`<dimension id="${id}">: ${message}`, {
      element: 'dimension',
      ...(attribute ? { attribute } : {}),
    });
  const end = (k: 'a' | 'b'): DimEnd => {
    const p = parsePair(req(e, k), 'dimension', k);
    const node = opt(e, `${k}node`);
    const axes = opt(e, `${k}axes`)?.trim().split(/\s+/);
    if (node !== undefined && axes) throw bad(`end ${k} has two anchors`, `${k}node`);
    if (axes && axes.length !== 2) throw bad(`${k}axes needs two axis ids`, `${k}axes`);
    return {
      ...p,
      ...(node !== undefined ? { node } : {}),
      ...(axes ? { axes: [axes[0]!, axes[1]!] as [Id, Id] } : {}),
    };
  };
  const a = end('a');
  const b = end('b');
  if (Math.hypot(b.x - a.x, b.y - a.y) < MIN_DIMENSION_LENGTH) {
    throw bad(`shorter than ${MIN_DIMENSION_LENGTH} m`, 'b');
  }
  return { id, a, b, offset: num(e, 'offset') };
}

/** Drops dimension anchors naming a node or axis that does not exist (the coordinates stay). */
function dropLostAnchors(floor: Floor, axes: Record<Id, GridAxis> | undefined): void {
  const keep = (d: DimEnd): DimEnd => {
    if (d.node !== undefined && !floor.nodes[d.node]) return { x: d.x, y: d.y };
    if (d.axes && !(axes?.[d.axes[0]] && axes[d.axes[1]])) return { x: d.x, y: d.y };
    return d;
  };
  for (const d of Object.values(floor.dimensions)) {
    d.a = keep(d.a);
    d.b = keep(d.b);
  }
}

function parseAxes(els: Element[]): Record<Id, GridAxis> | undefined {
  if (els.length === 0) return undefined;
  const out: Record<Id, GridAxis> = {};
  const labels = new Set<string>();
  for (const e of els) {
    const bad = (message: string, attribute?: string): H3xParseError =>
      new H3xParseError(message, { element: 'axis', ...(attribute ? { attribute } : {}) });
    const id = req(e, 'id');
    const label = e.getAttribute('label') ?? '';
    const key = label.trim().toLowerCase();
    if (!key) throw bad(`<axis id="${id}"> needs a label`, 'label');
    if (out[id]) throw bad(`duplicate axis id "${id}"`, 'id');
    if (labels.has(key)) throw bad(`duplicate axis label "${label}"`, 'label');
    const a = parsePair(req(e, 'a'), 'axis', 'a');
    const b = parsePair(req(e, 'b'), 'axis', 'b');
    if (Math.hypot(b.x - a.x, b.y - a.y) < MIN_WALL_LENGTH) {
      throw bad(`<axis id="${id}"> is shorter than ${MIN_WALL_LENGTH} m`, 'b');
    }
    labels.add(key);
    out[id] = { id, label, a, b };
  }
  return out;
}

function parseAssets(els: Element[]): Record<Id, Asset> | undefined {
  if (els.length === 0) return undefined;
  const out: Record<Id, Asset> = {};
  for (const e of els) {
    const id = req(e, 'id');
    const mime = req(e, 'mime');
    const data = req(e, 'data');
    if (out[id])
      throw new H3xParseError(`duplicate asset id "${id}"`, { element: 'asset', attribute: 'id' });
    if (!(ASSET_MIMES as readonly string[]).includes(mime)) {
      throw new H3xParseError(`<asset id="${id}"> has an unsupported mime "${mime}"`, {
        element: 'asset',
        attribute: 'mime',
      });
    }
    if (!data.startsWith(`data:${mime};base64,`)) {
      throw new H3xParseError(`<asset id="${id}"> data is not a base64 data URL of ${mime}`, {
        element: 'asset',
        attribute: 'data',
      });
    }
    const name = opt(e, 'name');
    out[id] = { id, mime, data, ...(name !== undefined ? { name } : {}) };
  }
  return out;
}

function parsePresets(
  els: Element[],
  assets: Record<Id, Asset> | undefined,
): Record<Id, ProjectPreset> | undefined {
  if (els.length === 0) return undefined;
  const out: Record<Id, ProjectPreset> = {};
  for (const e of els) {
    const bad = (message: string, attribute?: string): H3xParseError =>
      new H3xParseError(message, { element: 'preset', ...(attribute ? { attribute } : {}) });
    const id = req(e, 'id');
    if (out[id]) throw bad(`duplicate preset id "${id}"`, 'id');
    const mount = req(e, 'mount');
    if (mount !== 'floor' && mount !== 'wall' && mount !== 'ceiling') {
      throw bad(`<preset id="${id}"> mount must be floor, wall or ceiling`, 'mount');
    }
    const footprint = { w: num(e, 'w'), d: num(e, 'd'), h: num(e, 'h') };
    for (const k of ['w', 'd', 'h'] as const) {
      if (!(footprint[k] > 0)) throw bad(`<preset id="${id}"> ${k} must be above 0`, k);
    }
    const p: ProjectPreset = { id, mount, footprint };
    const name = opt(e, 'name');
    if (name !== undefined) p.name = name;
    const layer = opt(e, 'layer');
    if (layer !== undefined) {
      if (layer !== 'covering') throw bad(`<preset id="${id}"> layer must be covering`, 'layer');
      p.layer = layer;
    }
    const symbol = opt(e, 'symbol');
    if (symbol !== undefined) {
      if (!(ITEM_SYMBOLS as readonly string[]).includes(symbol)) {
        throw bad(`<preset id="${id}"> has an unknown symbol "${symbol}"`, 'symbol');
      }
      p.symbol = symbol as ItemSymbol;
    }
    if (e.getAttribute('elevation') !== null) p.elevation = num(e, 'elevation');
    if (e.getAttribute('resize-min') !== null || e.getAttribute('resize-max') !== null) {
      const min = positive(e, 'resize-min');
      const max = positive(e, 'resize-max');
      if (max < min) {
        throw new H3xParseError(`<preset> resize-max must not be below resize-min`, {
          element: 'preset',
          attribute: 'resize-max',
        });
      }
      p.resize = { min, max };
    }
    const files = children(e, 'assets')[0];
    if (files) {
      const fit = opt(files, 'fit');
      if (fit !== undefined && fit !== 'stretch' && fit !== 'uniform') {
        throw bad(`<preset id="${id}"> fit must be stretch or uniform`, 'fit');
      }
      const a: PresetAssets = {};
      for (const k of ['symbol', 'model'] as const) {
        const ref = opt(files, k);
        if (ref === undefined) continue;
        const assetId = assetIdOf(ref);
        if (assetId !== undefined && !assets?.[assetId]) {
          throw bad(`<preset id="${id}"> uses missing asset "${assetId}"`, k);
        }
        a[k] = ref;
      }
      if (fit !== undefined) a.fit = fit;
      p.assets = a;
    }
    out[id] = p;
  }
  return out;
}

function parseSite(e: Element): Site {
  const bad = (message: string): H3xParseError =>
    new H3xParseError(message, { element: 'site', attribute: 'points' });
  const points: Vec2[] = req(e, 'points')
    .split(/\s+/)
    .filter(Boolean)
    .map((pair) => parsePair(pair, 'site', 'points'));
  if (points.length < 3) throw bad('<site> needs at least 3 points');
  // CW input is reversed to CCW, keeping the first point first.
  const ccw = signedArea(points) < 0 ? [points[0]!, ...points.slice(1).reverse()] : points;
  return { id: 'site', points: ccw };
}

function parseFloor(fe: Element): Floor {
  const floor: Floor = {
    id: req(fe, 'id'),
    level: num(fe, 'level', 0),
    elevation: num(fe, 'elevation', 0),
    wallHeight: num(fe, 'wallHeight'),
    slabThickness: num(fe, 'slabThickness', DEFAULT_SLAB_THICKNESS),
    nodes: {},
    walls: {},
    openings: {},
    rooms: {},
    items: {},
    columns: {},
    stairs: {},
    roofs: {},
    dimensions: {},
    levelMarks: {},
    texts: {},
    images: {},
  };
  if (floor.slabThickness <= 0) {
    throw new H3xParseError(
      `<floor> attribute "slabThickness" must be positive: "${floor.slabThickness}"`,
      {
        element: 'floor',
        attribute: 'slabThickness',
      },
    );
  }
  const seen = new Set<Id>();
  const add = <T extends { id: Id }>(rec: Record<Id, T>, ent: T, element: string): void => {
    if (seen.has(ent.id)) {
      throw new H3xParseError(`duplicate id "${ent.id}" in floor ${floor.id}`, {
        element,
        attribute: 'id',
      });
    }
    seen.add(ent.id);
    rec[ent.id] = ent;
  };

  for (const e of Array.from(fe.children)) {
    switch (e.localName) {
      case 'node': {
        const n: PlanNode = { id: req(e, 'id'), x: num(e, 'x'), y: num(e, 'y') };
        add(floor.nodes, n, 'node');
        break;
      }
      case 'wall': {
        const w: Wall = {
          id: req(e, 'id'),
          a: req(e, 'a'),
          b: req(e, 'b'),
          thickness: num(e, 'thickness'),
          height: num(e, 'height', floor.wallHeight),
        };
        const fl = opt(e, 'finishLeft');
        const fr = opt(e, 'finishRight');
        if (fl !== undefined) w.finishLeft = fl;
        if (fr !== undefined) w.finishRight = fr;
        add(floor.walls, w, 'wall');
        break;
      }
      case 'opening': {
        const flip = e.getAttribute('flip');
        const raw: RawOpening = {
          id: req(e, 'id'),
          wall: req(e, 'wall'),
          preset: req(e, 'preset'),
          offset: num(e, 'offset'),
          width: num(e, 'width'),
          height: num(e, 'height'),
          sill: num(e, 'sill', 0),
          flip: flip === '1' || flip === 'true',
        };
        // The new attributes are cast; validateOpeningParams below rejects a bad value.
        const type = opt(e, 'type');
        const hinge = opt(e, 'hinge');
        const swing = opt(e, 'swing');
        if (type !== undefined) raw.type = type as OpeningType;
        if (hinge !== undefined) raw.hinge = hinge as Hinge;
        if (swing !== undefined) raw.swing = swing as Swing;
        if (e.hasAttribute('leaves')) raw.leaves = num(e, 'leaves');
        if (e.hasAttribute('split')) raw.split = num(e, 'split');
        const o = normalizeOpening(raw);
        if (!(o.width > 0)) {
          throw new H3xParseError(`<opening> attribute "width" must be above 0: "${o.width}"`, {
            element: 'opening',
            attribute: 'width',
          });
        }
        const [bad] = validateOpeningParams(o);
        if (bad) throw new H3xParseError(bad.message, { element: 'opening' });
        add(floor.openings, o, 'opening');
        break;
      }
      case 'room': {
        const r: Room = {
          id: req(e, 'id'),
          walls: req(e, 'walls').split(/\s+/).filter(Boolean),
          name: e.getAttribute('name') ?? '',
        };
        const ff = opt(e, 'floorFinish');
        if (ff !== undefined) r.floorFinish = ff;
        const rawHoles = opt(e, 'holes');
        if (rawHoles !== undefined) {
          const holes = rawHoles
            .split(';')
            .map((h) => h.split(/\s+/).filter(Boolean))
            .filter((h) => h.length > 0);
          if (holes.length > 0) r.holes = holes;
        }
        add(floor.rooms, r, 'room');
        break;
      }
      case 'item':
        add(floor.items, parseItem(e), 'item');
        break;
      case 'column':
        add(floor.columns, parseColumn(e), 'column');
        break;
      case 'stair':
        add(floor.stairs, parseStair(e), 'stair');
        break;
      case 'roof':
        add(floor.roofs, parseRoof(e), 'roof');
        break;
      case 'dimension':
        add(floor.dimensions, parseDimension(e), 'dimension');
        break;
      case 'image': {
        const im: FloorImage = {
          id: req(e, 'id'),
          href: req(e, 'href'),
          x: num(e, 'x'),
          y: num(e, 'y'),
          width: num(e, 'width'),
          height: num(e, 'height'),
          rotation: num(e, 'rotation', 0),
          opacity: num(e, 'opacity', DEFAULT_IMAGE_OPACITY),
        };
        if (!im.href || !(im.width > 0) || !(im.height > 0) || im.opacity < 0 || im.opacity > 1) {
          throw new H3xParseError(
            `<image id="${im.id}"> needs an href, a positive size and an opacity in [0, 1]`,
            { element: 'image' },
          );
        }
        add(floor.images, im, 'image');
        break;
      }
      case 'levelmark': {
        const m: LevelMark = { id: req(e, 'id'), x: num(e, 'x'), y: num(e, 'y') };
        if (e.getAttribute('value') !== null) m.value = num(e, 'value');
        add(floor.levelMarks, m, 'levelmark');
        break;
      }
      case 'note': {
        const t: TextNote = {
          id: req(e, 'id'),
          x: num(e, 'x'),
          y: num(e, 'y'),
          text: req(e, 'text'),
          size: num(e, 'size', DEFAULT_TEXT_SIZE),
          rotation: num(e, 'rotation', 0),
        };
        if (!t.text.trim() || !(t.size > 0)) {
          throw new H3xParseError(`<note id="${t.id}"> needs text and a positive size`, {
            element: 'note',
          });
        }
        add(floor.texts, t, 'note');
        break;
      }
      default:
        break; // unknown elements are ignored
    }
    // locked="true" on any lockable element.
    if (e.getAttribute('locked') === 'true') {
      const coll = (
        {
          wall: floor.walls,
          opening: floor.openings,
          item: floor.items,
          column: floor.columns,
          stair: floor.stairs,
          roof: floor.roofs,
          image: floor.images,
        } as Record<string, Record<string, { locked?: boolean }>>
      )[e.tagName];
      const ent = coll?.[e.getAttribute('id') ?? ''];
      if (ent) ent.locked = true;
    }
  }

  const bad = checkRefs(floor)[0];
  if (bad) throw new H3xParseError(bad.message, { element: bad.element, attribute: bad.attribute });
  if (Object.keys(floor.rooms).length === 0) {
    for (const d of detectRooms(floor)) {
      const id = createId();
      floor.rooms[id] = {
        id,
        walls: d.walls,
        name: '',
        ...(d.holes.length ? { holes: d.holes } : {}),
      };
    }
  } else {
    normalizeRoomOrientation(floor, (room, err, attribute) => {
      throw new H3xParseError(`room "${room.id}" ${attribute} do not form a loop: ${err.message}`, {
        element: 'room',
        attribute,
      });
    });
  }
  return floor;
}

export function projectFromXML(xml: string): Project {
  const dom = new DOMParser().parseFromString(xml, 'application/xml');
  const perr = dom.getElementsByTagName('parsererror')[0];
  if (perr) {
    throw new H3xParseError(`Malformed XML: ${(perr.textContent ?? '').trim().slice(0, 200)}`);
  }
  const root = dom.documentElement;
  if (root.localName !== 'h3x') {
    throw new H3xParseError(`Root element must be <h3x>, found <${root.localName}>`, {
      element: root.localName,
    });
  }
  const rawVersion = root.getAttribute('version');
  if (rawVersion === null) {
    throw new H3xParseError('<h3x> is missing attribute "version"', {
      element: 'h3x',
      attribute: 'version',
    });
  }
  const version = Number(rawVersion);
  if (!Number.isInteger(version) || version < 1) {
    throw new H3xParseError(`<h3x> version is not a valid integer: "${rawVersion}"`, {
      element: 'h3x',
      attribute: 'version',
    });
  }
  if (version > FORMAT_VERSION) throw new H3xVersionError(version);

  const unit = root.getAttribute('unit');
  if (unit !== null && unit !== 'm') {
    throw new H3xParseError(`<h3x> unit must be "m": "${unit}"`, {
      element: 'h3x',
      attribute: 'unit',
    });
  }

  const floorEls = children(root, 'floor');
  if (floorEls.length === 0) {
    throw new H3xParseError('<h3x> has no floor', { element: 'h3x' });
  }
  const metaEl = children(root, 'meta')[0];
  const siteEls = children(root, 'site');
  if (siteEls.length > 1) {
    throw new H3xParseError('<h3x> has more than one <site>', { element: 'site' });
  }
  const floors = floorEls.map(parseFloor);
  const floorIds = new Set<Id>();
  for (const f of floors) {
    if (floorIds.has(f.id)) {
      throw new H3xParseError(`duplicate floor id "${f.id}"`, {
        element: 'floor',
        attribute: 'id',
      });
    }
    floorIds.add(f.id);
  }
  const site = siteEls[0] ? parseSite(siteEls[0]) : undefined;
  const axes = parseAxes(children(root, 'axis'));
  const assets = parseAssets(children(root, 'asset'));
  const presets = parsePresets(children(root, 'preset'), assets);
  for (const f of floors) dropLostAnchors(f, axes);
  return {
    version,
    unit: 'm',
    meta: {
      name: metaEl?.getAttribute('name') ?? '',
      created: metaEl?.getAttribute('created') ?? '',
      ...(metaEl?.getAttribute('north') != null ? { north: num(metaEl, 'north') } : {}),
    },
    floors,
    ...(site ? { site } : {}),
    ...(axes ? { axes } : {}),
    ...(presets ? { presets } : {}),
    ...(assets ? { assets } : {}),
  };
}
