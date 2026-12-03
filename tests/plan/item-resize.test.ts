// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { H3xDocument, addItem, itemBox, type Project, type Vec2 } from '../../src/core';
import { H3xPlan } from '../../src/plan/H3xPlan';
import { oneRoomFloor } from '../fixtures/floors';

let plans: H3xPlan[] = [];
function makePlan(): H3xPlan {
  const el = document.createElement('div');
  Object.defineProperty(el, 'clientWidth', { configurable: true, value: 800 });
  Object.defineProperty(el, 'clientHeight', { configurable: true, value: 600 });
  document.body.appendChild(el);
  const floor = oneRoomFloor();
  floor.openings = {};
  for (const [id, x, y] of [
    ['n2', 6, 0],
    ['n3', 6, 6],
    ['n4', 0, 6],
  ] as const) {
    floor.nodes[id] = { id, x, y };
  }
  const doc = H3xDocument.fromProject({
    version: 1,
    unit: 'm',
    meta: { name: 't', created: '' },
    floors: [floor],
  } as Project);
  const plan = new H3xPlan(el, doc);
  plan.fitToContent();
  plans.push(plan);
  return plan;
}
afterEach(() => {
  for (const p of plans) p.dispose();
  plans = [];
});

function fire(plan: H3xPlan, type: string, p: Vec2, mods: { altKey?: boolean } = {}): void {
  const s = plan.planToScreen(p);
  const e = new MouseEvent(type, { clientX: s.x, clientY: s.y, button: 0, bubbles: true, ...mods });
  Object.defineProperty(e, 'pointerId', { value: 1 });
  plan.svg.dispatchEvent(e);
}
function drag(plan: H3xPlan, from: Vec2, to: Vec2, mods: { altKey?: boolean } = {}): void {
  fire(plan, 'pointerdown', from, mods);
  for (let i = 1; i <= 5; i++) {
    const t = i / 5;
    fire(
      plan,
      'pointermove',
      { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t },
      mods,
    );
  }
  fire(plan, 'pointerup', to, mods);
}
const handles = (plan: H3xPlan) => plan.svg.querySelectorAll('.h3x-plan-item-handle').length;

describe('resizing items in the plan', () => {
  it('shows end handles on a selected resizable item only', () => {
    const plan = makePlan();
    const counter = addItem({
      mount: 'floor',
      preset: 'kitchen-counter-01',
      x: 3,
      y: 1,
      rotation: 0,
    });
    const sofa = addItem({ mount: 'floor', preset: 'sofa-3s-01', x: 3, y: 4, rotation: 0 });
    plan.doc.execute(counter);
    plan.doc.execute(sofa);
    plan.select({ kind: 'item', id: sofa.createdId });
    expect(handles(plan)).toBe(0);
    plan.select({ kind: 'item', id: counter.createdId });
    expect(handles(plan)).toBe(2);
    expect(plan.hitAt(plan.planToScreen({ x: 4.2, y: 1 }))).toEqual({
      kind: 'itemHandle',
      id: counter.createdId,
      end: 'end',
    });
    plan.select(null);
    expect(handles(plan)).toBe(0);
  });

  it('drags an end to set the width, keeping the other end, in one undo step', () => {
    const plan = makePlan();
    const cmd = addItem({ mount: 'floor', preset: 'kitchen-counter-01', x: 3, y: 1, rotation: 0 });
    plan.doc.execute(cmd);
    const id = cmd.createdId;
    plan.select({ kind: 'item', id });
    drag(plan, { x: 4.2, y: 1 }, { x: 5.01, y: 1.2 });
    const box = itemBox(plan.doc.floor.items[id]!, plan.doc.floor, plan.doc.presets)!;
    // Start end stays at x = 1.8; the dragged end snaps to the grid.
    expect(box.centre.x - box.w / 2).toBeCloseTo(1.8);
    expect(plan.doc.floor.items[id]!.width).toBeCloseTo(3.2);
    expect(plan.selection).toEqual({ kind: 'item', id });
    plan.doc.undo();
    expect(plan.doc.floor.items[id]!.width).toBeUndefined();
  });

  it('keeps the width within the preset range and lets a wall cabinet grow along its wall', () => {
    const plan = makePlan();
    const cmd = addItem({
      mount: 'wall',
      preset: 'kitchen-wall-cabinet-01',
      wall: 'w1',
      side: 'left',
      offset: 3,
      elevation: 1.5,
    });
    plan.doc.execute(cmd);
    const id = cmd.createdId;
    plan.select({ kind: 'item', id });
    const box0 = itemBox(plan.doc.floor.items[id]!, plan.doc.floor, plan.doc.presets)!;
    const start = { x: box0.centre.x - 1.2, y: box0.centre.y };
    drag(plan, start, { x: start.x + 5, y: start.y }, { altKey: true });
    expect(plan.doc.floor.items[id]!.width).toBeCloseTo(0.3);
    const it = plan.doc.floor.items[id]!;
    expect(it.mount === 'wall' && it.offset).toBeCloseTo(4.2 - 0.15);
  });
});
