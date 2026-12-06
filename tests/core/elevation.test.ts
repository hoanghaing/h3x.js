import { describe, expect, it } from 'vitest';
import { elevation, type Floor, type Project } from '../../src/core';

function boxFloor(id: string, level: number, elevation: number): Floor {
  const n = (k: string, x: number, y: number) => ({ id: k, x, y });
  const w = (k: string, a: string, b: string) => ({ id: k, a, b, thickness: 0.2, height: 3 });
  return {
    id,
    level,
    elevation,
    wallHeight: 3,
    slabThickness: 0.2,
    nodes: { a: n('a', 0, 0), b: n('b', 10, 0), c: n('c', 10, 8), d: n('d', 0, 8) },
    walls: {
      w1: w('w1', 'a', 'b'),
      w2: w('w2', 'b', 'c'),
      w3: w('w3', 'c', 'd'),
      w4: w('w4', 'd', 'a'),
    },
    openings: {},
    rooms: { r: { id: 'r', walls: ['w1', 'w2', 'w3', 'w4'], name: '' } },
    items: {},
    columns: {},
    stairs: {},
    roofs: {},
    dimensions: {},
    levelMarks: {},
    texts: {},
    images: {},
  };
}

function house(): Project {
  const axis = (id: string, label: string, a: [number, number], b: [number, number]) => ({
    id,
    label,
    a: { x: a[0], y: a[1] },
    b: { x: b[0], y: b[1] },
  });
  return {
    version: 1,
    unit: 'm',
    meta: { name: 't', created: '' },
    floors: [boxFloor('f1', 0, 0), boxFloor('f2', 1, 3.2)],
    axes: {
      x1: axis('x1', '1', [0, -1], [0, 9]),
      x2: axis('x2', '2', [5, -1], [5, 9]),
      x3: axis('x3', '3', [10, -1], [10, 9]),
      ya: axis('ya', 'A', [-1, 0], [11, 0]),
      yb: axis('yb', 'B', [-1, 8], [11, 8]),
    },
  };
}

describe('elevation', () => {
  it('lists the axes running along the view, by position', () => {
    const e = elevation(house(), { facing: 'south' });
    expect(e.axes.map((a) => a.label)).toEqual(['1', '2', '3']);
    expect(e.axes.map((a) => a.u)).toEqual([0, 5, 10]);
    const east = elevation(house(), { facing: 'east' });
    expect(east.axes.map((a) => a.label).sort()).toEqual(['A', 'B']);
  });

  it('lists a level per floor', () => {
    const e = elevation(house(), { facing: 'south' });
    expect(e.levels.filter((l) => !l.top).map((l) => l.value)).toEqual([0, 3.2]);
  });

  it('spans the facade', () => {
    const s = elevation(house(), { facing: 'south' }).bounds;
    expect(s.u1 - s.u0).toBeCloseTo(10.2, 6);
    expect(s.v1).toBeCloseTo(6.2, 6);
    const e = elevation(house(), { facing: 'east' }).bounds;
    expect(e.u1 - e.u0).toBeCloseTo(8.2, 6);
  });

  it('puts the ground line under the building, longer than it', () => {
    const e = elevation(house(), { facing: 'south' });
    expect(e.ground.v).toBe(0);
    expect(e.ground.u0).toBeLessThan(e.bounds.u0);
    expect(e.ground.u1).toBeGreaterThan(e.bounds.u1);
  });

  it('leaves out faces below the ground', () => {
    const e = elevation(house(), { facing: 'south' });
    expect(e.faces.every((f) => Math.max(...f.polygon.map((p) => p.y)) > 0)).toBe(true);
  });

  it('is empty for an empty project', () => {
    const e = elevation(
      { version: 1, unit: 'm', meta: { name: '', created: '' }, floors: [] },
      {
        facing: 'north',
      },
    );
    expect(e.faces).toEqual([]);
    expect(e.axes).toEqual([]);
  });
});

describe('elevation levels', () => {
  it('leaves out levels under the ground', () => {
    const p = house();
    p.floors.unshift({ ...boxFloor('b1', -1, -3), walls: {}, nodes: {}, rooms: {} });
    const e = elevation(p, { facing: 'south' });
    expect(e.levels.map((l) => l.value)).toEqual([0, 3.2]);
  });
});

describe('elevation roof top', () => {
  it('is the same from every side', () => {
    const p = house();
    p.floors[1]!.roofs.R = {
      id: 'R',
      kind: 'pitched',
      follow: true,
      rooms: ['r'],
      wallEdges: { w2: { kind: 'gable' }, w4: { kind: 'gable' } },
      pitch: 30,
      base: 0,
      overhang: 0.5,
      gableOverhang: 0.3,
      thickness: 0.1,
      material: 'tile',
    };
    const tops = (['north', 'south', 'east', 'west'] as const).map(
      (facing) => elevation(p, { facing }).levels.find((l) => l.top)!.value,
    );
    for (const t of tops) expect(t).toBeCloseTo(tops[0]!, 9);
    expect(tops[0]).toBeGreaterThan(6.2);
  });
});

describe('elevation roofs and round solids', () => {
  function gabled(): Project {
    const p = house();
    p.floors = [p.floors[0]!];
    p.floors[0]!.roofs.R = {
      id: 'R',
      kind: 'pitched',
      follow: true,
      rooms: ['r'],
      wallEdges: { w2: { kind: 'gable' }, w4: { kind: 'gable' } },
      pitch: 30,
      base: 0,
      overhang: 0.5,
      gableOverhang: 0.3,
      thickness: 0.2,
      material: 'tile',
    };
    return p;
  }

  it('shows the roof overhang and thickness from the gable end', () => {
    const e = elevation(gabled(), { facing: 'east' });
    const roof = e.faces.filter((f) => f.kind === 'roof').flatMap((f) => f.polygon);
    // East facing looks west: u runs along +y; the walls span y -0.1..8.1, the eaves 0.5 more.
    expect(Math.min(...roof.map((p) => p.x))).toBeLessThan(-0.5);
    expect(Math.max(...roof.map((p) => p.x))).toBeGreaterThan(8.5);
  });

  it('draws no roof face in the plane of a gable wall', () => {
    const e = elevation(gabled(), { facing: 'east' });
    const flat = e.faces.filter(
      (f) => f.kind === 'roof' && f.polygon.length === 3 && Math.abs(f.depth + 10.1) < 1e-6,
    );
    expect(flat).toEqual([]);
  });

  it('puts the top level on the roof surface', () => {
    const e = elevation(gabled(), { facing: 'south' });
    const top = e.levels.find((l) => l.top)!.value;
    // Underside ridge: 3 m walls + (4 m half span + 0.1 + 0.5 overhang... ) measured from roofGeometry.
    const underside = Math.max(
      ...e.faces.filter((f) => f.kind === 'roof').flatMap((f) => f.polygon.map((p) => p.y)),
    );
    expect(top).toBeCloseTo(underside, 6);
    expect(top).toBeGreaterThan(3 + 4.1 * Math.tan(Math.PI / 6));
  });

  it('draws a round column as one outline', () => {
    const p = house();
    p.floors[0]!.columns.c = { id: 'c', x: 5, y: -1, shape: 'round', width: 0.4, rotation: 0 };
    const cols = elevation(p, { facing: 'south' }).faces.filter((f) => f.kind === 'column');
    expect(cols).toHaveLength(1);
    const us = cols[0]!.polygon.map((q) => q.x);
    expect(Math.max(...us) - Math.min(...us)).toBeCloseTo(0.4, 6);
  });
});
