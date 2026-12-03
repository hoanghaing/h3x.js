// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { H3xDocument, type Project, type Vec2 } from '../../src/core';
import { H3xPlan } from '../../src/plan/H3xPlan';
import { LevelMarkTool, TextTool } from '../../src/plan';
import type { Tool } from '../../src/plan/tools/Tool';
import { oneRoomFloor, testPresets } from '../fixtures/floors';

let plans: H3xPlan[] = [];
function planOf(tool: Tool) {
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

describe('annotation tools', () => {
  it('LevelMarkTool places a mark per click, with an optional value', () => {
    const { plan, doc } = planOf(new LevelMarkTool({ value: -0.15 }));
    click(plan, { x: 1, y: 1 });
    const marks = Object.values(doc.floor.levelMarks);
    expect(marks).toHaveLength(1);
    expect(marks[0]).toMatchObject({ x: 1, y: 1, value: -0.15 });
    expect(plan.selection).toEqual({ kind: 'levelMark', id: marks[0]!.id });
  });

  it('TextTool places the text it is given; nothing for empty text', () => {
    let text = 'WC';
    const { plan, doc } = planOf(new TextTool({ text: () => text, size: 0.3 }));
    click(plan, { x: 2, y: 2 });
    expect(Object.values(doc.floor.texts)[0]).toMatchObject({ x: 2, y: 2, text: 'WC', size: 0.3 });
    text = '';
    click(plan, { x: 3, y: 3 });
    expect(Object.values(doc.floor.texts)).toHaveLength(1);
  });
});
