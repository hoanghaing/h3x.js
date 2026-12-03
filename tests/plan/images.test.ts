// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { H3xDocument, addImage, updateImage, type Project, type Vec2 } from '../../src/core';
import { H3xPlan } from '../../src/plan/H3xPlan';
import { exportPlanSvg } from '../../src/plan/export/svg';
import { oneRoomFloor, testPresets } from '../fixtures/floors';

const href = 'data:image/png;base64,iVBORw0KGgo=';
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
  doc.execute(addImage({ href, x: 2, y: 2, width: 12, height: 10 }, 'i1'));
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

describe('images in the plan', () => {
  it('draws the image over room fills and under walls, in plan units', () => {
    const { plan } = planOf();
    const img = plan.getElement('image', 'i1')!.querySelector('image')!;
    expect(img.getAttribute('href')).toBe(href);
    expect(img.getAttribute('width')).toBe('12');
    expect(img.getAttribute('x')).toBe('-6');
    expect(img.getAttribute('opacity')).toBe('0.5');
    const layers = Array.from(
      plan.svg.querySelectorAll('g[class*="-layer-"], g[class$="-underlay"]'),
    ).map((g) => g.getAttribute('class'));
    expect(layers.indexOf('h3x-plan-layer-images')).toBeGreaterThan(
      layers.indexOf('h3x-plan-layer-rooms'),
    );
    expect(layers.indexOf('h3x-plan-layer-images')).toBeLessThan(
      layers.indexOf('h3x-plan-layer-walls'),
    );
  });

  it('is hit only where nothing else is, and never when locked', () => {
    const { plan, doc } = planOf();
    expect(plan.hitAt(plan.planToScreen({ x: 2, y: 2 }))).toEqual({ kind: 'room', id: 'r1' });
    expect(plan.hitAt(plan.planToScreen({ x: 6, y: 6 }))).toEqual({ kind: 'image', id: 'i1' });
    expect(plan.hitAt(plan.planToScreen({ x: 9, y: 6 }))).toBeNull();
    doc.execute(updateImage('i1', { locked: true }));
    expect(plan.hitAt(plan.planToScreen({ x: 6, y: 6 }))).toBeNull();
  });

  it('drags and deletes an unlocked image', () => {
    const { plan, doc } = planOf();
    fire(plan, 'pointermove', { x: 6, y: 6 });
    fire(plan, 'pointerdown', { x: 6, y: 6 });
    fire(plan, 'pointermove', { x: 6.5, y: 6 });
    fire(plan, 'pointermove', { x: 7, y: 6 });
    fire(plan, 'pointerup', { x: 7, y: 6 });
    expect(doc.floor.images.i1).toMatchObject({ x: 3, y: 2 });
    expect(plan.selection).toEqual({ kind: 'image', id: 'i1' });
    expect(plan.deleteSelection()).toBe(true);
    expect(doc.floor.images.i1).toBeUndefined();
  });

  it('export leaves images out unless asked', () => {
    const { doc } = planOf();
    expect(exportPlanSvg(doc, { scale: 100, paper: 'A3' }).svg).not.toContain(href);
    expect(exportPlanSvg(doc, { scale: 100, paper: 'A3', images: true }).svg).toContain(href);
  });

  it('outlines the selected image', () => {
    const { plan } = planOf();
    const frame = plan.getElement('image', 'i1')!.querySelector('rect')!;
    expect(frame.getAttribute('width')).toBe('12');
    expect(frame.getAttribute('x')).toBe('-6');
    plan.select({ kind: 'image', id: 'i1' });
    expect(plan.getElement('image', 'i1')!.classList.contains('h3x-plan-selected')).toBe(true);
    expect(plan.svg.querySelector('style')!.textContent).toContain(
      '.h3x-plan-image.h3x-plan-selected rect',
    );
  });

  it('dragging an image does not snap it', () => {
    const { plan, doc } = planOf();
    fire(plan, 'pointermove', { x: 6, y: 6 });
    fire(plan, 'pointerdown', { x: 6, y: 6 });
    fire(plan, 'pointermove', { x: 6.2, y: 6 });
    fire(plan, 'pointermove', { x: 6.537, y: 6.011 });
    fire(plan, 'pointerup', { x: 6.537, y: 6.011 });
    const im = doc.floor.images.i1!;
    expect(im.x).toBeCloseTo(2.537, 2);
    expect(im.y).toBeCloseTo(2.011, 2);
  });
});
