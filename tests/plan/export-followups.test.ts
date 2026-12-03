// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { H3xDocument, type Project } from '../../src/core';
import { exportPlanSvg } from '../../src/plan/export/svg';
import { contentBounds } from '../../src/plan/export/sheet';
import { printPlan } from '../../src/plan/export/output';
import { oneRoomFloor, testPresets } from '../fixtures/floors';

afterEach(() => vi.useRealTimers());

const tall = () => {
  const f = oneRoomFloor();
  f.nodes.n2!.x = 1;
  f.nodes.n3!.x = 1;
  f.nodes.n3!.y = 16;
  f.nodes.n4!.y = 16;
  f.openings = {};
  return H3xDocument.fromProject(
    { version: 1, unit: 'm', meta: { name: 't', created: '' }, floors: [f] } as Project,
    { presets: testPresets },
  );
};

describe('export follow-ups', () => {
  it('a tall plan fits beside the title block', () => {
    const r = exportPlanSvg(tall(), { scale: 100, paper: 'A4', chains: false });
    expect(r.fits).toBe(true);
  });

  it('long title rows are cut to their cell', () => {
    const doc = tall();
    const long = 'Công trình nhà ở riêng lẻ của gia đình ông Nguyễn Văn A tại số 123 đường B';
    const r = exportPlanSvg(doc, { scale: 100, paper: 'A3', title: { project: long } });
    const svg = new DOMParser().parseFromString(r.svg, 'image/svg+xml').documentElement;
    const first = svg.querySelector('[data-h3x-title] text')!.textContent!;
    expect(first.endsWith('…')).toBe(true);
    expect(first.length).toBeLessThan(long.length);
  });

  it('the exported root has no editor-only attributes', () => {
    const r = exportPlanSvg(tall(), { scale: 100, paper: 'A3' });
    expect(r.svg).not.toContain('tabindex');
  });

  it('text bounds follow rotation', () => {
    const f = oneRoomFloor();
    f.texts.t = { id: 't', x: 0, y: -30, text: 'x'.repeat(20), size: 0.5, rotation: -90 };
    const b = contentBounds({ floors: [f] } as unknown as Project, f, {
      scale: 100,
      chains: false,
    });
    expect(b.min.y).toBeLessThan(-35); // 20 glyphs * 0.5 * 0.6 = 6 m downwards
  });

  it('printPlan removes its frame after printing', () => {
    vi.useFakeTimers();
    const iframe = printPlan('<svg xmlns="http://www.w3.org/2000/svg"/>', {
      widthMm: 210,
      heightMm: 297,
    });
    iframe.contentWindow!.print = vi.fn();
    vi.advanceTimersByTime(100);
    iframe.contentWindow!.dispatchEvent(new Event('afterprint'));
    expect(iframe.isConnected).toBe(false);
  });
});
