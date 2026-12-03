// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { H3xDocument, addRoof, removeWall, type Project } from '../../src/core';
import { H3xPlan, type RoofDetached } from '../../src/plan/H3xPlan';
import { testPresets, twoRoomFloor } from '../fixtures/floors';

let plans: H3xPlan[] = [];
afterEach(() => {
  for (const p of plans) p.dispose();
  plans = [];
});

describe('roofdetached', () => {
  it('fires when an edit detaches a follow roof automatically', () => {
    const el = document.createElement('div');
    Object.defineProperty(el, 'clientWidth', { configurable: true, value: 800 });
    Object.defineProperty(el, 'clientHeight', { configurable: true, value: 600 });
    document.body.appendChild(el);
    const doc = H3xDocument.fromProject(
      {
        version: 1,
        unit: 'm',
        meta: { name: 't', created: '' },
        floors: [twoRoomFloor()],
      } as Project,
      { presets: testPresets },
    );
    const roomId = Object.keys(doc.floor.rooms).sort()[0]!;
    const cmd = addRoof({ rooms: [roomId], preset: 'hip' });
    doc.execute(cmd);
    const plan = new H3xPlan(el, doc);
    plans.push(plan);
    const seen: RoofDetached[] = [];
    plan.on('roofdetached', (e) => seen.push(e));
    doc.execute(removeWall('w7'));
    expect(doc.floor.roofs[cmd.createdId]!.follow).toBe(false);
    expect(seen).toHaveLength(1);
    expect(seen[0]!.roofId).toBe(cmd.createdId);
    doc.undo(); // an undo re-attaching it is not a detach
    expect(seen).toHaveLength(1);
  });
});
