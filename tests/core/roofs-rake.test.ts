import { describe, expect, it } from 'vitest';
import { roofGeometry } from '../../src/core/roofs/geometry';
import { oneRoomFloor } from '../fixtures/floors';
import type { Roof, RoofEdge, Vec2 } from '../../src/core/types';

describe('roof boundary labels', () => {
  it('an eave collinear with a gable of another arm stays an eave', () => {
    const points: Vec2[] = [
      { x: 0, y: 0 },
      { x: 6, y: 0 },
      { x: 6, y: 4 },
      { x: 4, y: 4 },
      { x: 4, y: 1.5 },
      { x: 2, y: 1.5 },
      { x: 2, y: 4 },
      { x: 0, y: 4 },
    ];
    const slope: RoofEdge = { kind: 'slope', pitch: 30 };
    const edges: RoofEdge[] = points.map((_, i) => (i === 6 ? { kind: 'gable' } : slope));
    const roof: Roof = {
      id: 'R',
      kind: 'pitched',
      follow: false,
      points,
      edges,
      pitch: 30,
      base: 0,
      overhang: 0,
      gableOverhang: 0,
      thickness: 0.1,
      material: 'tile',
    };
    const f = oneRoomFloor();
    f.roofs.R = roof;
    const g = roofGeometry(roof, f);
    expect(g.ok).toBe(true);
    const rakes = g.bodies.flatMap((b) => b.lines.filter((l) => l.kind === 'rake'));
    expect(rakes.length).toBeGreaterThan(0);
    for (const l of rakes) {
      expect(Math.max(l.a.x, l.b.x)).toBeLessThanOrEqual(2 + 1e-6); // only on the left arm's gable
    }
  });

  it('the overhang corner seam between two different pitches is a hip, not an eave', () => {
    const points: Vec2[] = [
      { x: 0, y: 0 },
      { x: 6, y: 0 },
      { x: 6, y: 4 },
      { x: 0, y: 4 },
    ];
    const edges: RoofEdge[] = [30, 50, 30, 50].map((pitch) => ({ kind: 'slope', pitch }));
    const roof: Roof = {
      id: 'R',
      kind: 'pitched',
      follow: false,
      points,
      edges,
      pitch: 30,
      base: 0,
      overhang: 0.6,
      gableOverhang: 0,
      thickness: 0.1,
      material: 'tile',
    };
    const f = oneRoomFloor();
    f.roofs.R = roof;
    const lines = roofGeometry(roof, f).bodies.flatMap((b) => b.lines);
    for (const l of lines.filter((x) => x.kind === 'eave')) {
      expect(Math.abs(l.a.z - l.b.z)).toBeLessThan(1e-6); // eaves are level
    }
  });
});
