// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { H3xDocument, type Item, type Project, type Vec2 } from '../../src/core';
import { H3xPlan } from '../../src/plan/H3xPlan';
import { ItemTool } from '../../src/plan/tools/ItemTool';
import { ItemTool as Exported } from '../../src/plan';
import { itemSymbolPaths } from '../../src/plan/items';
import { oneRoomFloor, testPresets } from '../fixtures/floors';

let plans: H3xPlan[] = [];
function makePlan(tool: ItemTool): H3xPlan {
  const el = document.createElement('div');
  Object.defineProperty(el, 'clientWidth', { configurable: true, value: 800 });
  Object.defineProperty(el, 'clientHeight', { configurable: true, value: 600 });
  document.body.appendChild(el);
  const doc = H3xDocument.fromProject(
    {
      version: 1,
      unit: 'm',
      meta: { name: 't', created: '2026-01-01T00:00:00Z' },
      floors: [oneRoomFloor()],
    } as Project,
    { presets: testPresets },
  );
  const plan = new H3xPlan(el, doc, { tool });
  plans.push(plan);
  return plan;
}
afterEach(() => {
  for (const p of plans) p.dispose();
  plans = [];
});

function fire(plan: H3xPlan, type: string, p: Vec2, mods: { altKey?: boolean } = {}): void {
  const s = plan.planToScreen(p);
  const e = new MouseEvent(type, {
    clientX: s.x,
    clientY: s.y,
    button: 0,
    bubbles: true,
    cancelable: true,
    ...mods,
  });
  Object.defineProperty(e, 'pointerId', { value: 1 });
  plan.svg.dispatchEvent(e);
}
function click(plan: H3xPlan, p: Vec2, mods: { altKey?: boolean } = {}): void {
  fire(plan, 'pointermove', p, mods);
  fire(plan, 'pointerdown', p, mods);
  fire(plan, 'pointerup', p, mods);
}
function key(plan: H3xPlan, k: string): KeyboardEvent {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
  plan.svg.dispatchEvent(e);
  return e;
}
const ghost = (plan: H3xPlan) => plan.svg.querySelector('.h3x-plan-ghost');
const items = (plan: H3xPlan): Item[] => Object.values(plan.doc.floor.items);

