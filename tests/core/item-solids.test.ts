import { describe, expect, it } from 'vitest';
import {
  ITEM_PRESETS,
  createPresetResolver,
  itemFootprint,
  itemBox,
  itemSolids,
  type Floor,
  type Item,
  type ItemSolid,
  type Vec2,
} from '../../src/core';
import { oneRoomFloor } from '../fixtures/floors';

const presets = createPresetResolver();
const EPS = 1e-9;

function floorOf(): Floor {
  const f = oneRoomFloor();
  f.openings = {};
  return f;
}

/** Corners of a solid's plan rectangle (a cylinder's bounding square). */
function corners(s: ItemSolid): Vec2[] {
  const c = Math.cos(s.rotation);
  const n = Math.sin(s.rotation);
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([a, b]) => {
    const x = (a! * s.w) / 2;
    const y = (b! * s.d) / 2;
    return { x: s.centre.x + x * c - y * n, y: s.centre.y + x * n + y * c };
  });
}

/** Local (along width, along depth) coordinates of `p` in the footprint's frame. */
function local(fp: Vec2[], p: Vec2): { x: number; y: number; w: number; d: number } {
  const [p0, p1, , p3] = fp as [Vec2, Vec2, Vec2, Vec2];
  const w = Math.hypot(p1.x - p0.x, p1.y - p0.y);
  const d = Math.hypot(p3.x - p0.x, p3.y - p0.y);
  const u = { x: (p1.x - p0.x) / w, y: (p1.y - p0.y) / w };
  const v = { x: (p3.x - p0.x) / d, y: (p3.y - p0.y) / d };
  const q = { x: p.x - p0.x, y: p.y - p0.y };
  return { x: q.x * u.x + q.y * u.y, y: q.x * v.x + q.y * v.y, w, d };
}

function expectInside(item: Item, floor: Floor, base: number, label: string): ItemSolid[] {
  const fp = itemFootprint(item, floor, presets)!;
  const h = presets(item.preset)!.footprint.h;
  const solids = itemSolids(item, floor, presets);
  expect(solids.length, label).toBeGreaterThan(0);
  for (const s of solids) {
    expect(Number.isFinite(s.w + s.d + s.z0 + s.z1 + s.centre.x + s.centre.y), label).toBe(true);
    expect(s.w > 0 && s.d > 0 && s.z1 > s.z0, label).toBe(true);
    expect(s.z0, label).toBeGreaterThanOrEqual(base - EPS);
    expect(s.z1, label).toBeLessThanOrEqual(base + h + EPS);
    for (const p of corners(s)) {
      const l = local(fp, p);
      expect(l.x, `${label} x`).toBeGreaterThanOrEqual(-1e-6);
      expect(l.x, `${label} x`).toBeLessThanOrEqual(l.w + 1e-6);
      expect(l.y, `${label} y`).toBeGreaterThanOrEqual(-1e-6);
      expect(l.y, `${label} y`).toBeLessThanOrEqual(l.d + 1e-6);
    }
  }
  return solids;
}

