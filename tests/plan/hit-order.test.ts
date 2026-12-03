// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import {
  H3xDocument,
  addAxis,
  addDimension,
  addImage,
  addItem,
  addLevelMark,
  type Project,
  type Vec2,
} from '../../src/core';
import { H3xPlan } from '../../src/plan/H3xPlan';
import { axisBubbles } from '../../src/plan/render';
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
  const plan = new H3xPlan(el, doc);
  plan.fitToContent();
  plans.push(plan);
  return { plan, doc };
}
afterEach(() => {
  for (const p of plans) p.dispose();
  plans = [];
});
const hit = (plan: H3xPlan, p: Vec2) => plan.hitAt(plan.planToScreen(p));
function click(plan: H3xPlan, p: Vec2): void {
  for (const type of ['pointermove', 'pointerdown', 'pointerup']) {
    const s = plan.planToScreen(p);
    const e = new MouseEvent(type, { clientX: s.x, clientY: s.y, button: 0, bubbles: true });
    Object.defineProperty(e, 'pointerId', { value: 1 });
    plan.svg.dispatchEvent(e);
  }
}

describe('hit order', () => {
  it('a wall beats an axis bubble lying on it', () => {
    const { plan, doc } = planOf();
    // a short axis ending just inside the wall w2 (x = 4): its bubble lies on the wall
    doc.execute(addAxis('A', { x: 2, y: 2 }, { x: 3.9, y: 2 }, 'ax'));
    const [, b] = axisBubbles(doc.project.axes!.ax!, plan.view);
    expect(hit(plan, { x: 4, y: b.y })).toEqual({ kind: 'wall', id: 'w2' });
  });

  it('the label of a level mark on a wall node beats the node', () => {
    const { plan, doc } = planOf();
    doc.execute(addLevelMark({ x: 4, y: 4 }, 'lm'));
    const px = 1 / plan.view.scale;
    expect(hit(plan, { x: 4 + 20 * px, y: 4 + 14 * px })).toEqual({ kind: 'levelMark', id: 'lm' });
    expect(hit(plan, { x: 4, y: 4 })).toEqual({ kind: 'node', id: 'n3' });
  });

  it('extension lines of a dimension are hit near the dimension line', () => {
    const { plan, doc } = planOf();
    doc.execute(addDimension({ x: 0, y: -1 }, { x: 4, y: -1 }, -2, 'dm'));
    expect(hit(plan, { x: 0, y: -2.7 })).toEqual({ kind: 'dimension', id: 'dm' });
  });

  it('a click inside a room over an image picks the image, which then drags there', () => {
    const { plan, doc } = planOf();
    doc.execute(addImage({ href: 'a.png', x: 2, y: 2, width: 3, height: 3 }, 'im'));
    click(plan, { x: 2, y: 2 });
    expect(plan.selection).toEqual({ kind: 'image', id: 'im' });
    expect(hit(plan, { x: 2, y: 2 })).toEqual({ kind: 'image', id: 'im' });
  });
});

describe('item hit order', () => {
  it('a piece of furniture beats the rug under it, whichever was added first', () => {
    for (const rugFirst of [true, false]) {
      const { plan, doc } = planOf();
      const rug = addItem({ mount: 'floor', preset: 'rug-01', x: 2, y: 2, rotation: 0 });
      const sofa = addItem({ mount: 'floor', preset: 'sofa-3s-01', x: 2, y: 2, rotation: 0 });
      for (const c of rugFirst ? [rug, sofa] : [sofa, rug]) doc.execute(c);
      expect(hit(plan, { x: 2, y: 2 })).toEqual({ kind: 'item', id: sofa.createdId });
      expect(hit(plan, { x: 2.95, y: 2.7 })).toEqual({ kind: 'item', id: rug.createdId });
    }
  });
});

describe('item draw order', () => {
  it('a rug added after a sofa is drawn under it', () => {
    const { plan, doc } = planOf();
    const sofa = addItem({ mount: 'floor', preset: 'sofa-3s-01', x: 2, y: 2, rotation: 0 });
    const rug = addItem({ mount: 'floor', preset: 'rug-01', x: 2, y: 2, rotation: 0 });
    doc.execute(sofa);
    doc.execute(rug);
    const order = Array.from(plan.svg.querySelectorAll('[data-h3x-kind="item"]')).map((g) =>
      g.getAttribute('data-h3x-id'),
    );
    expect(order.indexOf(rug.createdId)).toBeLessThan(order.indexOf(sofa.createdId));
  });
});

describe('covering order', () => {
  it('two rugs: the one drawn on top is the one picked', () => {
    const { plan, doc } = planOf();
    const a = addItem({ mount: 'floor', preset: 'rug-01', x: 2, y: 2, rotation: 0 });
    const b = addItem({ mount: 'floor', preset: 'rug-01', x: 2.5, y: 2, rotation: 0 });
    doc.execute(a);
    doc.execute(b);
    const order = Array.from(plan.svg.querySelectorAll('[data-h3x-kind="item"]')).map((g) =>
      g.getAttribute('data-h3x-id'),
    );
    const top = order.indexOf(a.createdId) > order.indexOf(b.createdId) ? a : b;
    expect(hit(plan, { x: 2.3, y: 2 })).toEqual({ kind: 'item', id: top.createdId });
    expect(top).toBe(b); // the newer rug lies on the older one
  });
});
