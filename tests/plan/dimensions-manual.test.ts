// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import {
  H3xDocument,
  addAxis,
  addDimension,
  moveAxis,
  moveNode,
  type Project,
  type Vec2,
} from '../../src/core';
import { H3xPlan } from '../../src/plan/H3xPlan';
import { oneRoomFloor, testPresets } from '../fixtures/floors';

let plans: H3xPlan[] = [];
function planOf(): { plan: H3xPlan; doc: H3xDocument; id: string } {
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
  // Below the room: a 0 -> 4 dimension along y = -1, its line 1 m further down (offset -1: right of a->b).
  const cmd = addDimension({ x: 0, y: -1 }, { x: 4, y: -1 }, -1);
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
  const e = new MouseEvent(type, { clientX: s.x, clientY: s.y, button: 0, bubbles: true });
  Object.defineProperty(e, 'pointerId', { value: 1 });
  plan.svg.dispatchEvent(e);
}

describe('manual dimensions in the plan', () => {
  it('draws extension lines, the dimension line and its length', () => {
    const { plan, id } = planOf();
    const g = plan.getElement('dimension', id)!;
    expect(g.getAttribute('data-h3x-kind')).toBe('dimension');
    expect(g.querySelectorAll('path')).toHaveLength(2);
    expect(g.querySelector('text')!.textContent).toBe('4.00');
    expect(g.querySelector('path')!.getAttribute('d')).toContain('M0,-2L4,-2');
  });

  it('follows an anchored node', () => {
    const { plan, doc } = planOf();
    const cmd = addDimension({ x: 0, y: 0, node: 'n1' }, { x: 4, y: 0, node: 'n2' }, -0.5);
    doc.execute(cmd);
    doc.execute(moveNode('n2', { x: 5, y: 0 }));
    expect(plan.getElement('dimension', cmd.createdId)!.querySelector('text')!.textContent).toBe(
      '5.00',
    );
  });

  it('hits the dimension line, selects, drags its offset and deletes', () => {
    const { plan, doc, id } = planOf();
    expect(plan.hitAt(plan.planToScreen({ x: 2.5, y: -2 }))).toEqual({ kind: 'dimension', id });
    fire(plan, 'pointermove', { x: 2.5, y: -2 });
    fire(plan, 'pointerdown', { x: 2.5, y: -2 });
    fire(plan, 'pointermove', { x: 2.5, y: -2.3 });
    fire(plan, 'pointermove', { x: 2.5, y: -2.5 });
    fire(plan, 'pointerup', { x: 2.5, y: -2.5 });
    expect(doc.floor.dimensions[id]!.offset).toBeCloseTo(-1.5);
    expect(plan.selection).toEqual({ kind: 'dimension', id });
    doc.undo();
    expect(doc.floor.dimensions[id]!.offset).toBe(-1);
    plan.select({ kind: 'dimension', id });
    expect(plan.deleteSelection()).toBe(true);
    expect(doc.floor.dimensions[id]).toBeUndefined();
  });
});

describe('wall length labels', () => {
  it('carry their own class next to the shared dimension style', () => {
    const { plan } = planOf();
    const labels = plan.svg.querySelectorAll('.h3x-plan-wall-length');
    expect(labels.length).toBeGreaterThan(0);
    for (const l of Array.from(labels)) expect(l.getAttribute('data-h3x-wall')).not.toBeNull();
    expect(plan.svg.querySelector('[data-h3x-kind="dimension"].h3x-plan-wall-length')).toBeNull();
  });
});

describe('degenerate dimensions', () => {
  it('draw and hit nothing while their ends meet', () => {
    const { plan, doc } = planOf();
    doc.execute(addAxis('1', { x: 2, y: -1 }, { x: 2, y: 5 }, 'v'));
    doc.execute(addAxis('A', { x: -1, y: 0 }, { x: 5, y: 0 }, 'h'));
    doc.execute(
      addDimension({ x: 0, y: 0, node: 'n1' }, { x: 0, y: 0, axes: ['v', 'h'] }, -1, 'z'),
    );
    doc.execute(moveAxis('v', { x: 0, y: -1 }, { x: 0, y: 5 }));
    const g = plan.getElement('dimension', 'z')!;
    expect(g.querySelector('path')!.getAttribute('d')).toBe('');
    expect(g.querySelector('text')!.textContent).toBe('');
    expect(plan.svg.innerHTML).not.toContain('NaN');
  });
});
