// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  H3xDocument,
  ITEM_PRESETS,
  ITEM_SYMBOLS,
  addItem,
  itemBox,
  itemSolids,
  projectFromXML,
  projectToXML,
  resizeItem,
  setPreset,
  type Project,
} from '../../src/core';
import { itemSymbolPaths } from '../../src/plan/items';
import { oneRoomFloor } from '../fixtures/floors';

function docOf(size = 6): H3xDocument {
  const floor = oneRoomFloor();
  floor.openings = {};
  for (const [id, x, y] of [
    ['n2', size, 0],
    ['n3', size, size],
    ['n4', 0, size],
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
const box = (doc: H3xDocument, id: string) =>
  itemBox(doc.floor.items[id]!, doc.floor, doc.presets)!;

describe('resizable items', () => {
  it('ships resizable counters, wall cabinets and wardrobes', () => {
    expect(ITEM_PRESETS['kitchen-counter-01']!.resize).toEqual({ min: 0.6, max: 6 });
    expect(ITEM_PRESETS['wardrobe-01']!.resize).toEqual({ min: 0.6, max: 4 });
    const wc = ITEM_PRESETS['kitchen-wall-cabinet-01']!;
    expect(wc).toMatchObject({
      mount: 'wall',
      symbol: 'wall-cabinet',
      elevation: 1.5,
      footprint: { w: 2.4, d: 0.35, h: 0.7 },
      resize: { min: 0.3, max: 6 },
    });
    expect(ITEM_SYMBOLS).toContain('wall-cabinet');
    expect(itemSymbolPaths('wall-cabinet', 2, 0.35)).not.toBe('');
  });

  it('places an item at its own width and resizes it about the centre or an end', () => {
    const doc = docOf();
    const cmd = addItem({
      mount: 'floor',
      preset: 'kitchen-counter-01',
      x: 3,
      y: 1,
      rotation: 0,
      width: 3,
    });
    doc.execute(cmd);
    const id = cmd.createdId;
    expect(box(doc, id).w).toBeCloseTo(3);
    doc.execute(resizeItem(id, { width: 4 }));
    expect(box(doc, id).centre.x).toBeCloseTo(3);
    expect(box(doc, id).w).toBeCloseTo(4);
    // Keep the start (left, -x at rotation 0) end: the centre moves to +x.
    doc.execute(resizeItem(id, { width: 3, anchor: 'start' }));
    expect(box(doc, id).centre.x).toBeCloseTo(1 + 1.5);
    doc.execute(resizeItem(id, { width: 2, anchor: 'end' }));
    expect(box(doc, id).centre.x).toBeCloseTo(4 - 1);
    expect(doc.floor.items[id]!.width).toBe(2);
    doc.undo();
    expect(doc.floor.items[id]!.width).toBe(3);
  });

  it('slides a wall item along its wall when an end is kept', () => {
    const doc = docOf();
    const cmd = addItem({
      mount: 'wall',
      preset: 'kitchen-wall-cabinet-01',
      wall: 'w1',
      side: 'left',
      offset: 3,
      elevation: 1.5,
    });
    doc.execute(cmd);
    doc.execute(resizeItem(cmd.createdId, { width: 1.4, anchor: 'start' }));
    const it = doc.floor.items[cmd.createdId]!;
    expect(it.mount === 'wall' && it.offset).toBeCloseTo(3 - 1.2 + 0.7);
  });

  it('rejects widths a preset does not allow', () => {
    const doc = docOf();
    const sofa = addItem({ mount: 'floor', preset: 'sofa-3s-01', x: 3, y: 3, rotation: 0 });
    doc.execute(sofa);
    const counter = addItem({
      mount: 'floor',
      preset: 'kitchen-counter-01',
      x: 3,
      y: 1,
      rotation: 0,
    });
    doc.execute(counter);
    for (const cmd of [
      resizeItem(sofa.createdId, { width: 2.5 }),
      resizeItem(counter.createdId, { width: 0.5 }),
      resizeItem(counter.createdId, { width: 6.5 }),
      resizeItem(counter.createdId, { width: NaN }),
      addItem({ mount: 'floor', preset: 'sofa-3s-01', x: 1, y: 4, rotation: 0, width: 2 }),
    ]) {
      const r = doc.tryExecute(cmd);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.issues[0]!.code).toBe('invalid-item-width');
    }
  });

  it('builds counter fronts per module and wall cabinets inside their box', () => {
    const doc = docOf();
    const run = (w: number, y: number) => {
      const cmd = addItem({
        mount: 'floor',
        preset: 'kitchen-counter-01',
        x: 3,
        y,
        rotation: 0,
        width: w,
      });
      doc.execute(cmd);
      return itemSolids(doc.floor.items[cmd.createdId]!, doc.floor, doc.presets);
    };
    const fronts = (w: number, y: number) => run(w, y).filter((s) => s.role === 'wood').length;
    expect(fronts(3.6, 1)).toBeGreaterThan(fronts(1.2, 2.5));
    const cab = addItem({
      mount: 'wall',
      preset: 'kitchen-wall-cabinet-01',
      wall: 'w3',
      side: 'right',
      offset: 3,
      elevation: 1.5,
      width: 1.8,
    });
    doc.execute(cab);
    const solids = itemSolids(doc.floor.items[cab.createdId]!, doc.floor, doc.presets);
    expect(solids.length).toBeGreaterThan(1);
    for (const s of solids) {
      expect(s.z0).toBeGreaterThanOrEqual(1.5 - 1e-9);
      expect(s.z1).toBeLessThanOrEqual(2.2 + 1e-9);
    }
  });

  it('saves item widths and preset resize ranges in XML', () => {
    const doc = docOf();
    doc.execute(
      setPreset({
        id: 'my-run',
        mount: 'floor',
        footprint: { w: 1, d: 0.6, h: 0.9 },
        symbol: 'counter',
        resize: { min: 0.5, max: 3 },
      }),
    );
    doc.execute(
      addItem({ mount: 'floor', preset: 'my-run', x: 3, y: 1, rotation: 0, width: 2.25 }),
    );
    const back = projectFromXML(projectToXML(doc.project));
    expect(back).toEqual(doc.project);
    const xml = projectToXML(doc.project);
    expect(() => projectFromXML(xml.replace('resize-min="0.5"', 'resize-min="4"'))).toThrow();
    expect(() => projectFromXML(xml.replace('width="2.25"', 'width="-1"'))).toThrow();
  });
});
