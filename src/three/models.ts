import { Box3, Group, Mesh, Texture, Vector3, type Material, type Object3D } from 'three';

/** Loads a model (a URL, data URL or the bytes of a GLB) as a three.js object. */
export type ModelLoader = (src: string | ArrayBuffer) => Promise<Object3D>;

/** The default `ModelLoader`: GLB / glTF through three's GLTFLoader (loaded on first use). */
export const loadGlb: ModelLoader = async (src) => {
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const loader = new GLTFLoader();
  const gltf =
    typeof src === 'string' ? await loader.loadAsync(src) : await loader.parseAsync(src, '');
  return gltf.scene;
};

/** Bounding box of `o` with its own transform, or an error when it holds nothing with a size. */
function boundsOf(o: Object3D): Box3 {
  o.updateMatrixWorld(true);
  const box = new Box3().setFromObject(o);
  const size = box.getSize(new Vector3());
  if (box.isEmpty() || !(size.x > 0 && size.y > 0 && size.z > 0)) {
    throw new Error('model has no volume');
  }
  return box;
}

/**
 * A copy of `template` (sharing its geometry and materials) fitted into a `w` × `h` × `d` box
 * whose base centre is the origin: x across the width, y up, z the depth with the model's front
 * (+Z, as glTF) towards +z. `stretch` (default) scales each axis to fill the box; `uniform` scales
 * by the smallest ratio and stands the model centred on the base. Throws on an empty model.
 */
export function fitModel(
  template: Object3D,
  size: { w: number; d: number; h: number },
  fit: 'stretch' | 'uniform' = 'stretch',
): Group {
  const box = boundsOf(template);
  const s = box.getSize(new Vector3());
  let scale = new Vector3(size.w / s.x, size.h / s.y, size.d / s.z);
  if (fit === 'uniform') {
    const k = Math.min(scale.x, scale.y, scale.z);
    scale = new Vector3(k, k, k);
  }
  const base = new Vector3((box.min.x + box.max.x) / 2, box.min.y, (box.min.z + box.max.z) / 2);
  const inner = new Group();
  inner.scale.copy(scale);
  inner.position.copy(base.multiply(scale).negate());
  inner.add(template.clone());
  const fitted = new Group();
  fitted.add(inner);
  return fitted;
}

/**
 * Size of a model as it would stand in a room: `w` along x, `d` along z (front to back), `h`
 * along y, in the model's units (glTF: metres). For proposing the footprint of an uploaded model.
 */
export async function measureModel(
  src: string | ArrayBuffer,
  opts: { loader?: ModelLoader } = {},
): Promise<{ w: number; d: number; h: number }> {
  const s = boundsOf(await (opts.loader ?? loadGlb)(src)).getSize(new Vector3());
  return { w: s.x, d: s.z, h: s.y };
}

function disposeObject(o: Object3D): void {
  o.traverse((child) => {
    if (!(child instanceof Mesh)) return;
    child.geometry.dispose();
    const materials: Material[] = Array.isArray(child.material) ? child.material : [child.material];
    for (const m of materials) {
      for (const value of Object.values(m)) if (value instanceof Texture) value.dispose();
      m.dispose();
    }
  });
}

/**
 * Loaded models by URL, each loaded once. `get` answers the model, `undefined` while it loads (the
 * first call starts the load) or the error it failed with; `onSettled(url)` runs when a load ends.
 * `dispose` frees the loaded models and ignores loads still running.
 */
export class ModelCache {
  private readonly entries = new Map<string, Object3D | Error | undefined>();
  private disposed = false;

  constructor(
    private readonly loader: ModelLoader,
    private readonly onSettled: (url: string) => void,
  ) {}

  get(url: string): Object3D | Error | undefined {
    if (this.disposed) return undefined;
    if (this.entries.has(url)) return this.entries.get(url);
    this.entries.set(url, undefined);
    const settle = (value: Object3D | Error): void => {
      if (this.disposed) {
        if (!(value instanceof Error)) disposeObject(value);
        return;
      }
      if (!(value instanceof Error)) {
        try {
          boundsOf(value);
        } catch (e) {
          disposeObject(value);
          value = e as Error;
        }
      }
      this.entries.set(url, value);
      try {
        this.onSettled(url);
      } catch (e) {
        // Surface a listener's error like an event handler's, not as an unhandled rejection.
        setTimeout(() => {
          throw e;
        });
      }
    };
    this.loader(url).then(settle, (e: unknown) =>
      settle(e instanceof Error ? e : new Error(String(e))),
    );
    return undefined;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const value of this.entries.values()) {
      if (value && !(value instanceof Error)) disposeObject(value);
    }
    this.entries.clear();
  }
}
