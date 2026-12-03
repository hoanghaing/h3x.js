// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { H3xDocument, type Project, type Vec2 } from '../../src/core';
import { H3xPlan } from '../../src/plan/H3xPlan';
import { AxisTool, nextAxisNumber } from '../../src/plan/tools/AxisTool';
import { AxisTool as Exported } from '../../src/plan';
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
  const plan = new H3xPlan(el, doc, { tool: new AxisTool() });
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
const labels = (doc: H3xDocument): string[] =>
  Object.values(doc.project.axes ?? {})
    .map((x) => x.label)
    .sort();

describe('AxisTool', () => {
  it('is exported', () => {
    expect(Exported).toBe(AxisTool);
  });

  it('adds an axis per two clicks with the next free number', () => {
    const { plan, doc } = planOf();
    click(plan, { x: 6, y: -1 });
    expect(doc.project.axes).toBeUndefined();
    click(plan, { x: 6, y: 5 });
    click(plan, { x: 8, y: -1 });
    click(plan, { x: 8, y: 5 });
    expect(labels(doc)).toEqual(['1', '2']);
    const one = Object.values(doc.project.axes!).find((x) => x.label === '1')!;
    expect(one).toMatchObject({ a: { x: 6, y: -1 }, b: { x: 6, y: 5 } });
  });

  it('Escape cancels the first point', () => {
    const { plan, doc } = planOf();
    click(plan, { x: 6, y: -1 });
    plan.svg.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    click(plan, { x: 6, y: 5 });
    expect(doc.project.axes).toBeUndefined();
  });

  it('nextAxisNumber skips used numbers', () => {
    expect(nextAxisNumber({})).toBe('1');
    expect(
      nextAxisNumber({
        a: { id: 'a', label: '1', a: { x: 0, y: 0 }, b: { x: 1, y: 0 } },
        b: { id: 'b', label: '3', a: { x: 0, y: 0 }, b: { x: 1, y: 0 } },
      }),
    ).toBe('2');
  });
});
