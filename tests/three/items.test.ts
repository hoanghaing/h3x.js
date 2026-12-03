import { Box3, Vector3, type Mesh, type MeshStandardMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import {
  H3xDocument,
  addItem,
  moveItem,
  removeItem,
  setPreset,
  type Floor,
  type Project,
} from '../../src/core';
import { H3xScene } from '../../src/three';
import { oneRoomFloor } from '../fixtures/floors';

function makeDoc(floor: Floor = oneRoomFloor()): H3xDocument {
  floor.openings = {};
  return H3xDocument.fromProject({ name: 'p', floors: [floor] } as unknown as Project);
}

const itemMeshes = (scene: H3xScene, id: string): Mesh[] => {
  const group = scene.root.getObjectByName('h3x-items')!;
  return group.children.filter((c) => c.userData.h3xId === id) as Mesh[];
};
const bounds = (meshes: Mesh[]): Box3 => {
  const b = new Box3();
  for (const m of meshes) b.expandByObject(m);
  return b;
};

describe('items in 3D', () => {
  it('draws an item with one mesh per material role, true to its size', () => {
    const doc = makeDoc();
    const scene = new H3xScene(doc);
    const cmd = addItem({ mount: 'floor', preset: 'table-dining-01', x: 2, y: 2, rotation: 0 });
    doc.execute(cmd);
    const meshes = itemMeshes(scene, cmd.createdId);
    expect(meshes.map((m) => m.name)).toEqual([`h3x-item-${cmd.createdId}-wood`]);
    expect(scene.getItemMeshes(cmd.createdId)).toEqual(meshes);
    expect(scene.getItemMeshes('nope')).toEqual([]);
    expect(meshes[0]!.userData).toEqual({
      h3xKind: 'item',
      h3xId: cmd.createdId,
      h3xFloorId: 'f1',
    });
    const b = bounds(meshes);
    // 1.6 x 0.9 x 0.75 at (2, 2): world x = plan x, world z = -plan y.
    expect(b.min.x).toBeCloseTo(1.2);
    expect(b.max.x).toBeCloseTo(2.8);
    expect(b.min.z).toBeCloseTo(-2.45);
    expect(b.max.z).toBeCloseTo(-1.55);
    expect(b.min.y).toBeCloseTo(0);
    expect(b.max.y).toBeCloseTo(0.75);
    scene.dispose();
  });

  it('follows moves, leaves other items alone and goes away on remove and undo', () => {
    const doc = makeDoc();
    const scene = new H3xScene(doc);
    const a = addItem({ mount: 'floor', preset: 'sofa-3s-01', x: 2, y: 1, rotation: 0 });
    const b = addItem({ mount: 'floor', preset: 'chair-01', x: 1, y: 3, rotation: 0 });
    doc.execute(a);
    doc.execute(b);
    const chair = itemMeshes(scene, b.createdId);
    doc.execute(moveItem(a.createdId, { x: 2.5 }));
    expect(bounds(itemMeshes(scene, a.createdId)).getCenter(new Vector3()).x).toBeCloseTo(2.5);
    expect(itemMeshes(scene, b.createdId)).toEqual(chair);
    expect(itemMeshes(scene, b.createdId)[0]!.geometry).toBe(chair[0]!.geometry);
    doc.execute(removeItem(a.createdId));
    expect(itemMeshes(scene, a.createdId)).toEqual([]);
    doc.undo();
    expect(itemMeshes(scene, a.createdId).length).toBeGreaterThan(0);
    doc.undo();
    doc.undo();
    expect(itemMeshes(scene, b.createdId)).toEqual([]);
    scene.dispose();
  });

  it('redraws items when their project preset changes', () => {
    const doc = makeDoc();
    const scene = new H3xScene(doc);
    const box = { id: 'crate', mount: 'floor' as const, footprint: { w: 1, d: 1, h: 0.5 } };
    doc.execute(setPreset(box));
    const cmd = addItem({ mount: 'floor', preset: 'crate', x: 2, y: 2, rotation: 0 });
    doc.execute(cmd);
    expect(bounds(itemMeshes(scene, cmd.createdId)).max.y).toBeCloseTo(0.5);
    doc.execute(setPreset({ ...box, footprint: { w: 1, d: 1, h: 0.9 } }));
    expect(bounds(itemMeshes(scene, cmd.createdId)).max.y).toBeCloseTo(0.9);
    scene.dispose();
  });

  it('hangs a ceiling light from the ceiling and adds the floor elevation once', () => {
    const doc = makeDoc({ ...oneRoomFloor(), elevation: 3 });
    const scene = new H3xScene(doc);
    const cmd = addItem({ mount: 'ceiling', preset: 'light-ceiling-01', x: 2, y: 2, rotation: 0 });
    doc.execute(cmd);
    const b = bounds(itemMeshes(scene, cmd.createdId));
    expect(b.max.y).toBeCloseTo(3 + doc.floor.wallHeight);
    const light = itemMeshes(scene, cmd.createdId).find((m) => m.name.endsWith('-light'))!;
    expect((light.material as MeshStandardMaterial).emissiveIntensity).toBeGreaterThan(0);
    expect(light.castShadow).toBe(false);
    scene.dispose();
  });

  it('puts a wall item against the face on its side, at its elevation', () => {
    const doc = makeDoc();
    const scene = new H3xScene(doc);
    const cmd = addItem({
      mount: 'wall',
      preset: 'switch-01',
      wall: 'w1',
      side: 'right',
      offset: 2,
      elevation: 1.2,
    });
    doc.execute(cmd);
    const b = bounds(itemMeshes(scene, cmd.createdId));
    expect(b.min.y).toBeCloseTo(1.2);
    // w1 runs along plan y = 0, 0.2 thick; the right side is plan y < -0.1, world z > 0.1.
    expect(b.min.z).toBeCloseTo(0.1);
    expect(b.max.z).toBeCloseTo(0.12);
    scene.dispose();
  });
});
