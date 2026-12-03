// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { H3xDocument } from '../../src/core/document/H3xDocument';
import {
  addAxis,
  axisLetter,
  createAxisGrid,
  moveAxis,
  removeAxis,
  renameAxis,
} from '../../src/core/commands/axes';
import { addFloor, addColumn } from '../../src/core';
import type { H3xValidationError } from '../../src/core/errors';
import type { EntityChange } from '../../src/core/document/changes';
import type { Project } from '../../src/core/types';
import { oneRoomFloor, testPresets } from '../fixtures/floors';

const mk = (): H3xDocument =>
  H3xDocument.fromProject(
    {
      version: 1,
      unit: 'm',
      meta: { name: 't', created: '2026-01-01T00:00:00Z' },
      floors: [oneRoomFloor()],
    } as Project,
    { presets: testPresets },
  );

const code = (fn: () => unknown): string | undefined => {
  try {
    fn();
  } catch (e) {
    return (e as H3xValidationError).issues?.[0]?.code;
  }
  return undefined;
};

describe('axis commands', () => {
  it('addAxis stores a project-level axis and undoes / redoes', () => {
    const doc = mk();
    let changes: EntityChange[] = [];
    doc.on('change', (e) => (changes = e.changes));
    const cmd = addAxis('A', { x: 0, y: 0 }, { x: 10, y: 0 });
    doc.execute(cmd);
    const id = cmd.createdId;
    expect(doc.project.axes?.[id]).toEqual({
      id,
      label: 'A',
      a: { x: 0, y: 0 },
      b: { x: 10, y: 0 },
    });
    expect(changes[0]).toMatchObject({ kind: 'axis', id });
    expect(changes[0]!.floorId).toBeUndefined();
    doc.undo();
    expect(doc.project.axes?.[id]).toBeUndefined();
    doc.redo();
    expect(doc.project.axes?.[id]?.label).toBe('A');
  });

  it('rejects empty and duplicate (case-insensitive) labels', () => {
    const doc = mk();
    doc.execute(addAxis('A', { x: 0, y: 0 }, { x: 10, y: 0 }));
    expect(code(() => doc.execute(addAxis('a', { x: 0, y: 1 }, { x: 10, y: 1 })))).toBe(
      'axis-label',
    );
    expect(code(() => doc.execute(addAxis('  ', { x: 0, y: 1 }, { x: 10, y: 1 })))).toBe(
      'axis-label',
    );
  });

  it('rejects too short or non-finite axes', () => {
    const doc = mk();
    expect(code(() => doc.execute(addAxis('A', { x: 0, y: 0 }, { x: 0.001, y: 0 })))).toBe(
      'axis-invalid',
    );
    expect(code(() => doc.execute(addAxis('A', { x: 0, y: 0 }, { x: NaN, y: 0 })))).toBe(
      'axis-invalid',
    );
  });

  it('moves, renames and removes', () => {
    const doc = mk();
    const a = addAxis('A', { x: 0, y: 0 }, { x: 10, y: 0 });
    const b = addAxis('B', { x: 0, y: 5 }, { x: 10, y: 5 });
    doc.execute(a);
    doc.execute(b);
    doc.execute(moveAxis(a.createdId, { x: 0, y: 1 }, { x: 8, y: 1 }));
    expect(doc.project.axes?.[a.createdId]).toMatchObject({ a: { x: 0, y: 1 }, b: { x: 8, y: 1 } });
    doc.execute(renameAxis(a.createdId, 'a')); // own label, other case
    expect(doc.project.axes?.[a.createdId]?.label).toBe('a');
    expect(code(() => doc.execute(renameAxis(a.createdId, 'b')))).toBe('axis-label');
    doc.execute(removeAxis(b.createdId));
    expect(doc.project.axes?.[b.createdId]).toBeUndefined();
    expect(code(() => doc.execute(removeAxis('nope')))).toBe('not-found');
    expect(code(() => doc.execute(moveAxis('nope', { x: 0, y: 0 }, { x: 1, y: 0 })))).toBe(
      'not-found',
    );
  });

  it('is shared by every floor and untouched by floor-scoped commands', () => {
    const doc = mk();
    const a = addAxis('1', { x: 0, y: -1 }, { x: 0, y: 6 });
    doc.execute(a);
    const f2 = addFloor({ position: 'above' });
    doc.execute(f2);
    doc.setActiveFloor(f2.createdId);
    doc.execute(addColumn({ x: 1, y: 1, shape: 'round', width: 0.3 }));
    expect(doc.project.axes?.[a.createdId]?.label).toBe('1');
    doc.execute(moveAxis(a.createdId, { x: 1, y: -1 }, { x: 1, y: 6 }));
    expect(doc.project.axes?.[a.createdId]?.a.x).toBe(1);
  });
});

