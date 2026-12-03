// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import {
  H3xDocument,
  addFloor,
  addImage,
  calibrateImage,
  removeFloor,
  removeImage,
  updateImage,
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
const href = 'data:image/png;base64,iVBORw0KGgo=';

describe('floor images', () => {
  it('adds with defaults, updates and removes', () => {
    const doc = mk();
    const cmd = addImage({ href, x: 2, y: 2, width: 8, height: 6 });
    doc.execute(cmd);
    const id = cmd.createdId;
    expect(doc.floor.images[id]).toEqual({
      id,
      href,
      x: 2,
      y: 2,
      width: 8,
      height: 6,
      rotation: 0,
      opacity: 0.5,
    });
    doc.execute(updateImage(id, { opacity: 0.3, locked: true, rotation: 10 }));
    expect(doc.floor.images[id]).toMatchObject({ opacity: 0.3, locked: true, rotation: 10 });
    doc.execute(updateImage(id, { locked: false }));
    expect(doc.floor.images[id]!.locked).toBeUndefined();
    doc.execute(removeImage(id));
    expect(doc.floor.images[id]).toBeUndefined();
    doc.undo();
    expect(doc.floor.images[id]).toBeDefined();
  });

  it('rejects bad input', () => {
    const doc = mk();
    const add = (o: Partial<Parameters<typeof addImage>[0]>) => () =>
      doc.execute(addImage({ href, x: 0, y: 0, width: 1, height: 1, ...o }));
    expect(code(add({ href: '' }))).toBe('image-invalid');
    expect(code(add({ width: 0 }))).toBe('image-invalid');
    expect(code(add({ opacity: 1.5 }))).toBe('image-invalid');
    expect(code(add({ x: NaN }))).toBe('image-invalid');
  });

  it('calibrates about the first point', () => {
    const doc = mk();
    const cmd = addImage({ href, x: 5, y: 5, width: 10, height: 4 });
    doc.execute(cmd);
    // the points are 2 m apart on the image now; they really are 4 m apart
    doc.execute(calibrateImage(cmd.createdId, { x: 1, y: 5 }, { x: 3, y: 5 }, 4));
    const im = doc.floor.images[cmd.createdId]!;
    expect(im.width).toBeCloseTo(20);
    expect(im.height).toBeCloseTo(8);
    expect(im.x).toBeCloseTo(9); // 1 + (5 - 1) * 2
    expect(im.y).toBeCloseTo(5);
    expect(
      code(() => doc.execute(calibrateImage(cmd.createdId, { x: 1, y: 1 }, { x: 1, y: 1 }, 4))),
    ).toBe('image-invalid');
    expect(
      code(() => doc.execute(calibrateImage(cmd.createdId, { x: 1, y: 1 }, { x: 2, y: 1 }, 0))),
    ).toBe('image-invalid');
  });

  it('floor removal undo restores images; ids are checked', () => {
    const doc = mk();
    const f2 = addFloor({ position: 'above' });
    doc.execute(f2);
    doc.setActiveFloor(f2.createdId);
    doc.execute(addImage({ href, x: 0, y: 0, width: 1, height: 1 }, 'i1'));
    expect(code(() => doc.execute(addImage({ href, x: 0, y: 0, width: 1, height: 1 }, 'i1')))).toBe(
      'duplicate-id',
    );
    doc.setActiveFloor('f1');
    doc.execute(removeFloor(f2.createdId));
    doc.undo();
    expect(doc.project.floors.find((f) => f.id === f2.createdId)!.images.i1).toBeDefined();
  });

  it('image commands copy images shallowly (no deep clone of large hrefs)', () => {
    const doc = mk();
    doc.execute(addImage({ href, x: 0, y: 0, width: 1, height: 1 }, 'i1'));
    const ctx = { floor: doc.floor, floorId: doc.activeFloorId, project: doc.project };
    const spy = vi.spyOn(globalThis, 'structuredClone');
    updateImage('i1', { x: 2 }).run(ctx);
    calibrateImage('i1', { x: 0, y: 0 }, { x: 1, y: 0 }, 2).run(ctx);
    removeImage('i1').run(ctx);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});
