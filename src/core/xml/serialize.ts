import { FORMAT_VERSION, XML_DECIMALS } from '../constants';
import { H3xValidationError } from '../errors';
import { formatRoofEdge } from '../roofs/edges';
import type {
  Asset,
  ProjectPreset,
  Column,
  Dimension,
  Floor,
  GridAxis,
  Item,
  Project,
  Roof,
  Site,
  Stair,
  Vec2,
} from '../types';

export function fmt(n: number): string {
  const v = Number(n.toFixed(XML_DECIMALS));
  return (Object.is(v, -0) ? 0 : v).toString();
}

/** XML 1.0 forbids C0 controls (except tab, LF, CR), U+FFFE / U+FFFF and lone surrogates. */
const FORBIDDEN_XML_CHARS =
  // eslint-disable-next-line no-control-regex -- matching control characters is the point
  /[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

function esc(s: string): string {
  return s
    .replace(FORBIDDEN_XML_CHARS, '\uFFFD')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/\n/g, '&#10;')
    .replace(/\r/g, '&#13;')
    .replace(/\t/g, '&#9;');
}

type AttrValue = string | number | undefined;

function el(name: string, attrs: Array<[string, AttrValue]>, children?: string[]): string {
  for (const [k, v] of attrs) {
    if (typeof v === 'number' && !Number.isFinite(v)) {
      const id = attrs[0]?.[0] === 'id' ? String(attrs[0][1]) : name;
      throw new H3xValidationError([
        {
          code: 'non-finite-number',
          ids: [id],
          message: `<${name}> attribute "${k}" of "${id}" is not a finite number`,
        },
      ]);
    }
  }
  const a = attrs
    .filter((p): p is [string, string | number] => p[1] !== undefined)
    .map(([k, v]) => ` ${k}="${esc(typeof v === 'number' ? fmt(v) : v)}"`)
    .join('');
  return children ? `<${name}${a}>\n${children.join('\n')}\n</${name}>` : `<${name}${a}/>`;
}

const byId = <T extends { id: string }>(rec: Record<string, T>): T[] =>
  Object.values(rec).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

function itemEl(i: Item): string {
  const head: Array<[string, AttrValue]> = [
    ['id', i.id],
    ['preset', i.preset],
    ['variant', i.variant],
    ['mount', i.mount],
    ['locked', i.locked ? 'true' : undefined],
    ['width', i.width],
  ];
  if (i.mount === 'wall') {
    return el('item', [
      ...head,
      ['wall', i.wall],
      ['side', i.side],
      ['offset', i.offset],
      ['elevation', i.elevation],
    ]);
  }
  return el('item', [...head, ['x', i.x], ['y', i.y], ['rotation', i.rotation]]);
}

function columnEl(c: Column): string {
  return el('column', [
    ['id', c.id],
    ['x', c.x],
    ['y', c.y],
    ['shape', c.shape],
    ['width', c.width],
    ['depth', c.depth],
    ['rotation', c.rotation],
    ['height', c.height],
    ['locked', c.locked ? 'true' : undefined],
  ]);
}

function stairEl(s: Stair): string {
  return el('stair', [
    ['id', s.id],
    ['x', s.x],
    ['y', s.y],
    ['width', s.width],
    ['depth', s.depth],
    ['rotation', s.rotation],
    ['type', s.type],
    ['turn', s.turn],
    ['hand', s.hand],
    ['flightWidth', s.flightWidth],
    ['locked', s.locked ? 'true' : undefined],
  ]);
}

const pts = (ps: Vec2[]): string => ps.map((p) => `${fmt(p.x)},${fmt(p.y)}`).join(' ');

