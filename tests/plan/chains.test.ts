// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { H3xDocument, addAxis, type Floor, type Project } from '../../src/core';
import { computeJoins } from '../../src/shared/walls/joins';
import { dimensionChains } from '../../src/plan/chains';
import { H3xPlan } from '../../src/plan/H3xPlan';
import { oneRoomFloor, testPresets } from '../fixtures/floors';

const chains = (floor: Floor, axes = {}) =>
  dimensionChains(floor, axes, computeJoins(floor).corners);
const row = (rows: ReturnType<typeof chains>, side: string, n: number) =>
  rows.find((r) => r.side === side && r.row === n);

describe('dimensionChains', () => {
  it('builds rows on the four sides of the wall outline', () => {
    const f = oneRoomFloor();
    const rows = chains(f);
    const t = f.walls.w1!.thickness / 2;
    for (const side of ['bottom', 'top', 'left', 'right']) {
      expect(row(rows, side, 3)!.ticks).toEqual([-t, 4 + t]);
    }
    expect(row(rows, 'bottom', 3)!.edge).toBeCloseTo(-t);
    expect(row(rows, 'top', 3)!.edge).toBeCloseTo(4 + t);
  });

  it('row 1 has the jambs of openings on the walls facing that side', () => {
    const f = oneRoomFloor();
    const o = Object.values(f.openings)[0]!;
    const wall = f.walls[o.wall]!;
    const rows = chains(f);
    const sideOf: Record<string, string> = { w1: 'bottom', w2: 'right', w3: 'top', w4: 'left' };
    const r1 = row(rows, sideOf[wall.id]!, 1)!;
    expect(r1.ticks.length).toBeGreaterThanOrEqual(4); // two outer corners + two jambs
    const other = ['bottom', 'right', 'top', 'left'].find(
      (s) => s !== sideOf[wall.id] && !row(rows, s, 1),
    );
    expect(other).toBeDefined(); // a plain side has no row 1 (it would repeat the overall row)
  });

  it('row 2 only with two or more axes across the side', () => {
    const f = oneRoomFloor();
    const one = { v: { id: 'v', label: '1', a: { x: 0, y: -1 }, b: { x: 0, y: 5 } } };
    expect(row(chains(f, one), 'bottom', 2)).toBeUndefined();
    const two = { ...one, w: { id: 'w', label: '2', a: { x: 4, y: -1 }, b: { x: 4, y: 5 } } };
    expect(row(chains(f, two), 'bottom', 2)!.ticks).toEqual([0, 4]);
    expect(row(chains(f, two), 'left', 2)).toBeUndefined(); // vertical axes do not cross left / right
  });

  it('an empty floor gives no rows', () => {
    const f = oneRoomFloor();
    f.nodes = {};
    f.walls = {};
    f.rooms = {};
    f.openings = {};
    expect(chains(f)).toEqual([]);
  });
});

let plans: H3xPlan[] = [];
afterEach(() => {
  for (const p of plans) p.dispose();
  plans = [];
});

describe('chains in the plan', () => {
  it('toggles chains and hides the automatic exterior wall labels', () => {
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
    doc.execute(addAxis('1', { x: 0, y: -1 }, { x: 0, y: 5 }));
    doc.execute(addAxis('2', { x: 4, y: -1 }, { x: 4, y: 5 }));
    const plan = new H3xPlan(el, doc);
    plans.push(plan);
    plan.fitToContent();
    const labels = () => plan.dimensionRects().size;
    expect(labels()).toBe(4);
    expect(plan.dimensionChains).toBe(false);
    plan.setDimensionChains(true);
    expect(plan.dimensionChains).toBe(true);
    expect(labels()).toBe(0);
    const chainEls = plan.svg.querySelectorAll('[data-h3x-chain]');
    expect(chainEls.length).toBeGreaterThanOrEqual(5); // 4 overall + axes row
    const texts = Array.from(plan.svg.querySelectorAll('[data-h3x-chain] text')).map(
      (t) => t.textContent,
    );
    expect(texts).toContain('4.00');
    expect(plan.svg.innerHTML).not.toContain('NaN');
    plan.select({ kind: 'wall', id: 'w1' });
    expect(labels()).toBe(1);
    plan.setDimensionChains(false);
    expect(plan.svg.querySelectorAll('[data-h3x-chain]')).toHaveLength(0);
  });
});
