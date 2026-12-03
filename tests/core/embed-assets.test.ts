import { describe, expect, it, vi } from 'vitest';
import {
  H3xDocument,
  addAsset,
  addItem,
  embedAssets,
  resolveAssetUrl,
  setPreset,
  type PresetResolver,
  type Project,
} from '../../src/core';
import { oneRoomFloor } from '../fixtures/floors';

const host: PresetResolver = (id) => {
  if (id === 'h-sofa') {
    return {
      mount: 'floor',
      footprint: { w: 2, d: 0.9, h: 0.8 },
      symbol: 'sofa',
      assets: { symbol: 'https://cdn.example/sofa.svg', model: 'https://cdn.example/sofa.glb' },
    };
  }
  if (id === 'h-unused') {
    return {
      mount: 'floor',
      footprint: { w: 1, d: 1, h: 1 },
      assets: { symbol: 'https://cdn.example/unused.svg' },
    };
  }
  if (id === 'h-broken') {
    return {
      mount: 'floor',
      footprint: { w: 1, d: 1, h: 1 },
      assets: { symbol: 'https://cdn.example/missing.svg' },
    };
  }
  return undefined;
};

function docOf(): H3xDocument {
  const floor = oneRoomFloor();
  floor.openings = {};
  return H3xDocument.fromProject(
    { version: 1, unit: 'm', meta: { name: 't', created: '' }, floors: [floor] } as Project,
    { presets: host },
  );
}

const bytes = (s: string): ArrayBuffer => new TextEncoder().encode(s).buffer as ArrayBuffer;

function fakeFetch() {
  return vi.fn(async (url: string | URL | Request) => {
    const u = String(url);
    if (u.endsWith('missing.svg')) return new Response('nope', { status: 404 });
    if (u.endsWith('.glb')) return new Response(bytes('glTF'), { status: 200 });
    return new Response(bytes('<svg/>'), { status: 200 });
  });
}

describe('embedAssets', () => {
  it('embeds the files of presets in use, in one undo step', async () => {
    const doc = docOf();
    doc.execute(addItem({ mount: 'floor', preset: 'h-sofa', x: 2, y: 2, rotation: 0 }));
    const fetch = fakeFetch();
    const r = await embedAssets(doc, { fetch });
    expect(r).toEqual({ embedded: 2, failed: [] });
    expect(fetch).toHaveBeenCalledTimes(2);
    const copy = doc.project.presets!['h-sofa']!;
    expect(copy.footprint).toEqual({ w: 2, d: 0.9, h: 0.8 });
    expect(copy.symbol).toBe('sofa');
    expect(resolveAssetUrl(doc.project, copy.assets!.symbol)).toBe(
      'data:image/svg+xml;base64,' + btoa('<svg/>'),
    );
    expect(resolveAssetUrl(doc.project, copy.assets!.model)).toBe(
      'data:model/gltf-binary;base64,' + btoa('glTF'),
    );
    expect(
      Object.values(doc.project.assets!)
        .map((a) => a.name)
        .sort(),
    ).toEqual(['sofa.glb', 'sofa.svg']);
    doc.undo();
    expect(doc.project.presets).toBeUndefined();
    expect(doc.project.assets).toBeUndefined();
  });

  it('lists failures, leaves them as URLs and skips unused presets', async () => {
    const doc = docOf();
    doc.execute(addItem({ mount: 'floor', preset: 'h-broken', x: 1, y: 1, rotation: 0 }));
    const fetch = fakeFetch();
    const r = await embedAssets(doc, { fetch });
    expect(r).toEqual({ embedded: 0, failed: ['https://cdn.example/missing.svg'] });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(doc.project.presets).toBeUndefined();
    expect(doc.canUndo).toBe(true); // only the addItem
    doc.undo();
    expect(doc.canUndo).toBe(false);
  });

  it('treats a network error as a failure and leaves embedded files alone', async () => {
    const doc = docOf();
    doc.execute(
      addAsset({ id: 'a1', mime: 'image/svg+xml', data: 'data:image/svg+xml;base64,PHN2Zy8+' }),
    );
    doc.execute(
      setPreset({
        id: 'own',
        mount: 'floor',
        footprint: { w: 1, d: 1, h: 1 },
        assets: { symbol: 'asset:a1', model: 'https://cdn.example/own.glb' },
      }),
    );
    doc.execute(addItem({ mount: 'floor', preset: 'own', x: 2, y: 2, rotation: 0 }));
    const fetch = vi.fn(async () => {
      throw new Error('offline');
    });
    const r = await embedAssets(doc, { fetch });
    expect(r).toEqual({ embedded: 0, failed: ['https://cdn.example/own.glb'] });
    expect(doc.project.presets!.own!.assets!.symbol).toBe('asset:a1');
  });

  it('fetches a URL shared by two presets once', async () => {
    const doc = docOf();
    const shared = 'https://cdn.example/shared.svg';
    for (const id of ['p1', 'p2']) {
      doc.execute(
        setPreset({
          id,
          mount: 'floor',
          footprint: { w: 1, d: 1, h: 1 },
          assets: { symbol: shared },
        }),
      );
    }
    doc.execute(addItem({ mount: 'floor', preset: 'p1', x: 1, y: 1, rotation: 0 }));
    doc.execute(addItem({ mount: 'floor', preset: 'p2', x: 3, y: 3, rotation: 0 }));
    const fetch = fakeFetch();
    const r = await embedAssets(doc, { fetch });
    expect(r.embedded).toBe(1);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(doc.project.presets!.p1!.assets!.symbol).toBe(doc.project.presets!.p2!.assets!.symbol);
  });
});