/** Overrides naming a wall / room missing from the floor are dropped (lazy cleanup). */
function roofEl(r: Roof, f: Floor): string {
  const attrs: Array<[string, AttrValue]> = [
    ['id', r.id],
    ['kind', r.kind],
    ['preset', r.preset],
    ['follow', r.follow ? '1' : '0'],
  ];
  if (r.follow) {
    attrs.push(['rooms', (r.rooms ?? []).filter((id) => f.rooms[id]).join(' ')]);
    const kept = Object.entries(r.wallEdges ?? {})
      .filter(([w]) => f.walls[w])
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    if (kept.length > 0) {
      attrs.push(['wallEdges', kept.map(([w, e]) => `${w}:${formatRoofEdge(e)}`).join(' ')]);
    }
  } else {
    attrs.push(['points', pts(r.points ?? [])]);
    if (r.holes?.length) attrs.push(['holes', r.holes.map(pts).join(';')]);
    if (r.edges) attrs.push(['edges', r.edges.map(formatRoofEdge).join(' ')]);
    if (r.holeEdges?.length) {
      attrs.push(['holeEdges', r.holeEdges.map((h) => h.map(formatRoofEdge).join(' ')).join(';')]);
    }
  }
  attrs.push(
    ['pitch', r.pitch === 30 ? undefined : r.pitch],
    ['breakHeight', r.breakHeight],
    ['upperPitch', r.upperPitch],
    ['base', r.base === 0 ? undefined : r.base],
    ['overhang', r.overhang === 0.5 ? undefined : r.overhang],
    ['gableOverhang', r.gableOverhang === 0.3 ? undefined : r.gableOverhang],
    ['thickness', r.thickness === 0.1 ? undefined : r.thickness],
    ['material', r.material === 'tile' ? undefined : r.material],
    ['parapet', r.parapet],
    ['supports', r.supports],
    ['postSize', r.postSize],
    ['postSpacing', r.postSpacing],
    ['locked', r.locked ? 'true' : undefined],
  );
  return el('roof', attrs);
}

const pair = (p: Vec2): string => `${fmt(p.x)},${fmt(p.y)}`;

function dimensionEl(d: Dimension): string {
  return el('dimension', [
    ['id', d.id],
    ['a', pair(d.a)],
    ['b', pair(d.b)],
    ['offset', d.offset],
    ['anode', d.a.node],
    ['aaxes', d.a.axes?.join(' ')],
    ['bnode', d.b.node],
    ['baxes', d.b.axes?.join(' ')],
  ]);
}

function axisEl(x: GridAxis): string {
  for (const v of [x.a.x, x.a.y, x.b.x, x.b.y]) {
    if (!Number.isFinite(v)) {
      throw new H3xValidationError([
        {
          code: 'non-finite-number',
          ids: [x.id],
          message: `<axis> "${x.id}" has a non-finite point`,
        },
      ]);
    }
  }
  return el('axis', [
    ['id', x.id],
    ['label', x.label],
    ['a', pair(x.a)],
    ['b', pair(x.b)],
  ]);
}

function siteEl(s: Site): string {
  for (const p of s.points) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) {
      throw new H3xValidationError([
        {
          code: 'non-finite-number',
          ids: ['site'],
          message: '<site> attribute "points" is not a finite number',
        },
      ]);
    }
  }
  return el('site', [['points', s.points.map((p) => `${fmt(p.x)},${fmt(p.y)}`).join(' ')]]);
}

