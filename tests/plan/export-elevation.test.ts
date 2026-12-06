// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { H3xDocument, type Floor, type Project } from '../../src/core';
import { exportElevationSvg } from '../../src/plan/export/elevation';
import { oneRoomFloor } from '../fixtures/floors';

/** A 10 m wide, 4 m deep house of two floors with axes 1–3 along y and a window on the south wall. */
function house(): H3xDocument {
  const f1 = oneRoomFloor();
  f1.nodes.n2!.x = 10;
  f1.nodes.n3!.x = 10;
  f1.openings.o1 = { ...f1.openings.o1!, type: 'window-casement', sill: 0.9, height: 1.4 };
  const f2: Floor = structuredClone(f1);
  f2.id = 'f2';
  f2.level = 1;
  f2.elevation = 3.2;
  const axis = (id: string, x: number) => ({ id, label: id, a: { x, y: -1 }, b: { x, y: 5 } });
  return H3xDocument.fromProject({
    version: 1,
    unit: 'm',
    meta: { name: 'Nhà anh Ba', created: '2026-01-01T00:00:00Z' },
    floors: [f1, f2],
    axes: { '1': axis('1', 0), '2': axis('2', 5), '3': axis('3', 10) },
  } as Project);
}

const parse = (svg: string) =>
  new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;

describe('exportElevationSvg', () => {
  it('draws the facade at scale on a titled sheet', () => {
    const doc = house();
    const before = JSON.stringify(doc.project);
    const r = exportElevationSvg(doc, { view: { facing: 'south' }, scale: 100, paper: 'A3' });
    expect(JSON.stringify(doc.project)).toBe(before);
    expect(r.fits).toBe(true);
    expect([r.widthMm, r.heightMm]).toEqual([420, 297]);
    const svg = parse(r.svg);
    expect(svg.getAttribute('width')).toBe('420mm');
    const walls = Array.from(svg.querySelectorAll('polygon[data-kind="wall"]'));
    const xs = walls.flatMap((p) =>
      p
        .getAttribute('points')!
        .trim()
        .split(/\s+/)
        .map((pair) => Number(pair.split(',')[0])),
    );
    // 10.2 m of facade at 1:100 = 102 mm = 408 px (0.25 mm per px).
    expect((Math.max(...xs) - Math.min(...xs)) * 0.25).toBeCloseTo(102, 3);
    expect(svg.querySelectorAll('polygon[data-kind="opening"]').length).toBeGreaterThan(0);
    expect(r.svg).toContain('Elevation, south');
    expect(r.svg).toContain('Nhà anh Ba');
  });

  it('outlines faces without the joints between faces in one plane', () => {
    const r = exportElevationSvg(house(), { view: { facing: 'east' }, scale: 100, paper: 'A3' });
    const svg = parse(r.svg);
    const wall = svg.querySelector('polygon[data-kind="wall"]')!;
    expect(wall.getAttribute('stroke')).toBe('#fff');
    const outline = wall.nextElementSibling!;
    expect(outline.tagName).toBe('path');
    expect(outline.getAttribute('d')).toMatch(/^M/);
  });

  it('marks the floor levels and the axes', () => {
    const r = exportElevationSvg(house(), { view: { facing: 'south' }, scale: 100, paper: 'A3' });
    const texts = Array.from(parse(r.svg).querySelectorAll('[data-h3x-level] text')).map(
      (t) => t.textContent,
    );
    // The document stacks floor 2 on floor 1: 3.2 m of walls + a 0.15 m slab.
    expect(texts).toEqual(['±0.000', '+3.350']);
    const axes = Array.from(parse(r.svg).querySelectorAll('[data-h3x-axis] text')).map(
      (t) => t.textContent,
    );
    expect(axes).toEqual(['1', '2', '3']);
  });

  it('can leave the levels and axes out and name the drawing', () => {
    const r = exportElevationSvg(house(), {
      view: { facing: 'north' },
      scale: 100,
      paper: 'A3',
      axes: false,
      levels: false,
      title: { drawing: 'Mặt đứng trục 3-1' },
    });
    expect(r.svg).not.toContain('data-h3x-level');
    expect(r.svg).not.toContain('data-h3x-axis');
    expect(r.svg).toContain('Mặt đứng trục 3-1');
  });

  it('reports a drawing too large for the paper', () => {
    const r = exportElevationSvg(house(), { view: { facing: 'south' }, scale: 20, paper: 'A4' });
    expect(r.fits).toBe(false);
  });

  it('exports an empty project as an empty sheet', () => {
    const doc = H3xDocument.create();
    const r = exportElevationSvg(doc, { view: { facing: 'east' }, scale: 100, paper: 'A4' });
    expect(parse(r.svg).querySelectorAll('polygon').length).toBe(0);
  });
});

describe('exportElevationSvg sheets on one page', () => {
  it('gives each sheet its own clip id', () => {
    const id = (svg: string) => /clipPath id="([^"]+)"/.exec(svg)![1];
    const a = exportElevationSvg(house(), { view: { facing: 'south' }, scale: 100, paper: 'A3' });
    const b = exportElevationSvg(house(), { view: { facing: 'north' }, scale: 100, paper: 'A3' });
    expect(id(a.svg)).not.toBe(id(b.svg));
  });
});
