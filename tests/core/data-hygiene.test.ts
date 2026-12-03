// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  H3xDocument,
  addAxis,
  addDimension,
  moveAxis,
  renameAxis,
  type H3xValidationError,
  type Project,
} from '../../src/core';
import { oneRoomFloor, testPresets } from '../fixtures/floors';

const mk = (f = oneRoomFloor()) =>
  H3xDocument.fromProject(
    { version: 1, unit: 'm', meta: { name: 't', created: '' }, floors: [f] } as Project,
    { presets: testPresets },
  );

describe('data hygiene', () => {
  it('axis labels are stored trimmed', () => {
    const doc = mk();
    doc.execute(addAxis(' A ', { x: 0, y: 0 }, { x: 5, y: 0 }, 'ax'));
    expect(doc.project.axes!.ax!.label).toBe('A');
    doc.execute(renameAxis('ax', '  B'));
    expect(doc.project.axes!.ax!.label).toBe('B');
  });

  it('a dimension whose anchored ends meet is kept (and shows again when they part)', () => {
    const doc = mk();
    doc.execute(addAxis('1', { x: 2, y: -1 }, { x: 2, y: 5 }, 'v'));
    doc.execute(addAxis('A', { x: -1, y: 0 }, { x: 5, y: 0 }, 'h'));
    doc.execute(addDimension({ x: 0, y: 0, node: 'n1' }, { x: 0, y: 0, axes: ['v', 'h'] }, 1, 'd'));
    doc.execute(moveAxis('v', { x: 0, y: -1 }, { x: 0, y: 5 })); // the crossing is now on n1
    expect(doc.floor.dimensions.d!.b).toEqual({ x: 0, y: 0, axes: ['v', 'h'] });
    doc.execute(moveAxis('v', { x: 3, y: -1 }, { x: 3, y: 5 }));
    expect(doc.floor.dimensions.d!.b.x).toBe(3);
  });

  it('fromProject checks dimensions and drops lost anchors', () => {
    const f = oneRoomFloor();
    f.dimensions.d = { id: 'd', a: { x: 0, y: 0, node: 'ghost' }, b: { x: 3, y: 0 }, offset: 1 };
    expect(mk(f).floor.dimensions.d!.a).toEqual({ x: 0, y: 0 });
    const g = oneRoomFloor();
    g.dimensions.d = { id: 'd', a: { x: 0, y: 0 }, b: { x: 3, y: 0 }, offset: NaN };
    let code: string | undefined;
    try {
      mk(g);
    } catch (e) {
      code = (e as H3xValidationError).issues?.[0]?.code;
    }
    expect(code).toBe('dimension-invalid');
  });
});
