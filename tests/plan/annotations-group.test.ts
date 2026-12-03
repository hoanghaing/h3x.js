// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import {
  H3xDocument,
  addAxis,
  addDimension,
  addImage,
  addLevelMark,
  addText,
  type Project,
} from '../../src/core';
import { H3xPlan } from '../../src/plan/H3xPlan';
import { oneRoomFloor, testPresets } from '../fixtures/floors';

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
  doc.execute(addAxis('1', { x: 6, y: -1 }, { x: 6, y: 5 }, 'ax'));
  doc.execute(addDimension({ x: 0, y: -1 }, { x: 4, y: -1 }, -1, 'dm'));
  doc.execute(addLevelMark({ x: 1, y: 1 }, 'lm'));
  doc.execute(addText({ x: 2, y: 2, text: 'a' }, 'tx'));
  doc.execute(addImage({ href: 'a.png', x: 9, y: 2, width: 2, height: 2 }, 'im'));
  const plan = new H3xPlan(el, doc);
  plan.fitToContent();
  plans.push(plan);
  return { plan, doc };
}
afterEach(() => {
  for (const p of plans) p.dispose();
  plans = [];
});
const key = (plan: H3xPlan, k: string): void => {
  plan.svg.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
};

describe('annotations in group selections', () => {
  it('box select takes axes, dimensions, level marks, texts and unlocked images', () => {
    const { plan } = planOf();
    plan.selectInRect({ x: -5, y: -5 }, { x: 15, y: 10 }, { mode: 'inside' });
    const kinds = new Set(plan.selectionSet.map((s) => s.kind));
    for (const k of ['axis', 'dimension', 'levelMark', 'text', 'image'])
      expect(kinds.has(k as never)).toBe(true);
  });

  it('deletes a mixed selection including them in one step', () => {
    const { plan, doc } = planOf();
    plan.selectMany([
      { kind: 'axis', id: 'ax' },
      { kind: 'text', id: 'tx' },
      { kind: 'image', id: 'im' },
      { kind: 'column', id: 'nope' },
    ]);
    expect(plan.deleteSelection()).toBe(true);
    expect(doc.project.axes).toBeUndefined();
    expect(doc.floor.texts.tx).toBeUndefined();
    expect(doc.floor.images.im).toBeUndefined();
    doc.undo();
    expect(doc.floor.texts.tx).toBeDefined();
  });

  it('arrow keys nudge a single axis, level mark, text or image', () => {
    const { plan, doc } = planOf();
    for (const [kind, id] of [
      ['axis', 'ax'],
      ['levelMark', 'lm'],
      ['text', 'tx'],
      ['image', 'im'],
    ] as const) {
      plan.select({ kind, id });
      key(plan, 'ArrowRight');
    }
    expect(doc.project.axes!.ax!.a.x).toBeGreaterThan(6);
    expect(doc.floor.levelMarks.lm!.x).toBeGreaterThan(1);
    expect(doc.floor.texts.tx!.x).toBeGreaterThan(2);
    expect(doc.floor.images.im!.x).toBeGreaterThan(9);
  });

  it('arrows move a single anchored dimension line without losing its anchors', () => {
    const { plan, doc } = planOf();
    doc.execute(addDimension({ x: 0, y: 0, node: 'n1' }, { x: 4, y: 0, node: 'n2' }, -1, 'da'));
    plan.select({ kind: 'dimension', id: 'da' });
    key(plan, 'ArrowDown');
    const d = doc.floor.dimensions.da!;
    expect(d.a.node).toBe('n1');
    expect(d.b.node).toBe('n2');
    expect(d.offset).toBeLessThan(-1);
  });
});
