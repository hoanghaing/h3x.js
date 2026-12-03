// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  H3xDocument,
  addAxis,
  addDimension,
  addImage,
  addLevelMark,
  addText,
  removeObjects,
  setLocked,
  transformObjects,
  type Project,
} from '../../src/core';
import { oneRoomFloor, testPresets } from '../fixtures/floors';

const mk = () => {
  const doc = H3xDocument.fromProject(
    {
      version: 1,
      unit: 'm',
      meta: { name: 't', created: '' },
      floors: [oneRoomFloor()],
    } as Project,
    { presets: testPresets },
  );
  doc.execute(addAxis('1', { x: 6, y: -1 }, { x: 6, y: 5 }, 'ax'));
  doc.execute(addDimension({ x: 0, y: -1 }, { x: 4, y: -1 }, -1, 'dm'));
  doc.execute(addLevelMark({ x: 1, y: 1 }, 'lm'));
  doc.execute(addText({ x: 2, y: 2, text: 'a', rotation: 10 }, 'tx'));
  doc.execute(addImage({ href: 'a.png', x: 2, y: 2, width: 4, height: 3 }, 'im'));
  return doc;
};
const all = { axes: ['ax'], dimensions: ['dm'], levelMarks: ['lm'], texts: ['tx'], images: ['im'] };

describe('object sets with annotations', () => {
  it('removeObjects removes them in one undo step', () => {
    const doc = mk();
    doc.execute(removeObjects(all));
    expect(doc.project.axes).toBeUndefined();
    expect(doc.floor.dimensions).toEqual({});
    expect(doc.floor.levelMarks).toEqual({});
    expect(doc.floor.texts).toEqual({});
    expect(doc.floor.images).toEqual({});
    doc.undo();
    expect(doc.project.axes?.ax).toBeDefined();
    expect(doc.floor.images.im).toBeDefined();
  });

  it('transformObjects moves and turns them', () => {
    const doc = mk();
    doc.execute(transformObjects(all, { kind: 'translate', delta: { x: 1, y: 2 } }));
    expect(doc.project.axes!.ax).toMatchObject({ a: { x: 7, y: 1 }, b: { x: 7, y: 7 } });
    expect(doc.floor.dimensions.dm).toMatchObject({ a: { x: 1, y: 1 }, b: { x: 5, y: 1 } });
    expect(doc.floor.levelMarks.lm).toMatchObject({ x: 2, y: 3 });
    expect(doc.floor.texts.tx).toMatchObject({ x: 3, y: 4 });
    expect(doc.floor.images.im).toMatchObject({ x: 3, y: 4 });
    doc.execute(
      transformObjects(
        { texts: ['tx'], images: ['im'] },
        { kind: 'rotate', center: { x: 3, y: 4 }, angle: Math.PI / 2 },
      ),
    );
    expect(doc.floor.texts.tx!.rotation).toBeCloseTo(100);
    expect(doc.floor.images.im!.rotation).toBeCloseTo(90);
  });

  it('drops dimension anchors that do not move with the set', () => {
    const doc = mk();
    doc.execute(addDimension({ x: 0, y: 0, node: 'n1' }, { x: 9, y: 0 }, 1, 'd2'));
    doc.execute(
      transformObjects({ dimensions: ['d2'] }, { kind: 'translate', delta: { x: 0, y: -3 } }),
    );
    expect(doc.floor.dimensions.d2!.a).toEqual({ x: 0, y: -3 });
    doc.execute(addDimension({ x: 0, y: 0, node: 'n1' }, { x: 4, y: 0, node: 'n2' }, 1, 'd3'));
    doc.execute(
      transformObjects(
        { walls: ['w1'], dimensions: ['d3'] },
        { kind: 'translate', delta: { x: 0, y: 0.5 } },
      ),
    );
    expect(doc.floor.dimensions.d3!.a).toEqual({ x: 0, y: 0.5, node: 'n1' });
  });

  it('setLocked locks images', () => {
    const doc = mk();
    doc.execute(setLocked({ images: ['im'] }, true));
    expect(doc.floor.images.im!.locked).toBe(true);
  });

  it('a mirror keeps the dimension line on the same side of what it measures', () => {
    const doc = mk();
    doc.execute(
      transformObjects(
        { dimensions: ['dm'] },
        { kind: 'mirror', a: { x: 10, y: -5 }, b: { x: 10, y: 5 } },
      ),
    );
    const d = doc.floor.dimensions.dm!;
    // measured y = -1, line was at y = -2 (below); after mirroring across x = 10 it is still below
    const n = { x: -(d.b.y - d.a.y), y: d.b.x - d.a.x };
    const len = Math.hypot(n.x, n.y);
    expect(d.a.y + (n.y / len) * d.offset).toBeCloseTo(-2);
  });
});
