// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { H3xDocument, ITEM_PRESETS, addItem, type ItemSymbol, type Project } from '../../src/core';
import { H3xPlan } from '../../src/plan/H3xPlan';
import { itemFrame, itemSymbolPaths } from '../../src/plan/items';
import { oneRoomFloor, testPresets } from '../fixtures/floors';

/** Every coordinate pair in path data, arc radii and flags skipped. */
function points(d: string): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let at: [number, number] = [0, 0];
  for (const seg of d.match(/[MLHVAZ][^MLHVAZ]*/g) ?? []) {
    const nums = (seg.slice(1).match(/-?\d+(\.\d+)?(e-?\d+)?/g) ?? []).map(Number);
    if (seg[0] === 'M' || seg[0] === 'L') at = [nums[0]!, nums[1]!];
    else if (seg[0] === 'H') at = [nums[0]!, at[1]];
    else if (seg[0] === 'V') at = [at[0], nums[0]!];
    else if (seg[0] === 'A') at = [nums[5]!, nums[6]!];
    else continue;
    out.push(at);
  }
  return out;
}

describe('itemSymbolPaths', () => {
  const symbols = new Set(Object.values(ITEM_PRESETS).map((p) => p.symbol!));

  it('draws every built-in symbol inside its footprint', () => {
    for (const p of Object.values(ITEM_PRESETS)) {
      const { w, d } = p.footprint;
      const path = itemSymbolPaths(p.symbol, w, d);
      expect(path, p.symbol).not.toBe('');
      expect(path, p.symbol).not.toMatch(/NaN|Infinity/);
      // Outlet and switch marks stand out in front of their 2 cm plates.
      const front = p.symbol === 'outlet' || p.symbol === 'switch' ? w : 0;
      for (const [x, y] of points(path)) {
        expect(Math.abs(x), `${p.symbol} x`).toBeLessThanOrEqual(w / 2 + 1e-9);
        expect(y, `${p.symbol} y`).toBeGreaterThanOrEqual(-d / 2 - 1e-9);
        expect(y, `${p.symbol} y`).toBeLessThanOrEqual(d / 2 + front + 1e-9);
      }
    }
    expect(symbols.size).toBe(13);
  });

  it('fits the symbol to the size it is given', () => {
    const small = points(itemSymbolPaths('rug', 1, 1));
    const big = points(itemSymbolPaths('rug', 3, 2));
    expect(Math.max(...small.map((p) => p[0]))).toBeLessThan(0.5);
    expect(Math.max(...big.map((p) => p[0]))).toBeGreaterThan(1.4);
  });

  it('draws nothing for an unknown or missing symbol', () => {
    expect(itemSymbolPaths(undefined, 1, 1)).toBe('');
    expect(itemSymbolPaths('nope' as ItemSymbol, 1, 1)).toBe('');
  });

  it('splits sofas into seats and counters into sink and hob by width', () => {
    const lines = (s: string) => (s.match(/M/g) ?? []).length;
    expect(lines(itemSymbolPaths('sofa', 2.1, 0.9))).toBe(5);
    expect(lines(itemSymbolPaths('sofa', 0.8, 0.9))).toBe(3);
    expect(lines(itemSymbolPaths('counter', 2.4, 0.6))).toBe(5);
    expect(lines(itemSymbolPaths('counter', 0.8, 0.6))).toBe(1);
  });
});

describe('itemFrame', () => {
  it('reads centre, axes and size from footprint corners', () => {
    // A 2 x 1 footprint turned 90°: width along +y, front along -x.
    const f = itemFrame([
      { x: 5.5, y: 2 },
      { x: 5.5, y: 4 },
      { x: 4.5, y: 4 },
      { x: 4.5, y: 2 },
    ]);
    expect(f.w).toBeCloseTo(2);
    expect(f.d).toBeCloseTo(1);
    expect(f.transform).toBe('matrix(0,1,-1,0,5,3)');
  });
});

let plans: H3xPlan[] = [];
function planOf() {
  const el = document.createElement('div');
  Object.defineProperty(el, 'clientWidth', { configurable: true, value: 800 });
  Object.defineProperty(el, 'clientHeight', { configurable: true, value: 600 });
  document.body.appendChild(el);
  const doc = H3xDocument.fromProject(
    {
      version: 1,
      unit: 'm',
      meta: { name: 't', created: '' },
      floors: [oneRoomFloor()],
    } as Project,
    { presets: testPresets },
  );
  const plan = new H3xPlan(el, doc);
  plans.push(plan);
  return { plan, doc };
}
afterEach(() => {
  for (const p of plans) p.dispose();
  plans = [];
});

function itemG(plan: H3xPlan, id: string) {
  return plan.svg.querySelector(`[data-h3x-kind="item"][data-h3x-id="${id}"]`)!;
}
function matrix(t: string): number[] {
  return t.slice(7, -1).split(',').map(Number);
}

describe('item element', () => {
  it('draws the outline and the preset symbol in the item frame', () => {
    const { plan, doc } = planOf();
    const cmd = addItem({ mount: 'floor', preset: 'bed-double-01', x: 2, y: 2, rotation: 0 });
    doc.execute(cmd);
    const [poly, path] = Array.from(itemG(plan, cmd.createdId).children);
    expect(poly!.tagName).toBe('polygon');
    expect(path!.getAttribute('d')).toBe(itemSymbolPaths('bed', 1.6, 2));
    expect(matrix(path!.getAttribute('transform')!)).toEqual([1, 0, 0, 1, 2, 2]);
  });

  it('turns the symbol with the item and follows a move', () => {
    const { plan, doc } = planOf();
    const cmd = addItem({ mount: 'floor', preset: 'wc-01', x: 1, y: 1, rotation: Math.PI / 2 });
    doc.execute(cmd);
    const path = itemG(plan, cmd.createdId).children[1]!;
    const m = matrix(path.getAttribute('transform')!);
    expect(m[0]).toBeCloseTo(0);
    expect(m[1]).toBeCloseTo(1);
    expect(m[4]).toBeCloseTo(1);
    expect(m[5]).toBeCloseTo(1);
  });

  it('faces a wall item away from its wall', () => {
    const { plan, doc } = planOf();
    const cmd = addItem({
      mount: 'wall',
      preset: 'basin-01',
      wall: 'w1',
      side: 'left',
      offset: 2.5,
      elevation: 0.85,
    });
    doc.execute(cmd);
    const path = itemG(plan, cmd.createdId).children[1]!;
    const m = matrix(path.getAttribute('transform')!);
    // w1 runs (0,0) -> (4,0) with the room on its left (+y): the front points +y.
    expect(m[2]).toBeCloseTo(0);
    expect(m[3]).toBeCloseTo(1);
    expect(m[4]).toBeCloseTo(2.5);
    expect(m[5]).toBeGreaterThan(0);
  });

  it('draws only the outline for a preset without a symbol', () => {
    const { plan, doc } = planOf();
    const cmd = addItem({ mount: 'floor', preset: 'sofa-3s-01', x: 2, y: 2, rotation: 0 });
    doc.execute(cmd);
    const [poly, path] = Array.from(itemG(plan, cmd.createdId).children);
    expect(poly!.getAttribute('points')).not.toBe('');
    expect(path!.getAttribute('d')).toBe('');
  });
});
