// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { H3xDocument, setNorth, type Project } from '../../src/core';
import { H3xPlan } from '../../src/plan/H3xPlan';
import { scaleBarStep } from '../../src/plan/decorations';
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
  const plan = new H3xPlan(el, doc);
  plans.push(plan);
  return { plan, doc };
}
afterEach(() => {
  for (const p of plans) p.dispose();
  plans = [];
});

describe('scaleBarStep', () => {
  it('picks 1, 2 or 5 x 10^n m closest to the target width', () => {
    expect(scaleBarStep(100)).toBe(1);
    expect(scaleBarStep(40)).toBe(2);
    expect(scaleBarStep(22)).toBe(5);
    expect(scaleBarStep(5)).toBe(20);
    expect(scaleBarStep(1000)).toBe(0.1);
  });
});

describe('plan decorations', () => {
  it('north arrow follows the project north and stays on screen', () => {
    const { plan, doc } = planOf();
    expect(plan.svg.querySelector('[data-h3x-north]')).toBeNull();
    plan.setNorthArrow(true);
    const arrow = () => plan.svg.querySelector('[data-h3x-north]')!;
    expect(arrow().getAttribute('transform')).toBe('translate(760,40) rotate(0)');
    doc.execute(setNorth(30));
    expect(arrow().getAttribute('transform')).toBe('translate(760,40) rotate(-30)');
    plan.setView({ cx: 10, cy: 10, scale: 20 });
    expect(arrow().getAttribute('transform')).toBe('translate(760,40) rotate(-30)');
    plan.setNorthArrow(false);
    expect(plan.svg.querySelector('[data-h3x-north]')).toBeNull();
  });

  it('scale bar shows a step that fits the zoom', () => {
    const { plan } = planOf();
    plan.setScaleBar(true);
    plan.setView({ scale: 40 });
    const bar = plan.svg.querySelector('[data-h3x-scalebar]')!;
    expect(Array.from(bar.querySelectorAll('text')).map((t) => t.textContent)).toEqual([
      '0',
      '2 m',
    ]);
    plan.setView({ scale: 100 });
    expect(
      Array.from(plan.svg.querySelectorAll('[data-h3x-scalebar] text')).map((t) => t.textContent),
    ).toEqual(['0', '1 m']);
  });

  it('wall style hatch toggles a class and a pattern scaled to the zoom', () => {
    const { plan } = planOf();
    expect(plan.wallStyle).toBe('solid');
    plan.setWallStyle('hatch');
    expect(plan.svg.classList.contains('h3x-plan-hatch')).toBe(true);
    const pattern = plan.svg.querySelector('pattern#h3x-plan-hatch-pattern')!;
    plan.setView({ scale: 50 });
    expect(pattern.getAttribute('patternTransform')).toBe('scale(0.02) rotate(45)');
    plan.setWallStyle('solid');
    expect(plan.svg.classList.contains('h3x-plan-hatch')).toBe(false);
  });

  it('insets move the north arrow and scale bar away from covered edges', () => {
    const { plan } = planOf();
    plan.setNorthArrow(true);
    plan.setScaleBar(true);
    plan.setDecorationInsets({ top: 100, right: 10, bottom: 50, left: 30 });
    expect(plan.svg.querySelector('[data-h3x-north]')!.getAttribute('transform')).toBe(
      'translate(750,140) rotate(0)',
    );
    expect(plan.svg.querySelector('[data-h3x-scalebar]')!.getAttribute('transform')).toBe(
      'translate(50,530)',
    );
  });
});
