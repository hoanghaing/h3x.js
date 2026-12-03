// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { H3xDocument, addAxis, type Project, type Vec2 } from '../../src/core';
import { H3xPlan } from '../../src/plan/H3xPlan';
import { DimensionTool } from '../../src/plan/tools/DimensionTool';
import { DimensionTool as Exported } from '../../src/plan';
import { oneRoomFloor, testPresets } from '../fixtures/floors';

let plans: H3xPlan[] = [];
function planOf(): { plan: H3xPlan; doc: H3xDocument } {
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
  const plan = new H3xPlan(el, doc, { tool: new DimensionTool() });
  plan.fitToContent();
  plans.push(plan);
  return { plan, doc };
}
afterEach(() => {
  for (const p of plans) p.dispose();
  plans = [];
});

function click(plan: H3xPlan, p: Vec2): void {
  for (const type of ['pointermove', 'pointerdown', 'pointerup']) {
    const s = plan.planToScreen(p);
    const e = new MouseEvent(type, { clientX: s.x, clientY: s.y, button: 0, bubbles: true });
    Object.defineProperty(e, 'pointerId', { value: 1 });
    plan.svg.dispatchEvent(e);
  }
}
const esc = (plan: H3xPlan): void => {
  plan.svg.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
};
const only = (doc: H3xDocument) => {
  const all = Object.values(doc.floor.dimensions);
  expect(all).toHaveLength(1);
  return all[0]!;
};

describe('DimensionTool', () => {
  it('is exported', () => {
    expect(Exported).toBe(DimensionTool);
  });

  it('anchors ends snapped to nodes; the third click sets the offset', () => {
    const { plan, doc } = planOf();
    click(plan, { x: 0.02, y: 0.01 });
    click(plan, { x: 3.98, y: 0.02 });
    expect(doc.floor.dimensions).toEqual({});
    click(plan, { x: 2, y: -1.01 });
    const d = only(doc);
    expect(d.a).toEqual({ x: 0, y: 0, node: 'n1' });
    expect(d.b).toEqual({ x: 4, y: 0, node: 'n2' });
    expect(d.offset).toBeCloseTo(-1);
    expect(plan.selection).toEqual({ kind: 'dimension', id: d.id });
  });

  it('free points give fixed ends; axis crossings anchor to both axes', () => {
    const { plan, doc } = planOf();
    const v = addAxis('1', { x: 6, y: -1 }, { x: 6, y: 5 });
    const h = addAxis('A', { x: 5, y: 2 }, { x: 9, y: 2 });
    doc.execute(v);
    doc.execute(h);
    click(plan, { x: 6.03, y: 2.02 });
    click(plan, { x: 8.51, y: 3.5 });
    click(plan, { x: 7, y: 4 });
    const d = only(doc);
    expect(d.a).toEqual({ x: 6, y: 2, axes: [v.createdId, h.createdId] });
    expect(d.b.node).toBeUndefined();
    expect(d.b.axes).toBeUndefined();
  });

  it('Escape steps back one point', () => {
    const { plan, doc } = planOf();
    click(plan, { x: 0, y: 0 });
    click(plan, { x: 4, y: 0 });
    esc(plan); // drops b
    click(plan, { x: 4, y: 4 }); // new b
    click(plan, { x: 5, y: 2 });
    const d = only(doc);
    expect(d.b).toEqual({ x: 4, y: 4, node: 'n3' });
  });
});