describe('ItemTool', () => {
  it('is exported from the plan entry', () => {
    expect(Exported).toBe(ItemTool);
  });

  it('shows a ghost with the symbol and places a floor item on click', () => {
    const plan = makePlan(new ItemTool({ preset: 'bed-double-01' }));
    fire(plan, 'pointermove', { x: 2, y: 2 });
    const g = ghost(plan)!;
    expect(g).not.toBeNull();
    expect(g.classList.contains('h3x-plan-invalid')).toBe(false);
    const symbol = Array.from(g.querySelectorAll('path')).map((p) => p.getAttribute('d'));
    expect(symbol).toContain(itemSymbolPaths('bed', 1.6, 2));

    click(plan, { x: 2, y: 2 });
    const [item] = items(plan);
    expect(item).toMatchObject({
      mount: 'floor',
      preset: 'bed-double-01',
      x: 2,
      y: 2,
      rotation: 0,
    });
    expect(plan.selection).toEqual({ kind: 'item', id: item!.id });
    expect(ghost(plan)).toBeNull();
  });

  it('turns floor items by 90° with Space', () => {
    const plan = makePlan(new ItemTool({ preset: 'sofa-3s-01' }));
    fire(plan, 'pointermove', { x: 2, y: 2 });
    expect(key(plan, ' ').defaultPrevented).toBe(true);
    click(plan, { x: 2, y: 2 });
    expect((items(plan)[0] as { rotation: number }).rotation).toBeCloseTo(Math.PI / 2);
  });

  it('snaps to the grid unless Alt is held', () => {
    const plan = makePlan(new ItemTool({ preset: 'chair-01' }));
    click(plan, { x: 1.513, y: 2.027 }, { altKey: true });
    click(plan, { x: 2.513, y: 2.027 });
    const [free, snapped] = items(plan) as Array<{ x: number; y: number }>;
    expect(free!.x).toBeCloseTo(1.513, 2);
    expect(free!.y).toBeCloseTo(2.027, 2);
    expect(snapped!.x).toBeCloseTo(2.5);
    expect(snapped!.y).toBeCloseTo(2.05);
  });

  it('refuses a place where the item would collide, with a red ghost', () => {
    const plan = makePlan(new ItemTool({ preset: 'bed-double-01' }));
    click(plan, { x: 2, y: 2 });
    fire(plan, 'pointermove', { x: 2.2, y: 2 });
    expect(ghost(plan)!.classList.contains('h3x-plan-invalid')).toBe(true);
    click(plan, { x: 2.2, y: 2 });
    expect(items(plan)).toHaveLength(1);
    expect(plan.issues.rejected.length).toBeGreaterThan(0);
  });

  it('hosts wall items on the nearest wall face, on the pointer side', () => {
    const plan = makePlan(new ItemTool({ preset: 'switch-01' }));
    click(plan, { x: 3, y: 0.15 });
    expect(items(plan)[0]).toMatchObject({
      mount: 'wall',
      wall: 'w1',
      side: 'left',
      offset: 3,
      elevation: 1.2,
    });
    // Outside the room, below w1: the right side.
    click(plan, { x: 2.5, y: -0.15 });
    expect(items(plan)[1]).toMatchObject({ wall: 'w1', side: 'right', offset: 2.5 });
  });

  it('keeps a wall item on its wall and uses the elevation option', () => {
    const tool = new ItemTool({ preset: 'switch-01' });
    const plan = makePlan(tool);
    // Past the end of w1: the switch stops clear of w2 (half its 0.2 m thickness).
    click(plan, { x: 3.99, y: -0.15 });
    expect(items(plan)[0]).toMatchObject({ wall: 'w1', side: 'right', offset: 3.86 });
    tool.setOptions({ preset: 'basin-01', elevation: 0.65 });
    click(plan, { x: 2.6, y: 3.85 });
    expect(items(plan)[1]).toMatchObject({ wall: 'w3', elevation: 0.65 });
  });

  it('rejects a wall item with no wall in reach and ignores Space for it', () => {
    const plan = makePlan(new ItemTool({ preset: 'switch-01' }));
    fire(plan, 'pointermove', { x: 2, y: 2 });
    expect(ghost(plan)!.classList.contains('h3x-plan-invalid')).toBe(true);
    expect(key(plan, ' ').defaultPrevented).toBe(false);
    click(plan, { x: 2, y: 2 });
    expect(items(plan)).toHaveLength(0);
    expect(plan.issues.rejected.map((i) => i.code)).toEqual(['placement-no-host']);
  });

  it('rejects presets that are not items', () => {
    const plan = makePlan(new ItemTool({ preset: 'door-single-01' }));
    click(plan, { x: 2, y: 2 });
    expect(items(plan)).toHaveLength(0);
    expect(plan.issues.rejected.map((i) => i.code)).toEqual(['unknown-preset']);
  });

  it('switches preset and clears the ghost with Esc', () => {
    const tool = new ItemTool({ preset: 'chair-01' });
    const plan = makePlan(tool);
    fire(plan, 'pointermove', { x: 2, y: 2 });
    tool.setOptions({ preset: 'wc-01' });
    const paths = Array.from(ghost(plan)!.querySelectorAll('path')).map((p) => p.getAttribute('d'));
    expect(paths).toContain(itemSymbolPaths('wc', 0.4, 0.7));
    expect(key(plan, 'Escape').defaultPrevented).toBe(true);
    expect(ghost(plan)).toBeNull();
  });

  it('undoes a placement in one step', () => {
    const plan = makePlan(new ItemTool({ preset: 'chair-01' }));
    click(plan, { x: 2, y: 2 });
    plan.doc.undo();
    expect(items(plan)).toHaveLength(0);
  });
});
