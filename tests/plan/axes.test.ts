// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import {
  H3xDocument,
  addAxis,
  addFloor,
  moveAxis,
  type Floor,
  type Project,
  type Vec2,
} from '../../src/core';
import { H3xPlan } from '../../src/plan/H3xPlan';
import { ColumnTool } from '../../src/plan/tools/ColumnTool';
import { oneRoomFloor, testPresets } from '../fixtures/floors';

let plans: H3xPlan[] = [];
function planOf(floor: Floor = oneRoomFloor()): { plan: H3xPlan; doc: H3xDocument; id: string } {
  const el = document.createElement('div');
  Object.defineProperty(el, 'clientWidth', { configurable: true, value: 800 });
  Object.defineProperty(el, 'clientHeight', { configurable: true, value: 600 });
  document.body.appendChild(el);
  const doc = H3xDocument.fromProject(
    {
      version: 1,
      unit: 'm',
      meta: { name: 't', created: '2026-01-01T00:00:00Z' },
      floors: [floor],
    } as Project,
    { presets: testPresets },
  );
  const cmd = addAxis('1', { x: 6, y: -1 }, { x: 6, y: 5 });
  doc.execute(cmd);
  const plan = new H3xPlan(el, doc);
  plan.fitToContent();
  plans.push(plan);
  return { plan, doc, id: cmd.createdId };
}
afterEach(() => {
  for (const p of plans) p.dispose();
  plans = [];
});

function fire(plan: H3xPlan, type: string, p: Vec2): void {
  const s = plan.planToScreen(p);
  const e = new MouseEvent(type, {
    clientX: s.x,
    clientY: s.y,
    button: 0,
    bubbles: true,
    cancelable: true,
  });
  Object.defineProperty(e, 'pointerId', { value: 1 });
  plan.svg.dispatchEvent(e);
}
function drag(plan: H3xPlan, from: Vec2, to: Vec2): void {
  fire(plan, 'pointermove', from);
  fire(plan, 'pointerdown', from);
  fire(plan, 'pointermove', { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 });
  fire(plan, 'pointermove', to);
  fire(plan, 'pointerup', to);
}
/** Plan point at the centre of the bubble beyond end `end`. */
function bubble(plan: H3xPlan, id: string, end: 'a' | 'b'): Vec2 {
  const c = plan.getElement('axis', id)!.querySelectorAll('circle')[end === 'a' ? 0 : 1]!;
  return { x: Number(c.getAttribute('cx')), y: Number(c.getAttribute('cy')) };
}

describe('axes in the plan', () => {
  it('draws a line and a labelled bubble at both ends', () => {
    const { plan, id } = planOf();
    const g = plan.getElement('axis', id)!;
    expect(g.getAttribute('data-h3x-kind')).toBe('axis');
    expect(g.querySelector('path')!.getAttribute('d')).toBe('M6,-1L6,5');
    expect(g.querySelectorAll('circle')).toHaveLength(2);
    expect(Array.from(g.querySelectorAll('text')).map((t) => t.textContent)).toEqual(['1', '1']);
    const b = bubble(plan, id, 'b');
    expect(b.x).toBeCloseTo(6);
    expect(b.y).toBeGreaterThan(5);
  });

  it('is drawn on every floor and follows moves', () => {
    const { plan, doc, id } = planOf();
    const f2 = addFloor({ position: 'above' });
    doc.execute(f2);
    doc.setActiveFloor(f2.createdId);
    expect(plan.getElement('axis', id)).toBeDefined();
    doc.execute(moveAxis(id, { x: 7, y: -1 }, { x: 7, y: 5 }));
    expect(plan.getElement('axis', id)!.querySelector('path')!.getAttribute('d')).toBe('M7,-1L7,5');
  });

  it('hits the line and the bubbles', () => {
    const { plan, id } = planOf();
    expect(plan.hitAt(plan.planToScreen({ x: 6, y: 2 }))).toEqual({ kind: 'axis', id });
    expect(plan.hitAt(plan.planToScreen(bubble(plan, id, 'a')))).toEqual({
      kind: 'axisEnd',
      id,
      end: 'a',
    });
  });

  it('drags the whole axis in one undo step, snapped to the grid', () => {
    const { plan, doc, id } = planOf();
    drag(plan, { x: 6, y: 2 }, { x: 7.01, y: 2.5 });
    expect(doc.project.axes![id]).toMatchObject({ a: { x: 7, y: -0.5 }, b: { x: 7, y: 5.5 } });
    expect(plan.selection).toEqual({ kind: 'axis', id });
    doc.undo();
    expect(doc.project.axes![id]).toMatchObject({ a: { x: 6, y: -1 }, b: { x: 6, y: 5 } });
  });

  it('drags one end by its bubble', () => {
    const { plan, doc, id } = planOf();
    const start = bubble(plan, id, 'b');
    drag(plan, start, { x: start.x + 2, y: start.y });
    const x = doc.project.axes![id]!;
    expect(x.a).toEqual({ x: 6, y: -1 });
    expect(x.b.x).toBeCloseTo(8);
    expect(x.b.y).toBeCloseTo(5);
  });

  it('click selects; deleteSelection removes in one undo step', () => {
    const { plan, doc, id } = planOf();
    fire(plan, 'pointermove', { x: 6, y: 2 });
    fire(plan, 'pointerdown', { x: 6, y: 2 });
    fire(plan, 'pointerup', { x: 6, y: 2 });
    expect(plan.selection).toEqual({ kind: 'axis', id });
    expect(plan.deleteSelection()).toBe(true);
    expect(doc.project.axes).toBeUndefined();
    doc.undo();
    expect(doc.project.axes![id]).toBeDefined();
  });

  it('drawing tools snap to axis crossings', () => {
    const { plan, doc } = planOf();
    doc.execute(addAxis('A', { x: 5, y: 2 }, { x: 9, y: 2 }));
    plan.setTool(new ColumnTool());
    const p = { x: 6.04, y: 2.03 };
    fire(plan, 'pointermove', p);
    fire(plan, 'pointerdown', p);
    fire(plan, 'pointerup', p);
    const cols = Object.values(doc.floor.columns);
    expect(cols).toHaveLength(1);
    expect(cols[0]).toMatchObject({ x: 6, y: 2 });
  });

  it('draws axes above room fills, below walls', () => {
    const { plan } = planOf();
    const order = Array.from(plan.svg.querySelectorAll('g[class*="-layer-"]')).map((g) =>
      g.getAttribute('class')!.replace('h3x-plan-layer-', ''),
    );
    expect(order.indexOf('axes')).toBeGreaterThan(order.indexOf('rooms'));
    expect(order.indexOf('axes')).toBeLessThan(order.indexOf('walls'));
  });
});
