import { Box3, BoxGeometry, Group, Mesh, MeshBasicMaterial, Vector3, type Object3D } from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  H3xDocument,
  addItem,
  removeItem,
  setPreset,
  type Floor,
  type PresetAssets,
  type Project,
} from '../../src/core';
import { H3xScene, type ModelLoader } from '../../src/three';
import { oneRoomFloor } from '../fixtures/floors';

const URL1 = 'https://cdn.example/sofa.glb';

/** A 1 × 1 × 1 body with a small marker sticking out of its front (+Z). */
function model(): Object3D {
  const g = new Group();
  g.add(new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial()));
  const marker = new Mesh(new BoxGeometry(0.1, 0.1, 0.1), new MeshBasicMaterial());
  marker.name = 'marker';
  marker.position.set(0, 0.5, 0.55);
  g.add(marker);
  return g;
}

function setup(assets: PresetAssets, loader = vi.fn<ModelLoader>(async () => model())) {
  const floor: Floor = oneRoomFloor();
  floor.openings = {};
  const doc = H3xDocument.fromProject({
    version: 1,
    unit: 'm',
    meta: { name: 't', created: '' },
    floors: [floor],
  } as Project);
  doc.execute(setPreset({ id: 'p', mount: 'floor', footprint: { w: 2, d: 1, h: 0.8 }, assets }));
  doc.execute(
    setPreset({
      id: 'pw',
      mount: 'wall',
      footprint: { w: 0.6, d: 0.3, h: 0.4 },
      elevation: 1,
      assets,
    }),
  );
  const scene = new H3xScene(doc, { loadModel: loader });
  return { doc, scene, loader };
}
const settle = () => new Promise((r) => setTimeout(r, 0));
const boundsOf = (meshes: Object3D[]): Box3 => {
  const b = new Box3();
  for (const m of meshes) {
    m.updateWorldMatrix(true, false);
    b.expandByObject(m);
  }
  return b;
};
const markerOf = (meshes: Mesh[]): Vector3 => {
  const m = meshes.find((x) => x.name === 'marker')!;
  m.updateWorldMatrix(true, false);
  return new Vector3().setFromMatrixPosition(m.matrixWorld);
};

describe('GLB item models in 3D', () => {
  it('draws the procedural item until the model loads, then the fitted model', async () => {
    const { doc, scene, loader } = setup({ model: URL1 });
    const changed = vi.fn();
    scene.onInvalidate(changed);
    const cmd = addItem({ mount: 'floor', preset: 'p', x: 2, y: 2, rotation: 0 });
    doc.execute(cmd);
    expect(scene.getItemMeshes(cmd.createdId)[0]!.name).toMatch(
      /^h3x-item-.*-(wood|fabric|plastic)$/,
    );
    await settle();
    expect(loader).toHaveBeenCalledWith(URL1);
    expect(changed).toHaveBeenCalled();
    const meshes = scene.getItemMeshes(cmd.createdId);
    expect(meshes).toHaveLength(2);
    for (const m of meshes) {
      expect(m.userData).toEqual({ h3xKind: 'item', h3xId: cmd.createdId, h3xFloorId: 'f1' });
    }
    const b = boundsOf(meshes);
    expect(b.min.y).toBeCloseTo(0);
    expect(b.max.y).toBeCloseTo(0.8);
    expect(b.max.x - b.min.x).toBeCloseTo(2);
    expect((b.min.z + b.max.z) / 2).toBeCloseTo(-2, 1);
    // Front faces plan +y (world -z) at rotation 0.
    expect(markerOf(meshes).z).toBeLessThan(-2);
    expect(scene.root.getObjectByName(`h3x-item-${cmd.createdId}-model`)).toBeDefined();
  });

  it('faces a wall item away from its wall on either side, at its elevation', async () => {
    const { doc, scene } = setup({ model: URL1 });
    const left = addItem({
      mount: 'wall',
      preset: 'pw',
      wall: 'w1',
      side: 'left',
      offset: 2,
      elevation: 1,
    });
    const right = addItem({
      mount: 'wall',
      preset: 'pw',
      wall: 'w1',
      side: 'right',
      offset: 2,
      elevation: 1,
    });
    doc.execute(left);
    doc.execute(right);
    await settle();
    // w1 runs along plan y = 0; its left side is plan +y (world -z).
    const l = scene.getItemMeshes(left.createdId);
    const r = scene.getItemMeshes(right.createdId);
    expect(markerOf(l).z).toBeLessThan(boundsOf(l).getCenter(new Vector3()).z);
    expect(markerOf(r).z).toBeGreaterThan(boundsOf(r).getCenter(new Vector3()).z);
    expect(boundsOf(l).min.y).toBeCloseTo(1);
  });

  it('loads a URL once and gives each item its own copy', async () => {
    const { doc, scene, loader } = setup({ model: URL1 });
    const a = addItem({ mount: 'floor', preset: 'p', x: 1.2, y: 1, rotation: 0 });
    const b = addItem({ mount: 'floor', preset: 'p', x: 2.8, y: 3, rotation: 0 });
    doc.execute(a);
    doc.execute(b);
    await settle();
    expect(loader).toHaveBeenCalledTimes(1);
    expect(scene.getItemMeshes(a.createdId)[0]).not.toBe(scene.getItemMeshes(b.createdId)[0]);
    doc.execute(removeItem(a.createdId));
    expect(scene.getItemMeshes(a.createdId)).toEqual([]);
    expect(scene.getItemMeshes(b.createdId)).toHaveLength(2);
  });

  it('keeps the procedural item and reports a failed model once', async () => {
    const loader = vi.fn(async () => {
      throw new Error('404');
    });
    const { doc, scene } = setup({ model: URL1 }, loader);
    const errors = vi.fn();
    scene.onAssetError(errors);
    doc.execute(addItem({ mount: 'floor', preset: 'p', x: 1.2, y: 1, rotation: 0 }));
    const cmd = addItem({ mount: 'floor', preset: 'p', x: 2.8, y: 3, rotation: 0 });
    doc.execute(cmd);
    await settle();
    expect(errors).toHaveBeenCalledTimes(1);
    expect(errors.mock.calls[0]![0]).toMatchObject({ preset: 'p', ref: URL1 });
    expect(errors.mock.calls[0]![0].error).toBeInstanceOf(Error);
    expect(scene.getItemMeshes(cmd.createdId)[0]!.name).not.toMatch(/model/);
  });

  it('follows preset changes back to the procedural item', async () => {
    const { doc, scene } = setup({ model: URL1 });
    const cmd = addItem({ mount: 'floor', preset: 'p', x: 2, y: 2, rotation: 0 });
    doc.execute(cmd);
    await settle();
    expect(scene.getItemMeshes(cmd.createdId)).toHaveLength(2);
    doc.execute(setPreset({ id: 'p', mount: 'floor', footprint: { w: 2, d: 1, h: 0.8 } }));
    expect(scene.root.getObjectByName(`h3x-item-${cmd.createdId}-model`)).toBeUndefined();
    expect(scene.getItemMeshes(cmd.createdId)[0]!.name).not.toMatch(/model/);
  });

  it('ignores a load that ends after dispose', async () => {
    let finish!: (o: Object3D) => void;
    const loader = vi.fn(() => new Promise<Object3D>((r) => (finish = r)));
    const { doc, scene } = setup({ model: URL1 }, loader);
    doc.execute(addItem({ mount: 'floor', preset: 'p', x: 2, y: 2, rotation: 0 }));
    scene.dispose();
    finish(model());
    await settle();
    expect(scene.root.getObjectByName('h3x-items')).toBeUndefined();
  });
});
