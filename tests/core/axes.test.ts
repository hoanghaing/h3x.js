// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { H3xDocument } from '../../src/core/document/H3xDocument';
import { addAxis, moveAxis, removeAxis, renameAxis } from '../../src/core/commands/axes';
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
