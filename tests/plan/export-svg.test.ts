// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { H3xDocument, addAxis, addLevelMark, type Project } from '../../src/core';
import { exportPlanSvg } from '../../src/plan/export/svg';
import { oneRoomFloor, testPresets } from '../fixtures/floors';

const mk = (): H3xDocument =>
  H3xDocument.fromProject(
    {
      version: 1,
      unit: 'm',
      meta: { name: 'Nhà anh Ba', created: '2026-01-01T00:00:00Z' },
      floors: [oneRoomFloor()],
    } as Project,
    { presets: testPresets },
  );

describe('exportPlanSvg', () => {
  it('builds a sheet in mm with the plan, a frame and a title block', () => {
    const doc = mk();
    doc.execute(addAxis('1', { x: 0, y: -1 }, { x: 0, y: 5 }));
    doc.execute(addLevelMark({ x: 1, y: 1 }));
    const before = JSON.stringify(doc.project);
    const bodyKids = document.body.childElementCount;
    const r = exportPlanSvg(doc, {
      scale: 100,
      paper: 'A3',
      presets: testPresets,
      title: { project: 'Nhà <anh> Ba & co', drawing: 'Mặt bằng tầng 1', date: '03/12/2026' },
    });
    expect(r.fits).toBe(true);
    expect([r.widthMm, r.heightMm]).toEqual([420, 297]);
    const svg = new DOMParser().parseFromString(r.svg, 'image/svg+xml').documentElement;
    expect(svg.getAttribute('width')).toBe('420mm');
    expect(svg.getAttribute('height')).toBe('297mm');
    expect(svg.getAttribute('viewBox')).toBe('0 0 1680 1188');
    expect(r.svg).not.toContain('NaN');
    expect(svg.querySelector('[class$="-layer-nodes"]')).toBeNull();
    expect(svg.querySelector('[class$="-layer-overlay"]')).toBeNull();
    expect(svg.querySelector('[class$="-underlay"]')).toBeNull();
    expect(svg.querySelector('[class$="-selected"]')).toBeNull();
    expect(svg.querySelectorAll('[data-h3x-kind="wall"]')).toHaveLength(4);
    expect(svg.querySelectorAll('[data-h3x-kind="axis"]')).toHaveLength(1);
    expect(svg.querySelector('[data-h3x-chain]')).not.toBeNull();
    expect(svg.querySelector('[data-h3x-north]')).not.toBeNull();
    expect(svg.querySelector('[data-h3x-scalebar]')).not.toBeNull();
    const texts = Array.from(svg.querySelectorAll('[data-h3x-title] text')).map(
      (t) => t.textContent,
    );
    expect(texts).toContain('Nhà <anh> Ba & co');
    expect(texts).toContain('Mặt bằng tầng 1');
    expect(texts.join(' ')).toContain('1:100');
    expect(r.svg).toContain('&lt;anh&gt;');
    // the live document and the page are untouched
    expect(JSON.stringify(doc.project)).toBe(before);
    expect(document.body.childElementCount).toBe(bodyKids);
  });

  it('reports a plan that does not fit the paper', () => {
    const r = exportPlanSvg(mk(), { scale: 20, paper: 'A4', presets: testPresets });
    expect(r.fits).toBe(false);
    expect(r.svg).toContain('<svg');
  });

  it('exports another floor than the active one', () => {
    const doc = mk();
    const r = exportPlanSvg(doc, { scale: 100, paper: 'A4', floorId: 'f1', presets: testPresets });
    expect(r.svg).toContain('data-h3x-kind="wall"');
    expect(() => exportPlanSvg(doc, { scale: 100, paper: 'A4', floorId: 'nope' })).toThrow();
  });
});
