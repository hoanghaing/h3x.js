import { describe, expect, it, vi } from 'vitest';
import { Box3, BoxGeometry, Group, Mesh, MeshBasicMaterial, Object3D, Vector3 } from 'three';
import { ModelCache, fitModel, measureModel, type ModelLoader } from '../../src/three/models';

/** A model 2 wide (x), 1 tall (y), 0.5 deep (z), its origin off at a corner. */
function model(): Object3D {
  const g = new Group();
  const m = new Mesh(new BoxGeometry(2, 1, 0.5), new MeshBasicMaterial());
  m.position.set(5, 0.5, -3);
  g.add(m);
  return g;
}
const sizeOf = (o: Object3D) => {
  o.updateMatrixWorld(true);
  const b = new Box3().setFromObject(o);
  return { size: b.getSize(new Vector3()), min: b.min, max: b.max };
};

describe('fitModel', () => {
  it('stretches the model into the box, centred on the base', () => {
    const fitted = fitModel(model(), { w: 1, d: 1, h: 2 });
    const { size, min, max } = sizeOf(fitted);
    expect(size.x).toBeCloseTo(1);
    expect(size.y).toBeCloseTo(2);
    expect(size.z).toBeCloseTo(1);
    expect(min.y).toBeCloseTo(0);
    expect((min.x + max.x) / 2).toBeCloseTo(0);
    expect((min.z + max.z) / 2).toBeCloseTo(0);
  });

  it('keeps proportions with uniform fit and shares the template buffers', () => {
    const template = model();
    const fitted = fitModel(template, { w: 1, d: 1, h: 2 }, 'uniform');
    const { size, min } = sizeOf(fitted);
    expect(size.x).toBeCloseTo(1);
    expect(size.y).toBeCloseTo(0.5);
    expect(size.z).toBeCloseTo(0.25);
    expect(min.y).toBeCloseTo(0);
    const meshes: Mesh[] = [];
    fitted.traverse((o) => o instanceof Mesh && meshes.push(o));
    expect(meshes[0]!.geometry).toBe((template.children[0] as Mesh).geometry);
    expect(template.parent).toBeNull();
  });

  it('refuses a model with nothing in it', () => {
    expect(() => fitModel(new Group(), { w: 1, d: 1, h: 1 })).toThrow();
  });
});

describe('measureModel', () => {
  it('gives width (x), depth (z) and height (y)', async () => {
    const loader: ModelLoader = vi.fn(async () => model());
    const s = await measureModel('https://cdn.example/m.glb', { loader });
    expect(s.w).toBeCloseTo(2);
    expect(s.d).toBeCloseTo(0.5);
    expect(s.h).toBeCloseTo(1);
    expect(loader).toHaveBeenCalledWith('https://cdn.example/m.glb');
  });
});

describe('ModelCache', () => {
  it('loads each URL once and reports when it settles', async () => {
    const loader = vi.fn(async (src: string | ArrayBuffer) => {
      if (String(src).includes('bad')) throw new Error('404');
      return model();
    });
    const settled: string[] = [];
    const cache = new ModelCache(loader, (url) => settled.push(url));
    expect(cache.get('a.glb')).toBeUndefined();
    expect(cache.get('a.glb')).toBeUndefined();
    expect(cache.get('bad.glb')).toBeUndefined();
    await vi.waitFor(() => expect(settled.sort()).toEqual(['a.glb', 'bad.glb']));
    expect(loader).toHaveBeenCalledTimes(2);
    expect(cache.get('a.glb')).toBeInstanceOf(Object3D);
    expect(cache.get('bad.glb')).toBeInstanceOf(Error);
  });

  it('stays quiet when disposed before a load settles', async () => {
    let finish!: (o: Object3D) => void;
    const loader = vi.fn(() => new Promise<Object3D>((r) => (finish = r)));
    const settled = vi.fn();
    const cache = new ModelCache(loader, settled);
    cache.get('a.glb');
    cache.dispose();
    finish(model());
    await new Promise((r) => setTimeout(r, 0));
    expect(settled).not.toHaveBeenCalled();
    expect(cache.get('a.glb')).toBeUndefined();
  });
});
