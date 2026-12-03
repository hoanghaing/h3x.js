import { describe, expect, it } from 'vitest';
import {
  H3xDocument,
  addItem,
  floorQuantities,
  projectQuantities,
  setPreset,
  type Project,
} from '../../src/core';
import { oneRoomFloor } from '../fixtures/floors';

function docOf(): H3xDocument {
  const floor = oneRoomFloor();
  floor.openings = {};
  for (const [id, x, y] of [
    ['n2', 6, 0],
    ['n3', 6, 6],
    ['n4', 0, 6],
  ] as const) {
    floor.nodes[id] = { id, x, y };
  }
  return H3xDocument.fromProject({
    version: 1,
    unit: 'm',
    meta: { name: 't', created: '' },
    floors: [floor],
  } as Project);
}

describe('item quantities', () => {
  it('counts items per preset with their running length', () => {
    const doc = docOf();
    doc.execute(addItem({ mount: 'floor', preset: 'kitchen-counter-01', x: 2, y: 0.5, rotation: 0, width: 3 }));
    doc.execute(addItem({ mount: 'floor', preset: 'kitchen-counter-01', x: 5.5, y: 2, rotation: Math.PI / 2 }));
    doc.execute(addItem({ mount: 'wall', preset: 'kitchen-wall-cabinet-01', wall: 'w1', side: 'left', offset: 2, elevation: 1.5, width: 1.8 }));
    doc.execute(addItem({ mount: 'floor', preset: 'chair-01', x: 3, y: 4, rotation: 0 }));
    doc.execute(addItem({ mount: 'floor', preset: 'chair-01', x: 4, y: 4, rotation: 0 }));
    const q = floorQuantities(doc.floor, undefined, doc.presets);
    expect(q.items).toEqual([
      { preset: 'chair-01', count: 2, length: 0.9 },
      { preset: 'kitchen-counter-01', count: 2, length: 5.4 },
      { preset: 'kitchen-wall-cabinet-01', count: 1, length: 1.8 },
    ]);
    expect(q.totals.itemCount).toBe(5);
  });

  it('adds item rows up over floors and uses project presets by default', () => {
    const doc = docOf();
    doc.execute(setPreset({ id: 'run', mount: 'floor', footprint: { w: 1, d: 0.6, h: 0.9 }, resize: { min: 0.5, max: 4 } }));
    doc.execute(addItem({ mount: 'floor', preset: 'run', x: 2, y: 0.5, rotation: 0, width: 2.5 }));
    doc.execute(addItem({ mount: 'floor', preset: 'run', x: 2, y: 3, rotation: 0 }));
    const p = projectQuantities(doc.project);
    expect(p.items).toEqual([{ preset: 'run', count: 2, length: 3.5 }]);
    expect(p.totals.itemCount).toBe(2);
  });
});
