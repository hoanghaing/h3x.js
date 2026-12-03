// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import {
  H3xDocument,
  addAsset,
  addItem,
  setPreset,
  type PresetAssets,
  type Project,
} from '../../src/core';
import { H3xPlan } from '../../src/plan/H3xPlan';
import { ItemTool } from '../../src/plan/tools/ItemTool';
import { oneRoomFloor } from '../fixtures/floors';

const SVG = 'data:image/svg+xml;base64,PHN2Zy8+';

let plans: H3xPlan[] = [];
function makePlan(opts: ConstructorParameters<typeof H3xPlan>[2] = {}): H3xPlan {
  const el = document.createElement('div');
  Object.defineProperty(el, 'clientWidth', { configurable: true, value: 800 });
  Object.defineProperty(el, 'clientHeight', { configurable: true, value: 600 });
  document.body.appendChild(el);
  const floor = oneRoomFloor();
  floor.openings = {};
  const doc = H3xDocument.fromProject({
    version: 1,
    unit: 'm',
    meta: { name: 't', created: '' },
    floors: [floor],
  } as Project);
  const plan = new H3xPlan(el, doc, opts);
  plans.push(plan);
  return plan;
}
afterEach(() => {
  for (const p of plans) p.dispose();
  plans = [];
});

function withPreset(plan: H3xPlan, assets: PresetAssets, mount: 'floor' | 'wall' = 'floor') {
  plan.doc.execute(addAsset({ id: 'a1', mime: 'image/svg+xml', data: SVG }));
  plan.doc.execute(
    setPreset({
      id: 'p',
      mount,
      footprint: { w: 2, d: 1, h: 0.8 },
      symbol: 'sofa',
      assets,
    }),
  );
}
const parts = (plan: H3xPlan, id: string) => {
  const g = plan.svg.querySelector(`[data-h3x-kind="item"][data-h3x-id="${id}"]`)!;
  return {
    poly: g.querySelector('polygon')!,
    path: g.querySelector('path')!,
    image: g.querySelector('image')!,
  };
};
/** Determinant of the 2 x 2 part of a chain of matrix(...) transforms. */
function det(t: string): number {
  const ms = [...t.matchAll(/matrix\(([^)]*)\)/g)].map((m) => m[1]!.split(',').map(Number));
  let [a, b, c, d] = [1, 0, 0, 1];
  for (const [e, f, g, h] of ms) {
    [a, b, c, d] = [a * e! + c * f!, b * e! + d * f!, a * g! + c * h!, b * g! + d * h!];
  }
  return a * d - b * c;
}

describe('item SVG symbols in the plan', () => {
  it('draws the symbol file over the footprint instead of the built-in drawing', () => {
    const plan = makePlan();
    withPreset(plan, { symbol: 'asset:a1' });
    const cmd = addItem({ mount: 'floor', preset: 'p', x: 2, y: 2, rotation: 0 });
    plan.doc.execute(cmd);
    const { poly, path, image } = parts(plan, cmd.createdId);
    expect(poly.getAttribute('points')).not.toBe('');
    expect(image.getAttribute('href')).toBe(SVG);
    expect(image.getAttribute('display')).not.toBe('none');
    expect(image.getAttribute('width')).toBe('2');
    expect(image.getAttribute('height')).toBe('1');
    expect(image.getAttribute('preserveAspectRatio')).toBe('none');
    expect(path.getAttribute('display')).toBe('none');
    // Not mirrored on screen: frame x image placement keeps the orientation the view flips.
    expect(det(image.getAttribute('transform')!)).toBeLessThan(0);
  });

  it('keeps proportions with fit uniform and is not mirrored on a mirrored wall frame', () => {
    const plan = makePlan();
    withPreset(plan, { symbol: 'asset:a1', fit: 'uniform' }, 'wall');
    for (const side of ['left', 'right'] as const) {
      const cmd = addItem({
        mount: 'wall',
        preset: 'p',
        wall: 'w3',
        side,
        offset: 2,
        elevation: 0,
      });
      plan.doc.execute(cmd);
      const { image } = parts(plan, cmd.createdId);
      expect(image.getAttribute('preserveAspectRatio')).toBe('xMidYMid meet');
      expect(det(image.getAttribute('transform')!), side).toBeLessThan(0);
    }
  });

  it('falls back to the built-in drawing when the file fails or is missing', () => {
    const plan = makePlan();
    withPreset(plan, { symbol: 'https://cdn.example/broken.svg' });
    const cmd = addItem({ mount: 'floor', preset: 'p', x: 2, y: 2, rotation: 0 });
    plan.doc.execute(cmd);
    let { path, image } = parts(plan, cmd.createdId);
    expect(image.getAttribute('href')).toBe('https://cdn.example/broken.svg');
    image.dispatchEvent(new Event('error'));
    ({ path, image } = parts(plan, cmd.createdId));
    expect(image.getAttribute('display')).toBe('none');
    expect(path.getAttribute('display')).not.toBe('none');
    expect(path.getAttribute('d')).not.toBe('');
    // A later redraw does not bring the broken file back.
    plan.doc.execute(addItem({ mount: 'floor', preset: 'chair-01', x: 1, y: 3, rotation: 0 }));
    plan.doc.undo();
    expect(parts(plan, cmd.createdId).image.getAttribute('display')).toBe('none');
  });

  it('follows preset changes and leaves presets without files as before', () => {
    const plan = makePlan();
    const chair = addItem({ mount: 'floor', preset: 'chair-01', x: 1, y: 1, rotation: 0 });
    plan.doc.execute(chair);
    expect(parts(plan, chair.createdId).image.getAttribute('display')).toBe('none');
    expect(parts(plan, chair.createdId).path.getAttribute('display')).not.toBe('none');
    withPreset(plan, {});
    const cmd = addItem({ mount: 'floor', preset: 'p', x: 2.5, y: 2.5, rotation: 0 });
    plan.doc.execute(cmd);
    expect(parts(plan, cmd.createdId).image.getAttribute('display')).toBe('none');
    plan.doc.execute(
      setPreset({
        id: 'p',
        mount: 'floor',
        footprint: { w: 2, d: 1, h: 0.8 },
        assets: { symbol: 'asset:a1' },
      }),
    );
    expect(parts(plan, cmd.createdId).image.getAttribute('href')).toBe(SVG);
    expect(parts(plan, cmd.createdId).image.getAttribute('display')).not.toBe('none');
  });

  it('shows the symbol file in the item tool ghost', () => {
    const tool = new ItemTool({ preset: 'p' });
    const plan = makePlan({ tool });
    withPreset(plan, { symbol: 'asset:a1' });
    const s = plan.planToScreen({ x: 2, y: 2 });
    const e = new MouseEvent('pointermove', { clientX: s.x, clientY: s.y, bubbles: true });
    Object.defineProperty(e, 'pointerId', { value: 1 });
    plan.svg.dispatchEvent(e);
    expect(plan.svg.querySelector('.h3x-plan-ghost image')?.getAttribute('href')).toBe(SVG);
  });
});
