// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { BoxGeometry, Mesh, MeshStandardMaterial, Scene } from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { loadGlb, measureModel } from '../../src/three/models';

async function glb(): Promise<ArrayBuffer> {
  const scene = new Scene();
  scene.add(new Mesh(new BoxGeometry(1.2, 0.8, 0.6), new MeshStandardMaterial()));
  return (await new GLTFExporter().parseAsync(scene, { binary: true })) as ArrayBuffer;
}

describe('loadGlb', () => {
  it('reads GLB bytes and measures them', async () => {
    const bytes = await glb();
    expect((await loadGlb(bytes)).children.length).toBeGreaterThan(0);
    const s = await measureModel(bytes);
    expect(s.w).toBeCloseTo(1.2);
    expect(s.h).toBeCloseTo(0.8);
    expect(s.d).toBeCloseTo(0.6);
  });
});
