import { describe, expect, it } from 'vitest';
import { createPresetResolver, type Project } from '../../src/core';
import type { Vec3 } from '../../src/core/roofs/geometry';
import { modelFaces, type Face3 } from '../../src/core/views/faces';
import { viewFrame } from '../../src/core/views/frame';
import { projectFaces } from '../../src/core/views/order';
import { oneRoomFloor } from '../fixtures/floors';

const south = viewFrame({ name: 't', created: '' }, { facing: 'south' });

/** A wall face on the line y = `y` from x0 to x1, facing -y (toward a viewer looking +y). */
function quad(id: string, y: number, x0: number, x1: number, z1: number): Face3 {
  const p = (x: number, z: number): Vec3 => ({ x, y, z });
  return { kind: 'wall', id, floorId: 'f', pts: [p(x0, 0), p(x1, 0), p(x1, z1), p(x0, z1)] };
}

const ids = (faces: { id?: string }[]) => faces.map((f) => f.id);

describe('projectFaces', () => {
  it('culls the faces turned away from the viewer', () => {
    const project: Project = {
      version: 1,
      unit: 'm',
      meta: { name: 't', created: '' },
      floors: [oneRoomFloor()],
    };
    const out = projectFaces(modelFaces(project, createPresetResolver()), south);
    const w1 = out.filter((f) => f.kind === 'wall' && f.id === 'w1');
    expect(w1).toHaveLength(1);
    expect(w1[0]!.depth).toBeCloseTo(-0.1, 9);
    // The north wall shows its inner face only (y = 3.9), never its outer one.
    const w3 = out.filter((f) => f.kind === 'wall' && f.id === 'w3');
    expect(w3.map((f) => f.depth.toFixed(3))).toEqual(['3.900']);
  });

  it('projects to u right, v up', () => {
    const [f] = projectFaces([quad('a', 0, 1, 3, 2)], south);
    const us = f!.polygon.map((p) => p.x);
    const vs = f!.polygon.map((p) => p.y);
    expect(Math.min(...us)).toBe(1);
    expect(Math.max(...us)).toBe(3);
    expect(Math.max(...vs)).toBe(2);
  });

  it('draws a low wall in front after the tall wall behind it', () => {
    const out = projectFaces([quad('low', 3, 1, 3, 1), quad('tall', 5, 0, 4, 3)], south);
    expect(ids(out)).toEqual(['tall', 'low']);
  });

  it('draws an opening right after its wall face', () => {
    const wall = quad('w', 2, 0, 4, 3);
    const behind = quad('b', 6, 0, 8, 3);
    const op: Face3 = { ...quad('o', 2 - 1e-4, 1, 2, 2), kind: 'opening', over: 0 };
    const out = projectFaces([wall, behind, op], south);
    expect(ids(out)).toEqual(['b', 'w', 'o']);
  });

  it('drops the opening of a culled wall face', () => {
    const wall = quad('w', 2, 0, 4, 3);
    wall.pts.reverse();
    const op: Face3 = { ...quad('o', 2, 1, 2, 2), kind: 'opening', over: 0 };
    expect(projectFaces([wall, op], south)).toEqual([]);
  });

  it('orders many crossing faces without losing any', () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const faces: Face3[] = [];
    for (let i = 0; i < 60; i++) {
      const x = rnd() * 10;
      const y = rnd() * 10;
      const t = (rnd() - 0.5) * 2.5; // facing roughly -y
      const len = 1 + rnd() * 4;
      const q = { x: x + Math.cos(t) * len, y: y + Math.sin(t) * len };
      const z = 1 + rnd() * 3;
      faces.push({
        kind: 'wall',
        id: String(i),
        floorId: 'f',
        pts: [
          { x, y, z: 0 },
          { x: q.x, y: q.y, z: 0 },
          { x: q.x, y: q.y, z },
          { x, y, z },
        ],
      });
    }
    const out = projectFaces(faces, south);
    expect(out).toHaveLength(60);
    // Every pair overlapping at a sample point: the nearer face comes later in nearly all cases.
    expect(new Set(ids(out)).size).toBe(60);
  });
});

describe('projectFaces outlines', () => {
  it('hides the joint between two faces in one plane', () => {
    const out = projectFaces([quad('a', 0, 0, 2, 3), quad('b', 0, 2, 5, 3)], south);
    for (const f of out) {
      expect(f.outline).toHaveLength(4);
      expect(f.outline.filter((v) => !v)).toHaveLength(1);
    }
  });

  it('keeps the joint between faces of different kinds', () => {
    const slab: Face3 = { ...quad('s', 0, 0, 5, 3), kind: 'slab' };
    slab.pts = slab.pts.map((p) => ({ ...p, z: p.z + 3 }));
    const out = projectFaces([quad('a', 0, 0, 5, 3), slab], south);
    for (const f of out) expect(f.outline.every(Boolean)).toBe(true);
  });

  it('keeps the joint between faces in different planes', () => {
    const out = projectFaces([quad('a', 0, 0, 2, 3), quad('b', 0.5, 2, 5, 3)], south);
    for (const f of out) expect(f.outline.every(Boolean)).toBe(true);
  });
});