describe('itemSolids', () => {
  it('builds every built-in preset inside its footprint and height', () => {
    const floor = floorOf();
    for (const [id, info] of Object.entries(ITEM_PRESETS)) {
      if (info.mount === 'wall') {
        const item: Item = {
          id: 'i',
          mount: 'wall',
          preset: id,
          wall: 'w1',
          side: 'left',
          offset: 2,
          elevation: 0.4,
        };
        expectInside(item, floor, 0.4, id);
      } else if (info.mount === 'ceiling') {
        const item: Item = { id: 'i', mount: 'ceiling', preset: id, x: 2, y: 2, rotation: 0.3 };
        expectInside(item, floor, floor.wallHeight - info.footprint.h, id);
      } else if (info.mount === 'floor') {
        const item: Item = { id: 'i', mount: 'floor', preset: id, x: 2, y: 2, rotation: 0.3 };
        expectInside(item, floor, 0, id);
      }
    }
  });

  it('gives each symbol more than one part and a light role to the ceiling light', () => {
    const floor = floorOf();
    const at = (preset: string): ItemSolid[] =>
      itemSolids({ id: 'i', mount: 'floor', preset, x: 2, y: 2, rotation: 0 }, floor, presets);
    expect(at('bed-double-01').length).toBeGreaterThan(2);
    expect(at('sofa-3s-01').length).toBeGreaterThan(3);
    expect(at('table-dining-01').filter((s) => s.role === 'wood').length).toBe(5);
    const light = itemSolids(
      { id: 'i', mount: 'ceiling', preset: 'light-ceiling-01', x: 2, y: 2, rotation: 0 },
      floor,
      presets,
    );
    expect(light.some((s) => s.role === 'light')).toBe(true);
    // The ceiling light touches the ceiling.
    expect(Math.max(...light.map((s) => s.z1))).toBeCloseTo(floor.wallHeight);
  });

  it('turns parts with the item and keeps wall items on the right face', () => {
    const floor = floorOf();
    const solids = itemSolids(
      { id: 'i', mount: 'floor', preset: 'wardrobe-01', x: 2, y: 2, rotation: Math.PI / 2 },
      floor,
      presets,
    );
    for (const s of solids) expect(Math.cos(s.rotation)).toBeCloseTo(0);
    for (const side of ['left', 'right'] as const) {
      const wall: Item = {
        id: 'i',
        mount: 'wall',
        preset: 'basin-01',
        wall: 'w1',
        side,
        offset: 2,
        elevation: 0,
      };
      const ss = expectInside(wall, floor, 0, side);
      const sign = side === 'left' ? 1 : -1;
      for (const s of ss) expect(s.centre.y * sign).toBeGreaterThan(0.1 - EPS);
    }
  });

  it('falls back to one box for a preset without a symbol, and nothing when unresolved', () => {
    const floor = floorOf();
    const host = createPresetResolver((id) =>
      id === 'crate' ? { mount: 'floor', footprint: { w: 1, d: 0.5, h: 0.4 } } : undefined,
    );
    const crate = itemSolids(
      { id: 'i', mount: 'floor', preset: 'crate', x: 1, y: 1, rotation: 0 },
      floor,
      host,
    );
    expect(crate).toEqual([
      {
        role: 'plastic',
        shape: 'box',
        centre: { x: 1, y: 1 },
        w: 1,
        d: 0.5,
        rotation: 0,
        z0: 0,
        z1: 0.4,
      },
    ]);
    expect(
      itemSolids({ id: 'i', mount: 'floor', preset: 'nope', x: 1, y: 1, rotation: 0 }, floor, host),
    ).toEqual([]);
    expect(
      itemSolids(
        {
          id: 'i',
          mount: 'wall',
          preset: 'switch-01',
          wall: 'gone',
          side: 'left',
          offset: 1,
          elevation: 1,
        },
        floor,
        host,
      ),
    ).toEqual([]);
  });

  it('stays finite for zero or huge host footprints', () => {
    const floor = floorOf();
    for (const fp of [
      { w: 0, d: 0, h: 0 },
      { w: 500, d: 300, h: 50 },
    ]) {
      const host = createPresetResolver((id) =>
        id === 'x' ? { mount: 'floor', footprint: fp, symbol: 'sofa' } : undefined,
      );
      const ss = itemSolids(
        { id: 'i', mount: 'floor', preset: 'x', x: 1, y: 1, rotation: 0 },
        floor,
        host,
      );
      for (const s of ss) expect(Number.isFinite(s.w + s.d + s.z0 + s.z1)).toBe(true);
    }
  });
});

describe('itemBox', () => {
  const near = (a: Vec2, b: Vec2) => {
    expect(a.x).toBeCloseTo(b.x, 9);
    expect(a.y).toBeCloseTo(b.y, 9);
  };

  it('gives a floor item its box and front (+y at rotation 0, turned with it)', () => {
    const f = floorOf();
    const item = { id: 'i', mount: 'floor', preset: 'sofa-3s-01', x: 2, y: 2, rotation: 0 } as Item;
    const b = itemBox(item, f, presets)!;
    const fp = presets('sofa-3s-01')!.footprint;
    [b.w, b.d, b.z0, b.z1].forEach((n, i) => expect(n).toBeCloseTo([fp.w, fp.d, 0, fp.h][i]!, 9));
    near(b.centre, { x: 2, y: 2 });
    near(b.front, { x: 0, y: 1 });
    near(itemBox({ ...item, rotation: Math.PI / 2 } as Item, f, presets)!.front, { x: -1, y: 0 });
  });

  it('faces a wall item away from its wall on either side', () => {
    const f = floorOf();
    for (const [side, y] of [
      ['left', 1],
      ['right', -1],
    ] as const) {
      const item = {
        id: 'i',
        mount: 'wall',
        preset: 'outlet-01',
        wall: 'w1',
        side,
        offset: 2,
        elevation: 0.3,
      } as Item;
      const b = itemBox(item, f, presets)!;
      near(b.front, { x: 0, y });
      expect(b.z0).toBe(0.3);
    }
  });

  it('hangs a ceiling item from the ceiling and is undefined for unknown presets', () => {
    const f = floorOf();
    const item = {
      id: 'i',
      mount: 'ceiling',
      preset: 'light-ceiling-01',
      x: 2,
      y: 2,
      rotation: 0,
    } as Item;
    const b = itemBox(item, f, presets)!;
    expect(b.z1).toBeCloseTo(f.wallHeight, 9);
    expect(itemBox({ ...item, preset: 'nope' } as Item, f, presets)).toBeUndefined();
  });
});
