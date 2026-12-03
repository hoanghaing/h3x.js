import { describe, expect, it } from 'vitest';
import {
  H3xDocument,
  addAsset,
  addItem,
  removeAsset,
  removePreset,
  resolveAssetUrl,
  setPreset,
  type Asset,
  type Project,
  type ProjectPreset,
} from '../../src/core';
import { oneRoomFloor } from '../fixtures/floors';

const SVG = 'data:image/svg+xml;base64,PHN2Zy8+';
const svgAsset = (id = 'a1'): Asset => ({ id, mime: 'image/svg+xml', data: SVG, name: 'sofa.svg' });
const sofa = (extra: Partial<ProjectPreset> = {}): ProjectPreset => ({
  id: 'p-sofa',
  name: 'Sofa da',
  mount: 'floor',
  footprint: { w: 2, d: 0.9, h: 0.8 },
  assets: { symbol: 'asset:a1' },
  ...extra,
});

function docOf(host?: Parameters<typeof H3xDocument.fromProject>[1]): H3xDocument {
  const floor = oneRoomFloor();
  floor.openings = {};
  return H3xDocument.fromProject(
    { version: 1, unit: 'm', meta: { name: 't', created: '' }, floors: [floor] } as Project,
    host,
  );
}

describe('project assets and presets', () => {
  it('adds and removes assets and presets, each one undo step', () => {
    const doc = docOf();
    doc.execute(addAsset(svgAsset()));
    expect(doc.project.assets).toEqual({ a1: svgAsset() });
    doc.execute(setPreset(sofa()));
    expect(doc.project.presets?.['p-sofa']).toEqual(sofa());
    expect(doc.presets('p-sofa')?.footprint).toEqual({ w: 2, d: 0.9, h: 0.8 });
    doc.undo();
    expect(doc.project.presets?.['p-sofa']).toBeUndefined();
    expect(doc.presets('p-sofa')).toBeUndefined();
    doc.redo();
    doc.execute(removePreset('p-sofa'));
    doc.execute(removeAsset('a1'));
    expect(doc.project.assets).toBeUndefined();
    expect(doc.project.presets).toBeUndefined();
    doc.undo();
    expect(doc.project.assets?.a1).toEqual(svgAsset());
  });

  it('replaces a preset in place and undo restores the old one', () => {
    const doc = docOf();
    doc.execute(addAsset(svgAsset()));
    doc.execute(setPreset(sofa()));
    doc.execute(setPreset(sofa({ footprint: { w: 2.4, d: 1, h: 0.8 } })));
    expect(doc.presets('p-sofa')?.footprint.w).toBe(2.4);
    doc.undo();
    expect(doc.presets('p-sofa')?.footprint.w).toBe(2);
  });

  it('refuses to remove what is in use', () => {
    const doc = docOf();
    doc.execute(addAsset(svgAsset()));
    doc.execute(setPreset(sofa()));
    let r = doc.tryExecute(removeAsset('a1'));
    expect(r.ok ? [] : r.issues.map((i) => i.code)).toEqual(['asset-in-use']);
    doc.execute(addItem({ mount: 'floor', preset: 'p-sofa', x: 2, y: 2, rotation: 0 }));
    r = doc.tryExecute(removePreset('p-sofa'));
    expect(r.ok ? [] : r.issues.map((i) => i.code)).toEqual(['preset-in-use']);
  });

  it('checks mimes, item mounts and asset references', () => {
    const doc = docOf();
    const codes = (cmd: Parameters<H3xDocument['tryExecute']>[0]): string[] => {
      const r = doc.tryExecute(cmd);
      return r.ok ? [] : r.issues.map((i) => i.code);
    };
    expect(codes(addAsset({ id: 'x', mime: 'text/html', data: 'data:text/html,hi' }))).toEqual([
      'asset-bad-mime',
    ]);
    expect(codes(addAsset({ id: 'x', mime: 'image/svg+xml', data: 'http://x/y.svg' }))).toEqual([
      'asset-bad-mime',
    ]);
    expect(codes(setPreset(sofa()))).toEqual(['asset-missing']);
    expect(codes(setPreset(sofa({ mount: 'opening', assets: {} })))).toEqual(['preset-invalid']);
    expect(codes(setPreset(sofa({ footprint: { w: -1, d: 1, h: 1 }, assets: {} })))).toEqual([
      'preset-invalid',
    ]);
    // A URL needs no asset.
    expect(codes(setPreset(sofa({ assets: { symbol: 'https://cdn.example/sofa.svg' } })))).toEqual(
      [],
    );
    expect(codes(addAsset(svgAsset()))).toEqual([]);
    expect(codes(addAsset(svgAsset()))).toEqual(['duplicate-id']);
  });

  it('resolves host first, then project presets, then built-ins', () => {
    const doc = docOf({
      presets: (id) =>
        id === 'p-sofa' ? { mount: 'floor', footprint: { w: 9, d: 9, h: 9 } } : undefined,
    });
    doc.execute(setPreset(sofa({ assets: {} })));
    expect(doc.presets('p-sofa')?.footprint.w).toBe(9);
    doc.execute(setPreset(sofa({ id: 'chair-01', assets: {} })));
    expect(doc.presets('chair-01')?.footprint.w).toBe(2);
    expect(doc.presets('bed-double-01')?.symbol).toBe('bed');
  });

  it('resolves asset references to data URLs, URLs as they are', () => {
    const doc = docOf();
    doc.execute(addAsset(svgAsset()));
    expect(resolveAssetUrl(doc.project, 'asset:a1')).toBe(SVG);
    expect(resolveAssetUrl(doc.project, 'asset:nope')).toBeUndefined();
    expect(resolveAssetUrl(doc.project, 'https://cdn.example/a.svg')).toBe(
      'https://cdn.example/a.svg',
    );
    expect(resolveAssetUrl(doc.project, undefined)).toBeUndefined();
  });
});
