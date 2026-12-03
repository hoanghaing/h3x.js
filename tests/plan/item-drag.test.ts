// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import {
  H3xDocument,
  addItem,
  type FloorItem,
  type Project,
  type Vec2,
  type WallItem,
} from '../../src/core';
import { H3xPlan } from '../../src/plan/H3xPlan';
import { oneRoomFloor, testPresets } from '../fixtures/floors';

let plans: H3xPlan[] = [];
function makePlan(): H3xPlan {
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
  const plan = new H3xPlan(el, doc);
  plan.fitToContent();
  plans.push(plan);
  return plan;
}
afterEach(() => {
  for (const p of plans) p.dispose();
  plans = [];
});

type Mods = { altKey?: boolean; shiftKey?: boolean };
function fire(plan: H3xPlan, type: string, p: Vec2, mods: Mods = {}): void {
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
function key(plan: H3xPlan, k: string, mods: Mods = {}): KeyboardEvent {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...mods });
  plan.svg.dispatchEvent(e);
  return e;
}
function drag(plan: H3xPlan, from: Vec2, to: Vec2, mods: Mods = {}, hold = false): void {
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
  if (!hold) fire(plan, 'pointerup', to, mods);
}

function place(plan: H3xPlan, input: Parameters<typeof addItem>[0]): string {
  const cmd = addItem(input);
  plan.doc.execute(cmd);
  return cmd.createdId;
}

describe('dragging a single item', () => {
  it('moves a floor item snapped, in one undo step; Alt is free', () => {
    const plan = makePlan();
    const id = place(plan, { mount: 'floor', preset: 'chair-01', x: 2, y: 2, rotation: 0 });
    const item = () => plan.doc.floor.items[id] as FloorItem;
    drag(plan, { x: 2, y: 2 }, { x: 2.513, y: 1.004 });
    expect({ x: item().x, y: item().y }).toEqual({ x: 2.5, y: 1 });
    expect(plan.selection).toEqual({ kind: 'item', id });
    plan.doc.undo();
    expect({ x: item().x, y: item().y }).toEqual({ x: 2, y: 2 });
    drag(plan, { x: 2, y: 2 }, { x: 2.513, y: 1.004 }, { altKey: true });
    expect(item().x).not.toBeCloseTo(2.5, 3);
  });

  it('keeps a floor item at its last valid place when it would collide', () => {
    const plan = makePlan();
    const a = place(plan, { mount: 'floor', preset: 'bed-double-01', x: 1.2, y: 2, rotation: 0 });
    place(plan, { mount: 'floor', preset: 'chair-01', x: 3.2, y: 2, rotation: 0 });
    drag(plan, { x: 1.2, y: 2 }, { x: 2.8, y: 2 });
    const bed = plan.doc.floor.items[a] as FloorItem;
    expect(bed.x).toBeLessThan(2.8);
  });

  it('moves a ceiling item like a floor item', () => {
    const plan = makePlan();
    const id = place(plan, {
      mount: 'ceiling',
      preset: 'light-ceiling-01',
      x: 2,
      y: 2,
      rotation: 0,
    });
    drag(plan, { x: 2, y: 2 }, { x: 1, y: 3 });
    expect(plan.doc.floor.items[id]).toMatchObject({ x: 1, y: 3 });
  });

  it('slides a wall item along its wall only, kept on the wall', () => {
    const plan = makePlan();
    const id = place(plan, {
      mount: 'wall',
      preset: 'switch-01',
      wall: 'w3',
      side: 'left',
      offset: 2,
      elevation: 1.2,
    });
    const item = () => plan.doc.floor.items[id] as WallItem;
    // w3 runs (4,4) -> (0,4); the room is on its left. The switch stands at x = 2, just inside.
    const at = { x: 2, y: 3.89 };
    drag(plan, at, { x: 1.48, y: 3.2 });
    expect(item().offset).toBeCloseTo(2.5);
    expect(item()).toMatchObject({ wall: 'w3', side: 'left', elevation: 1.2 });
    drag(plan, { x: 1.5, y: 3.89 }, { x: -3, y: 3.89 });
    expect(item().offset).toBeCloseTo(4 - 0.1 - 0.04);
    plan.doc.undo();
    expect(item().offset).toBeCloseTo(2.5);
  });

  it('Esc cancels an item drag with no history', () => {
    const plan = makePlan();
    const id = place(plan, { mount: 'floor', preset: 'chair-01', x: 2, y: 2, rotation: 0 });
    drag(plan, { x: 2, y: 2 }, { x: 3, y: 2 }, {}, true);
    expect((plan.doc.floor.items[id] as FloorItem).x).toBe(3);
    key(plan, 'Escape');
    fire(plan, 'pointerup', { x: 3, y: 2 });
    expect((plan.doc.floor.items[id] as FloorItem).x).toBe(2);
  });
});

describe('turning and nudging a selected item', () => {
  it('Space turns a floor item by 90° in one undo step', () => {
    const plan = makePlan();
    const id = place(plan, { mount: 'floor', preset: 'sofa-3s-01', x: 2, y: 2, rotation: 0 });
    plan.select({ kind: 'item', id });
    expect(key(plan, ' ').defaultPrevented).toBe(true);
    expect((plan.doc.floor.items[id] as FloorItem).rotation).toBeCloseTo(Math.PI / 2);
    key(plan, ' ');
    key(plan, ' ');
    key(plan, ' ');
    expect((plan.doc.floor.items[id] as FloorItem).rotation).toBeCloseTo(0);
    plan.doc.undo();
    expect((plan.doc.floor.items[id] as FloorItem).rotation).toBeCloseTo((3 * Math.PI) / 2);
  });

  it('Space does nothing to a wall item', () => {
    const plan = makePlan();
    const id = place(plan, {
      mount: 'wall',
      preset: 'switch-01',
      wall: 'w1',
      side: 'left',
      offset: 2,
      elevation: 1.2,
    });
    plan.select({ kind: 'item', id });
    expect(key(plan, ' ').defaultPrevented).toBe(false);
  });

  it('arrows nudge a floor item', () => {
    const plan = makePlan();
    const id = place(plan, { mount: 'floor', preset: 'chair-01', x: 2, y: 2, rotation: 0 });
    plan.select({ kind: 'item', id });
    key(plan, 'ArrowRight');
    key(plan, 'ArrowUp', { shiftKey: true });
    const it = plan.doc.floor.items[id] as FloorItem;
    expect(it.x).toBeCloseTo(2.01, 9);
    expect(it.y).toBeCloseTo(2.1, 9);
  });
});
