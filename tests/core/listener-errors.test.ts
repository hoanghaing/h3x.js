// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { H3xDocument, addFloor, removeFloor, type Project } from '../../src/core';
import { oneRoomFloor, testPresets } from '../fixtures/floors';

describe('listener errors', () => {
  it("a failing 'activefloor' listener does not hide the 'change' listener's error", () => {
    const doc = H3xDocument.fromProject(
      {
        version: 1,
        unit: 'm',
        meta: { name: 't', created: '' },
        floors: [oneRoomFloor()],
      } as Project,
      { presets: testPresets },
    );
    const f2 = addFloor({ position: 'above' });
    doc.execute(f2);
    doc.setActiveFloor(f2.createdId);
    doc.on('change', () => {
      throw new Error('change listener');
    });
    doc.on('activefloor', () => {
      throw new Error('activefloor listener');
    });
    expect(() => doc.execute(removeFloor(f2.createdId))).toThrow('change listener');
    expect(doc.activeFloorId).toBe('f1');
  });
});
