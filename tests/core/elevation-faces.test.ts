import { describe, expect, it } from 'vitest';
import { createPresetResolver, type Floor, type Project } from '../../src/core';
import { modelFaces } from '../../src/core/views/faces';
import { oneRoomFloor } from '../fixtures/floors';

const presets = createPresetResolver();

function project(...floors: Floor[]): Project {
  return { version: 1, unit: 'm', meta: { name: 't', created: '2026-01-01' }, floors };
}

function bare(): Floor {
  const f = oneRoomFloor();
  f.openings = {};
  return f;
}

describe('modelFaces', () => {
  it('returns nothing for an empty project', () => {
    expect(modelFaces(project(), presets)).toEqual([]);
  });

  it('gives two faces per wall and one slab band per outline edge', () => {
    const faces = modelFaces(project(bare()), presets);
    const walls = faces.filter((f) => f.kind === 'wall');
    expect(walls).toHaveLength(8);
    for (const w of walls) {
      expect(w.pts).toHaveLength(4);
      for (const p of w.pts) expect([0, 3.2]).toContain(p.z);
    }
    const slabs = faces.filter((f) => f.kind === 'slab');
    expect(slabs).toHaveLength(4);
    for (const s of slabs) for (const p of s.pts) expect([-0.15, 0]).toContain(p.z);
  });

  it('raises the outer face of a gable wall to the roof', () => {
    const f = bare();
    f.roofs.R1 = {
      id: 'R1',
      kind: 'pitched',
      follow: true,
      rooms: ['r1'],
      wallEdges: { w2: { kind: 'gable' }, w4: { kind: 'gable' } },
      pitch: 30,
      base: 0,
      overhang: 0,
      gableOverhang: 0,
      thickness: 0.1,
      material: 'tile',
    };
    const faces = modelFaces(project(f), presets);
    const w2 = faces.filter((x) => x.kind === 'wall' && x.id === 'w2');
    const peak = Math.max(...w2.flatMap((x) => x.pts.map((p) => p.z)));
    expect(peak).toBeGreaterThan(3.2 + 1);
    expect(w2.some((x) => x.pts.length >= 5)).toBe(true);
    expect(faces.some((x) => x.kind === 'roof')).toBe(true);
  });

  it('puts upper floors at their elevation', () => {
    const up = bare();
    up.id = 'f2';
    up.level = 1;
    up.elevation = 3.2;
    const faces = modelFaces(project(bare(), up), presets).filter(
      (x) => x.kind === 'wall' && x.floorId === 'f2',
    );
    expect(faces).toHaveLength(8);
    expect(Math.min(...faces.flatMap((x) => x.pts.map((p) => p.z)))).toBeCloseTo(3.2, 9);
  });

  it('gives the side faces of item boxes and columns', () => {
    const f = bare();
    f.items.i1 = {
      id: 'i1',
      mount: 'floor',
      preset: 'wardrobe-01',
      x: 2,
      y: 2,
      rotation: 0,
    };
    f.columns.c1 = { id: 'c1', x: 1, y: 1, shape: 'square', width: 0.3, rotation: 0 };
    const faces = modelFaces(project(f), presets);
    expect(faces.filter((x) => x.kind === 'item').length).toBeGreaterThanOrEqual(4);
    expect(faces.filter((x) => x.kind === 'column')).toHaveLength(4);
  });
});