function floorEl(f: Floor): string {
  const kids = [
    ...byId(f.nodes).map((n) =>
      el('node', [
        ['id', n.id],
        ['x', n.x],
        ['y', n.y],
      ]),
    ),
    ...byId(f.walls).map((w) =>
      el('wall', [
        ['id', w.id],
        ['a', w.a],
        ['b', w.b],
        ['thickness', w.thickness],
        ['height', w.height],
        ['finishLeft', w.finishLeft],
        ['finishRight', w.finishRight],
        ['locked', w.locked ? 'true' : undefined],
      ]),
    ),
    ...byId(f.openings).map((o) =>
      el('opening', [
        ['id', o.id],
        ['wall', o.wall],
        ['preset', o.preset],
        ['offset', o.offset],
        ['width', o.width],
        ['height', o.height],
        ['sill', o.sill],
        ['type', o.type],
        ['hinge', o.hinge === 'a' ? undefined : o.hinge],
        ['swing', o.swing === 'left' ? undefined : o.swing],
        ['leaves', o.leaves],
        ['split', o.split],
        ['locked', o.locked ? 'true' : undefined],
      ]),
    ),
    ...byId(f.rooms).map((r) =>
      el('room', [
        ['id', r.id],
        ['walls', r.walls.join(' ')],
        ['holes', r.holes?.length ? r.holes.map((h) => h.join(' ')).join('; ') : undefined],
        ['name', r.name],
        ['floorFinish', r.floorFinish],
      ]),
    ),
    ...byId(f.items).map(itemEl),
    ...byId(f.columns).map(columnEl),
    ...byId(f.stairs).map(stairEl),
    ...byId(f.roofs).map((r) => roofEl(r, f)),
    ...byId(f.images).map((im) =>
      el('image', [
        ['id', im.id],
        ['href', im.href],
        ['x', im.x],
        ['y', im.y],
        ['width', im.width],
        ['height', im.height],
        ['rotation', im.rotation],
        ['opacity', im.opacity],
        ['locked', im.locked ? 'true' : undefined],
      ]),
    ),
    ...byId(f.dimensions).map(dimensionEl),
    ...byId(f.levelMarks).map((m) =>
      el('levelmark', [
        ['id', m.id],
        ['x', m.x],
        ['y', m.y],
        ['value', m.value],
      ]),
    ),
    ...byId(f.texts).map((t) =>
      el('note', [
        ['id', t.id],
        ['x', t.x],
        ['y', t.y],
        ['text', t.text],
        ['size', t.size],
        ['rotation', t.rotation],
      ]),
    ),
  ];
  return el(
    'floor',
    [
      ['id', f.id],
      ['level', f.level],
      ['elevation', f.elevation],
      ['wallHeight', f.wallHeight],
      ['slabThickness', f.slabThickness],
    ],
    kids.length ? kids : undefined,
  );
}

function indentXml(xml: string): string {
  let depth = 0;
  return xml
    .split('\n')
    .map((line) => {
      if (line.startsWith('</')) depth--;
      const out = '  '.repeat(Math.max(depth, 0)) + line;
      if (line.startsWith('<') && !line.startsWith('</') && !line.endsWith('/>')) depth++;
      return out;
    })
    .join('\n');
}

function assetEl(a: Asset): string {
  return el('asset', [
    ['id', a.id],
    ['mime', a.mime],
    ['name', a.name],
    ['data', a.data],
  ]);
}

function presetEl(p: ProjectPreset): string {
  const files = p.assets;
  const kids =
    files && (files.symbol !== undefined || files.model !== undefined || files.fit !== undefined)
      ? [
          el('assets', [
            ['symbol', files.symbol],
            ['model', files.model],
            ['fit', files.fit],
          ]),
        ]
      : undefined;
  return el(
    'preset',
    [
      ['id', p.id],
      ['name', p.name],
      ['mount', p.mount],
      ['w', p.footprint.w],
      ['d', p.footprint.d],
      ['h', p.footprint.h],
      ['layer', p.layer],
      ['symbol', p.symbol],
      ['elevation', p.elevation],
      ['resize-min', p.resize?.min],
      ['resize-max', p.resize?.max],
    ],
    kids,
  );
}

export function projectToXML(p: Project, opts: { pretty?: boolean } = {}): string {
  const body = [
    el('meta', [
      ['name', p.meta.name],
      ['created', p.meta.created],
      ['north', p.meta.north],
    ]),
    ...(p.site ? [siteEl(p.site)] : []),
    ...byId(p.axes ?? {}).map(axisEl),
    ...byId(p.assets ?? {}).map(assetEl),
    ...byId(p.presets ?? {}).map(presetEl),
    ...p.floors.map(floorEl),
  ];
  const root = `<h3x version="${p.version ?? FORMAT_VERSION}" unit="${esc(p.unit)}">\n${body.join('\n')}\n</h3x>`;
  return opts.pretty ? indentXml(root) : root.replace(/\n/g, '');
}
