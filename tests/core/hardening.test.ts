// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { H3xDocument, addFloor, moveNode, removeFloor, type Project } from '../../src/core';
import { oneRoomFloor, testPresets } from '../fixtures/floors';

const mk = () =>
  H3xDocument.fromProject(
    {
      version: 1,
      unit: 'm',
      meta: { name: 't', created: '' },
      floors: [oneRoomFloor()],
    } as Project,
    { presets: testPresets },
  );

describe('document hardening', () => {
  it('preview reports issues and leaves the document as it was', () => {
    const doc = mk();
    const before = JSON.stringify(doc.project);
    const ok = doc.preview(moveNode('n2', { x: 5, y: 0 }));
    expect(ok).toEqual([]);
    const bad = doc.preview(moveNode('n2', { x: 0, y: 0 })); // onto n1
    expect(bad.length).toBeGreaterThan(0);
    expect(JSON.stringify(doc.project)).toBe(before);
    expect(doc.canUndo).toBe(false);
  });

  it('switching floors ends an open drag: it stays as one undo step and cannot be cancelled', () => {
    const doc = mk();
    const f2 = addFloor({ position: 'above' });
    doc.execute(f2);
    doc.execute(moveNode('n2', { x: 5, y: 0 }), { coalesceKey: 'drag' });
    doc.execute(moveNode('n2', { x: 5.5, y: 0 }), { coalesceKey: 'drag' });
    doc.setActiveFloor(f2.createdId);
    expect(doc.cancelCoalesce('drag')).toBe(false);
    const n2 = () => doc.project.floors.find((f) => f.id === 'f1')!.nodes.n2!;
    expect(n2().x).toBe(5.5);
    doc.undo();
    expect(n2().x).toBe(4);
  });

  it('redo of a floor removal removes it again and keeps a valid active floor', () => {
    const doc = mk();
    const f2 = addFloor({ position: 'above' });
    doc.execute(f2);
    doc.setActiveFloor(f2.createdId);
    doc.execute(removeFloor(f2.createdId));
    doc.undo();
    expect(doc.floorById(f2.createdId)).toBeDefined();
    doc.setActiveFloor(f2.createdId);
    doc.redo();
    expect(doc.floorById(f2.createdId)).toBeUndefined();
    expect(doc.floorById(doc.activeFloorId)).toBeDefined();
  });
});
