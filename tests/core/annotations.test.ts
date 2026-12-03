// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  H3xDocument,
  addFloor,
  addLevelMark,
  addText,
  levelLabel,
  levelValue,
  removeFloor,
  removeLevelMark,
  removeText,
  setNorth,
  updateLevelMark,
  updateText,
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

describe('level marks', () => {
  it('adds, updates (override and clear) and removes', () => {
    const doc = mk();
    const cmd = addLevelMark({ x: 1, y: 2 });
    doc.execute(cmd);
    const id = cmd.createdId;
    expect(doc.floor.levelMarks[id]).toEqual({ id, x: 1, y: 2 });
    expect(levelValue(doc.floor, doc.floor.levelMarks[id]!)).toBe(0);
    doc.execute(updateLevelMark(id, { value: -0.15, x: 2 }));
    expect(doc.floor.levelMarks[id]).toEqual({ id, x: 2, y: 2, value: -0.15 });
    doc.execute(updateLevelMark(id, { value: null }));
    expect(doc.floor.levelMarks[id]!.value).toBeUndefined();
    doc.execute(removeLevelMark(id));
    expect(doc.floor.levelMarks[id]).toBeUndefined();
    doc.undo();
    expect(doc.floor.levelMarks[id]).toBeDefined();
  });

  it('formats labels', () => {
    expect(levelLabel(0)).toBe('±0.000');
    expect(levelLabel(3.6)).toBe('+3.600');
    expect(levelLabel(-0.15)).toBe('-0.150');
    expect(levelLabel(-0.0001)).toBe('±0.000');
  });

  it('rejects non-finite numbers and used ids', () => {
    const doc = mk();
    expect(code(() => doc.execute(addLevelMark({ x: NaN, y: 0 })))).toBe('annotation-invalid');
    expect(code(() => doc.execute(addLevelMark({ x: 0, y: 0, value: Infinity })))).toBe(
      'annotation-invalid',
    );
    expect(code(() => doc.execute(addLevelMark({ x: 0, y: 0 }, 'n1')))).toBe('duplicate-id');
  });
});

describe('text notes', () => {
  it('adds with defaults, updates and removes', () => {
    const doc = mk();
    const cmd = addText({ x: 1, y: 1, text: 'Sân trước' });
    doc.execute(cmd);
    const id = cmd.createdId;
    expect(doc.floor.texts[id]).toEqual({
      id,
      x: 1,
      y: 1,
      text: 'Sân trước',
      size: 0.25,
      rotation: 0,
    });
    doc.execute(updateText(id, { text: 'Sân', size: 0.4, rotation: 90 }));
    expect(doc.floor.texts[id]).toMatchObject({ text: 'Sân', size: 0.4, rotation: 90 });
    expect(code(() => doc.execute(updateText(id, { text: '  ' })))).toBe('annotation-invalid');
    expect(code(() => doc.execute(updateText(id, { size: 0 })))).toBe('annotation-invalid');
    doc.execute(removeText(id));
    expect(doc.floor.texts[id]).toBeUndefined();
    expect(code(() => doc.execute(removeText(id)))).toBe('not-found');
  });

  it('floor removal undo keeps level marks and texts; ids are checked against them', () => {
    const doc = mk();
    const f2 = addFloor({ position: 'above' });
    doc.execute(f2);
    doc.setActiveFloor(f2.createdId);
    doc.execute(addText({ x: 1, y: 1, text: 'a' }, 't1'));
    doc.execute(addLevelMark({ x: 1, y: 1 }, 'l1'));
    expect(code(() => doc.execute(addLevelMark({ x: 0, y: 0 }, 't1')))).toBe('duplicate-id');
    doc.setActiveFloor('f1');
    doc.execute(removeFloor(f2.createdId));
    doc.undo();
    const f = doc.project.floors.find((x) => x.id === f2.createdId)!;
    expect(f.texts.t1?.text).toBe('a');
    expect(f.levelMarks.l1).toBeDefined();
  });
});

describe('north', () => {
  it('sets, undoes and normalises the angle', () => {
    const doc = mk();
    doc.execute(setNorth(30));
    expect(doc.project.meta.north).toBe(30);
    doc.execute(setNorth(-90));
    expect(doc.project.meta.north).toBe(270);
    doc.undo();
    expect(doc.project.meta.north).toBe(30);
    expect(code(() => doc.execute(setNorth(NaN)))).toBe('annotation-invalid');
  });
});
