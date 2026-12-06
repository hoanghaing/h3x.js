import { describe, expect, it } from 'vitest';
import { createPresetResolver, type Floor, type Opening, type Project } from '../../src/core';
import { modelFaces } from '../../src/core/views/faces';
import { oneRoomFloor } from '../fixtures/floors';

const presets = createPresetResolver();
const project = (f: Floor): Project => ({
  version: 1,
  unit: 'm',
  meta: { name: 't', created: '2026-01-01' },
  floors: [f],
});

function withOpening(patch: Partial<Opening>): Floor {
  const f = oneRoomFloor();
  f.openings = {
    o1: {
      id: 'o1',
      wall: 'w1',
      preset: 'x',
      offset: 2,
      width: 1.2,
      height: 1.4,
      sill: 0.9,
      type: 'window-casement',
      hinge: 'a',
      swing: 'left',
      ...patch,
    },
  };
  return f;
}

describe('elevation openings', () => {
  it('puts an opening on both faces of its wall, after that face', () => {
    const faces = modelFaces(project(withOpening({})), presets);
    const ops = faces.filter((f) => f.kind === 'opening');
    expect(ops).toHaveLength(2);
    for (const o of ops) {
      const zs = o.pts.map((p) => p.z);
      expect(Math.min(...zs)).toBeCloseTo(0.9, 9);
      expect(Math.max(...zs)).toBeCloseTo(2.3, 9);
      const wall = faces[o.over!]!;
      expect(wall.kind).toBe('wall');
      expect(wall.id).toBe('w1');
      // On the wall face plane, a hair in front of it.
      const ys = new Set(wall.pts.map((p) => p.y.toFixed(3)));
      expect(ys.size).toBe(1);
      expect(o.pts[0]!.y.toFixed(3)).toBe([...ys][0]);
    }
  });

  it('draws a two-leaf casement as frame, split line and two opening triangles', () => {
    const o = modelFaces(project(withOpening({ leaves: 2 })), presets).find(
      (f) => f.kind === 'opening',
    )!;
    expect(o.edges).toHaveLength(4 + 1 + 4);
  });

  it('draws slats on a rolling door', () => {
    const o = modelFaces(
      project(withOpening({ type: 'door-rolling', sill: 0, height: 2.4, width: 2 })),
      presets,
    ).find((f) => f.kind === 'opening')!;
    const flat = o.edges!.filter(([a, b]) => Math.abs(a.z - b.z) < 1e-9);
    expect(flat.length).toBeGreaterThanOrEqual(20);
  });

  it('gives a plain opening no lines', () => {
    const o = modelFaces(project(withOpening({ type: 'opening' })), presets).find(
      (f) => f.kind === 'opening',
    )!;
    expect(o.edges ?? []).toHaveLength(0);
  });
});
