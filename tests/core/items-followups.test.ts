// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { H3xDocument } from '../../src/core/document/H3xDocument';
import { addItem } from '../../src/core/commands/objects';
import { addColumn } from '../../src/core/commands/columns';
import { addStair } from '../../src/core/commands/stairs';
import { addFloor } from '../../src/core/commands/floors';
import { layoutStair } from '../../src/core/stairs/layout';
import { stairRise } from '../../src/core/validate/stairs';
import { splitWall } from '../../src/core/commands/structure';
import { itemFootprint } from '../../src/core/shapes';
import type { PresetInfo, PresetResolver, Project } from '../../src/core/types';
import { oneRoomFloor, testPresets } from '../fixtures/floors';

const extra: Record<string, PresetInfo> = {
  'cabinet-wall-01': { mount: 'wall', footprint: { w: 0.6, d: 0.35, h: 0.7 } },
  'cabinet-01': { mount: 'floor', footprint: { w: 0.5, d: 0.4, h: 0.9 } },
};
const presets: PresetResolver = (id) => extra[id] ?? testPresets(id);
const mk = (f = oneRoomFloor()) =>
  H3xDocument.fromProject(
    { version: 1, unit: 'm', meta: { name: 't', created: '' }, floors: [f] } as Project,
    { presets },
  );
const codes = (r: ReturnType<H3xDocument['tryExecute']>): string[] =>
  r.ok ? [] : r.issues.map((i) => i.code);
const wallItem = (preset: string, offset: number, elevation = 1.2, wall = 'w2') =>
  addItem({ mount: 'wall', preset, wall, side: 'left', offset, elevation });

describe('item follow-ups', () => {
  it('a wall item is as deep as its footprint', () => {
    const doc = mk();
    const cmd = wallItem('cabinet-wall-01', 2);
    doc.execute(cmd);
    const fp = itemFootprint(doc.floor.items[cmd.createdId]!, doc.floor, presets)!;
    const xs = fp.map((p) => p.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(0.35); // w2 runs along y at x = 4
  });

  it('wall items on the same face cannot overlap', () => {
    const doc = mk();
    doc.execute(wallItem('cabinet-wall-01', 2));
    expect(codes(doc.tryExecute(wallItem('cabinet-wall-01', 2.3)))).toContain('hits-item');
    expect(doc.tryExecute(wallItem('cabinet-wall-01', 2.3, 0.2)).ok).toBe(true); // below it
  });

  it('a deep wall item cannot run into the next wall at a corner', () => {
    const doc = mk();
    expect(codes(doc.tryExecute(wallItem('cabinet-wall-01', 0.32)))).toContain('hits-wall');
  });

  it('floor items cannot overlap columns or stairs', () => {
    const doc = mk();
    doc.execute(addColumn({ x: 2, y: 2, shape: 'square', width: 0.3 }));
    expect(
      codes(doc.tryExecute(addItem({ mount: 'floor', preset: 'bed-01', x: 2, y: 2, rotation: 0 }))),
    ).toContain('hits-column');
    const d2 = mk();
    d2.execute(addStair({ x: 1, y: 1, width: 2, depth: 4 }));
    expect(
      codes(
        d2.tryExecute(addItem({ mount: 'floor', preset: 'sofa-3s-01', x: 1.5, y: 2, rotation: 0 })),
      ),
    ).toContain('hits-stair');
  });

  it('a split through a wall item is refused, like one through an opening', () => {
    const doc = mk();
    doc.execute(wallItem('cabinet-wall-01', 2));
    expect(codes(doc.tryExecute(splitWall('w2', { x: 4, y: 2 })))).toContain('split-cuts-item');
  });

  it('items with an unknown preset still have a footprint', () => {
    const f = oneRoomFloor();
    f.items.x = { id: 'x', preset: 'nope', mount: 'floor', x: 2, y: 2, rotation: 0 };
    expect(itemFootprint(f.items.x, f, presets)).toHaveLength(4);
  });

  it('furniture fits under the high part of a stair, not under its low steps', () => {
    const d = mk();
    d.execute(addFloor({ position: 'above' }));
    d.execute(addStair({ x: 1, y: 2, width: 1, depth: 5.2, type: 'straight', rotation: 0 }));
    const stair = Object.values(d.floor.stairs)[0]!;
    const lay = layoutStair(stair, stairRise(d.floor as never, d.floorAbove(d.floor.id) as never));
    if (!lay.ok) throw new Error('stair does not lay out');
    const centre = (pts: { x: number; y: number }[]) => ({
      x: pts.reduce((t, p) => t + p.x, 0) / pts.length,
      y: pts.reduce((t, p) => t + p.y, 0) / pts.length,
    });
    const low = centre(lay.steps[0]!.outline);
    const highStep = lay.steps.find((st) => st.top > 1.6)!; // well above the 0.9 m cabinet
    const high = centre(highStep.outline);
    const cabinet = (p: { x: number; y: number }) =>
      addItem({ mount: 'floor', preset: 'cabinet-01', x: p.x, y: p.y, rotation: 0 });
    expect(codes(d.tryExecute(cabinet(low)))).toContain('hits-stair');
    expect(codes(d.tryExecute(cabinet(high)))).not.toContain('hits-stair');
  });
});
