// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import {
  H3xDocument,
  addLevelMark,
  addText,
  setGroundElevation,
  updateText,
  type Project,
  type Vec2,
} from '../../src/core';
import { H3xPlan, type TextEditRequest } from '../../src/plan/H3xPlan';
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
      meta: { name: 't', created: '2026-01-01T00:00:00Z' },
      floors: [oneRoomFloor()],
    } as Project,
    { presets: testPresets },
  );
  doc.execute(addLevelMark({ x: 1, y: 1 }, 'l1'));
  doc.execute(addText({ x: 2, y: 3, text: 'Phòng khách', size: 0.3 }, 't1'));
  const plan = new H3xPlan(el, doc);
  plan.fitToContent();
  plans.push(plan);
  return { plan, doc };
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
function drag(plan: H3xPlan, from: Vec2, to: Vec2): void {
  fire(plan, 'pointermove', from);
  fire(plan, 'pointerdown', from);
  fire(plan, 'pointermove', { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 });
  fire(plan, 'pointermove', to);
  fire(plan, 'pointerup', to);
}

describe('annotations in the plan', () => {
  it('draws level marks with the floor elevation and follows elevation changes', () => {
    const { plan, doc } = planOf();
    const g = plan.getElement('levelMark', 'l1')!;
    expect(g.querySelector('text')!.textContent).toBe('±0.000');
    doc.execute(setGroundElevation(0.45));
    expect(plan.getElement('levelMark', 'l1')!.querySelector('text')!.textContent).toBe('+0.450');
  });

  it('draws text notes in plan units', () => {
    const { plan } = planOf();
    const t = plan.getElement('text', 't1')!.querySelector('text')!;
    expect(t.textContent).toBe('Phòng khách');
    expect(t.getAttribute('font-size')).toBe('0.3');
  });

  it('hits, drags and deletes level marks and texts', () => {
    const { plan, doc } = planOf();
    expect(plan.hitAt(plan.planToScreen({ x: 1, y: 1 }))).toEqual({ kind: 'levelMark', id: 'l1' });
    expect(plan.hitAt(plan.planToScreen({ x: 2.1, y: 3.05 }))).toEqual({ kind: 'text', id: 't1' });
    drag(plan, { x: 1, y: 1 }, { x: 1.5, y: 1.5 });
    expect(doc.floor.levelMarks.l1).toMatchObject({ x: 1.5, y: 1.5 });
    drag(plan, { x: 2.1, y: 3.05 }, { x: 2.6, y: 3.05 });
    expect(doc.floor.texts.t1!.x).toBeCloseTo(2.5);
    expect(plan.selection).toEqual({ kind: 'text', id: 't1' });
    expect(plan.deleteSelection()).toBe(true);
    expect(doc.floor.texts.t1).toBeUndefined();
  });

  it('double-click on a text asks the host to edit it', () => {
    const { plan } = planOf();
    const seen: TextEditRequest[] = [];
    plan.on('textEditRequest', (e) => seen.push(e));
    const s = plan.planToScreen({ x: 2.1, y: 3.05 });
    plan.svg.dispatchEvent(
      new MouseEvent('dblclick', { clientX: s.x, clientY: s.y, bubbles: true }),
    );
    expect(seen).toHaveLength(1);
    expect(seen[0]!.textId).toBe('t1');
  });

  it('switches a text between several lines and one', () => {
    const { plan, doc } = planOf();
    const el = () => plan.getElement('text', 't1')!.querySelector('text')!;
    doc.execute(updateText('t1', { text: 'WC\n1' }));
    expect(el().querySelectorAll('tspan')).toHaveLength(2);
    doc.execute(updateText('t1', { text: 'WC1' }));
    expect(el().querySelectorAll('tspan')).toHaveLength(0);
    expect(el().textContent).toBe('WC1');
  });
});
