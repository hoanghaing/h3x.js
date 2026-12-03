// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  H3xDocument,
  addAxis,
  addDimension,
  addFloor,
  moveAxis,
  moveNode,
  removeDimension,
  removeFloor,
  removeNode,
  setDimensionOffset,
  type H3xValidationError,
  type Project,
} from '../../src/core';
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

const axesDoc = (): { doc: H3xDocument; v: string; h: string } => {
  const doc = mk();
  const v = addAxis('1', { x: 6, y: -1 }, { x: 6, y: 5 });
  const h = addAxis('A', { x: -1, y: 2 }, { x: 8, y: 2 });
  doc.execute(v);
  doc.execute(h);
  return { doc, v: v.createdId, h: h.createdId };
};

describe('dimension commands', () => {
  it('adds fixed and anchored ends, taking anchored coordinates from the anchor', () => {
    const { doc, v, h } = axesDoc();
    const cmd = addDimension({ x: 9, y: 9, node: 'n2' }, { x: 0, y: 0, axes: [v, h] }, 0.5);
    doc.execute(cmd);
    expect(doc.floor.dimensions[cmd.createdId]).toEqual({
      id: cmd.createdId,
      a: { x: 4, y: 0, node: 'n2' },
      b: { x: 6, y: 2, axes: [v, h] },
      offset: 0.5,
    });
    doc.execute(setDimensionOffset(cmd.createdId, -1));
    expect(doc.floor.dimensions[cmd.createdId]!.offset).toBe(-1);
    doc.execute(removeDimension(cmd.createdId));
    expect(doc.floor.dimensions[cmd.createdId]).toBeUndefined();
    doc.undo();
    expect(doc.floor.dimensions[cmd.createdId]).toBeDefined();
  });

  it('rejects bad input', () => {
    const { doc, v } = axesDoc();
    const add =
      (...args: Parameters<typeof addDimension>) =>
      () =>
        doc.execute(addDimension(...args));
    expect(code(add({ x: 0, y: 0 }, { x: 0.005, y: 0 }, 0))).toBe('dimension-invalid');
    expect(code(add({ x: 0, y: 0 }, { x: 1, y: 0 }, NaN))).toBe('dimension-invalid');
    expect(code(add({ x: 0, y: 0, node: 'nope' }, { x: 1, y: 0 }, 0))).toBe('dimension-invalid');
    expect(code(add({ x: 0, y: 0, axes: [v, v] }, { x: 1, y: 0 }, 0))).toBe('dimension-invalid');
    expect(code(add({ x: 0, y: 0, node: 'n1', axes: [v, v] }, { x: 1, y: 0 }, 0))).toBe(
      'dimension-invalid',
    );
    expect(code(() => doc.execute(removeDimension('nope')))).toBe('not-found');
  });

  it('follows a moved node in the same undo step', () => {
    const doc = mk();
    const cmd = addDimension({ x: 0, y: 0, node: 'n1' }, { x: 4, y: 0, node: 'n2' }, 0.5);
    doc.execute(cmd);
    doc.execute(moveNode('n2', { x: 5, y: 0 }));
    expect(doc.floor.dimensions[cmd.createdId]!.b).toEqual({ x: 5, y: 0, node: 'n2' });
    doc.undo();
    expect(doc.floor.dimensions[cmd.createdId]!.b).toEqual({ x: 4, y: 0, node: 'n2' });
    doc.redo();
    expect(doc.floor.dimensions[cmd.createdId]!.b.x).toBe(5);
  });

  it('a removed node freezes the end; undo restores the anchor', () => {
    const doc = mk();
    const cmd = addDimension({ x: 0, y: 0, node: 'n1' }, { x: 4, y: 4, node: 'n3' }, 0.5);
    doc.execute(cmd);
    doc.execute(removeNode('n3'));
    expect(doc.floor.dimensions[cmd.createdId]!.b).toEqual({ x: 4, y: 4 });
    doc.undo();
    expect(doc.floor.dimensions[cmd.createdId]!.b).toEqual({ x: 4, y: 4, node: 'n3' });
  });

  it('axis moves update dimensions on other floors; parallel axes drop the anchor', () => {
    const { doc, v, h } = axesDoc();
    const f2 = addFloor({ position: 'above' });
    doc.execute(f2);
    doc.setActiveFloor(f2.createdId);
    const cmd = addDimension({ x: 0, y: 0, axes: [v, h] }, { x: 0, y: 0 }, 0.3);
    doc.execute(cmd);
    doc.setActiveFloor('f1');
    doc.execute(moveAxis(v, { x: 7, y: -1 }, { x: 7, y: 5 }));
    const dim = () =>
      doc.project.floors.find((f) => f.id === f2.createdId)!.dimensions[cmd.createdId]!;
    expect(dim().a).toEqual({ x: 7, y: 2, axes: [v, h] });
    doc.execute(moveAxis(v, { x: 0, y: 4 }, { x: 8, y: 4 })); // now parallel to A
    expect(dim().a).toEqual({ x: 7, y: 2 });
  });

  it('loads old projects without dimensions', () => {
    const f = oneRoomFloor() as Partial<ReturnType<typeof oneRoomFloor>>;
    delete f.dimensions;
    const doc = H3xDocument.fromProject({
      version: 1,
      unit: 'm',
      meta: { name: 't', created: '' },
      floors: [f],
    } as Project);
    expect(doc.floor.dimensions).toEqual({});
  });

  it('undo of a floor removal brings its dimensions back', () => {
    const doc = mk();
    const f2 = addFloor({ position: 'above' });
    doc.execute(f2);
    doc.setActiveFloor(f2.createdId);
    const cmd = addDimension({ x: 0, y: 0 }, { x: 3, y: 0 }, 0.5);
    doc.execute(cmd);
    doc.setActiveFloor('f1');
    doc.execute(removeFloor(f2.createdId));
    doc.undo();
    const f = doc.project.floors.find((x) => x.id === f2.createdId)!;
    expect(f.dimensions[cmd.createdId]?.b.x).toBe(3);
  });

  it('rejects an id that is already used on the floor', () => {
    const doc = mk();
    doc.execute(addDimension({ x: 0, y: 0 }, { x: 3, y: 0 }, 0.5, 'd1'));
    expect(code(() => doc.execute(addDimension({ x: 0, y: 1 }, { x: 3, y: 1 }, 0.5, 'd1')))).toBe(
      'duplicate-id',
    );
    expect(code(() => doc.execute(addDimension({ x: 0, y: 1 }, { x: 3, y: 1 }, 0.5, 'n1')))).toBe(
      'duplicate-id',
    );
  });
});