describe('axis grid helper', () => {
  it('axisLetter skips I and O, then doubles', () => {
    expect([0, 7, 8, 13, 23, 24, 25].map(axisLetter)).toEqual([
      'A',
      'H',
      'J',
      'P',
      'Z',
      'AA',
      'AB',
    ]);
  });

  const byLabel = (
    doc: H3xDocument,
  ): Record<string, { a: { x: number; y: number }; b: { x: number; y: number } }> =>
    Object.fromEntries(Object.values(doc.project.axes ?? {}).map((x) => [x.label, x]));

  it('builds numbered and lettered axes with 1 m overhang, one undo step', () => {
    const doc = mk();
    doc.execute(createAxisGrid({ origin: { x: 0, y: 0 }, xSpacings: [4, 3], ySpacings: [5] }));
    const m = byLabel(doc);
    expect(Object.keys(m).sort()).toEqual(['1', '2', '3', 'A', 'B']);
    expect(m['1']).toMatchObject({ a: { x: 0, y: -1 }, b: { x: 0, y: 6 } });
    expect(m['2']).toMatchObject({ a: { x: 4, y: -1 }, b: { x: 4, y: 6 } });
    expect(m['3']).toMatchObject({ a: { x: 7, y: -1 }, b: { x: 7, y: 6 } });
    expect(m['A']).toMatchObject({ a: { x: -1, y: 0 }, b: { x: 8, y: 0 } });
    expect(m['B']).toMatchObject({ a: { x: -1, y: 5 }, b: { x: 8, y: 5 } });
    doc.undo();
    expect(doc.project.axes).toBeUndefined();
  });

  it('rotates about the origin', () => {
    const doc = mk();
    doc.execute(
      createAxisGrid({ origin: { x: 1, y: 1 }, angle: Math.PI / 2, xSpacings: [4], ySpacings: [] }),
    );
    const m = byLabel(doc);
    expect(m['2']!.a.x).toBeCloseTo(2);
    expect(m['2']!.a.y).toBeCloseTo(5);
    expect(m['2']!.b.x).toBeCloseTo(0);
  });

  it('continues after existing labels', () => {
    const doc = mk();
    doc.execute(addAxis('1', { x: 20, y: 0 }, { x: 20, y: 5 }));
    doc.execute(addAxis('A', { x: 20, y: 9 }, { x: 25, y: 9 }));
    doc.execute(createAxisGrid({ origin: { x: 0, y: 0 }, xSpacings: [4], ySpacings: [4] }));
    expect(Object.keys(byLabel(doc)).sort()).toEqual(['1', '2', '3', 'A', 'B', 'C']);
  });

  it('rejects bad spacings', () => {
    const doc = mk();
    const g = (x: number[], y: number[]) => () =>
      doc.execute(createAxisGrid({ origin: { x: 0, y: 0 }, xSpacings: x, ySpacings: y }));
    expect(code(g([4, 0], [3]))).toBe('axis-invalid');
    expect(code(g([-1], []))).toBe('axis-invalid');
    expect(code(g([], []))).toBe('axis-invalid');
    expect(code(g([NaN], []))).toBe('axis-invalid');
    const one = (overhang: number) => () =>
      doc.execute(
        createAxisGrid({ origin: { x: 0, y: 0 }, xSpacings: [4], ySpacings: [], overhang }),
      );
    expect(code(one(0))).toBe('axis-invalid'); // zero-length lines
    expect(code(one(Infinity))).toBe('axis-invalid');
    expect(doc.project.axes).toBeUndefined();
  });
});
