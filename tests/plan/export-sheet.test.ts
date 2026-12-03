import { describe, expect, it } from 'vitest';
import { contentBounds, paperSize, pngSize, sheetLayout } from '../../src/plan/export/sheet';
import { oneRoomFloor } from '../fixtures/floors';
import type { Project } from '../../src/core';

describe('sheet maths', () => {
  it('paper sizes in mm, landscape by default', () => {
    expect(paperSize('A3')).toEqual({ width: 420, height: 297 });
    expect(paperSize('A4', 'portrait')).toEqual({ width: 210, height: 297 });
    expect(paperSize('A1')).toEqual({ width: 841, height: 594 });
    expect(paperSize({ width: 300, height: 200 }, 'portrait')).toEqual({ width: 200, height: 300 });
  });

  it('frame, title block and drawing area', () => {
    const s = sheetLayout({ width: 420, height: 297 });
    expect(s.frame).toEqual({ x: 20, y: 10, width: 390, height: 277 });
    expect(s.title).toEqual({ x: 290, y: 255, width: 120, height: 32 });
    expect(s.area).toEqual({ x: 20, y: 10, width: 390, height: 245 });
  });

  it('content bounds cover walls, axes and notes plus room for chain rows', () => {
    const f = oneRoomFloor();
    f.texts.t = { id: 't', x: 9, y: 1, text: 'a', size: 0.25, rotation: 0 };
    const p = {
      floors: [f],
      axes: { a: { id: 'a', label: 'A', a: { x: -3, y: 0 }, b: { x: 4, y: 0 } } },
    } as unknown as Project;
    const plain = contentBounds(p, f, { scale: 100, chains: false });
    expect(plain.min.x).toBeLessThanOrEqual(-3);
    expect(plain.max.x).toBeGreaterThanOrEqual(9);
    const withChains = contentBounds(p, f, { scale: 100, chains: true });
    expect(withChains.min.y).toBeCloseTo(plain.min.y - 2.4); // 24 mm at 1:100
  });

  it('png size from dpi', () => {
    expect(pngSize(420, 297, 150)).toEqual({ width: 2480, height: 1754 });
  });
});
