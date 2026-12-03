// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { H3xDocument, addImage, calibrateImage, type Project, type Vec2 } from '../../src/core';
import { H3xPlan } from '../../src/plan/H3xPlan';
import { CalibrateImageTool, type ImageMeasure } from '../../src/plan';
import { oneRoomFloor, testPresets } from '../fixtures/floors';

const href = 'data:image/png;base64,iVBORw0KGgo=';
let plans: H3xPlan[] = [];
afterEach(() => {
  for (const p of plans) p.dispose();
  plans = [];
});
function click(plan: H3xPlan, p: Vec2, alt = true): void {
  for (const type of ['pointermove', 'pointerdown', 'pointerup']) {
    const s = plan.planToScreen(p);
    const e = new MouseEvent(type, {
      clientX: s.x,
      clientY: s.y,
      button: 0,
      bubbles: true,
      altKey: alt,
    });
    Object.defineProperty(e, 'pointerId', { value: 1 });
    plan.svg.dispatchEvent(e);
  }
}

describe('CalibrateImageTool', () => {
  it('measures two points on the image under the first one (locked or not)', () => {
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
    doc.execute(addImage({ href, x: 2, y: 2, width: 12, height: 10, locked: true }, 'i1'));
    const seen: ImageMeasure[] = [];
    const plan = new H3xPlan(el, doc, {
      tool: new CalibrateImageTool({ onMeasure: (m) => seen.push(m) }),
    });
    plans.push(plan);
    plan.fitToContent();
    click(plan, { x: 20, y: 20 }); // not on an image: ignored
    click(plan, { x: 5, y: 1 });
    expect(seen).toHaveLength(0);
    click(plan, { x: 7, y: 1 });
    expect(seen).toHaveLength(1);
    expect(seen[0]!.imageId).toBe('i1');
    expect(seen[0]!.measured).toBeCloseTo(2);
    doc.execute(calibrateImage('i1', seen[0]!.p1, seen[0]!.p2, 3));
    expect(doc.floor.images.i1!.width).toBeCloseTo(18);
  });

  it('falls back to the selected image and tests the clicked point, not the snapped one', () => {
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
    doc.execute(addImage({ href, x: 12, y: 2, width: 2, height: 2 }, 'far'));
    const seen: ImageMeasure[] = [];
    const plan = new H3xPlan(el, doc, {
      tool: new CalibrateImageTool({ onMeasure: (m) => seen.push(m) }),
    });
    plans.push(plan);
    plan.fitToContent();
    plan.select({ kind: 'image', id: 'far' });
    click(plan, { x: 0, y: 0 }, false); // on a wall node, not on the image: the selected one is used
    click(plan, { x: 4, y: 0 }, false);
    expect(seen[0]?.imageId).toBe('far');
    expect(seen[0]?.measured).toBeCloseTo(4);
  });
});
