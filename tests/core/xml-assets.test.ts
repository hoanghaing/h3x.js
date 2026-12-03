// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { projectFromXML, projectToXML, type Project } from '../../src/core';
import { oneRoomFloor } from '../fixtures/floors';

const SVG = 'data:image/svg+xml;base64,PHN2Zy8+';

function project(extra: Partial<Project> = {}): Project {
  const floor = oneRoomFloor();
  floor.openings = {};
  return { version: 1, unit: 'm', meta: { name: 't', created: '' }, floors: [floor], ...extra };
}

const withAssets = (): Project =>
  project({
    assets: {
      a1: { id: 'a1', mime: 'image/svg+xml', data: SVG, name: 'sofa <da> & "co".svg' },
    },
    presets: {
      'p-sofa': {
        id: 'p-sofa',
        name: 'Sofa da',
        mount: 'floor',
        footprint: { w: 2, d: 0.9, h: 0.8 },
        symbol: 'sofa',
        layer: 'covering',
        assets: { symbol: 'asset:a1', model: 'https://cdn.example/sofa.glb', fit: 'uniform' },
      },
      'p-plug': {
        id: 'p-plug',
        mount: 'wall',
        footprint: { w: 0.1, d: 0.02, h: 0.1 },
        elevation: 0.4,
      },
    },
  });

describe('XML presets and assets', () => {
  it('round-trips project presets and embedded files', () => {
    const p = withAssets();
    for (const pretty of [false, true]) {
      expect(projectFromXML(projectToXML(p, { pretty }))).toEqual(p);
    }
  });

  it('leaves files without them as before', () => {
    const p = project();
    const xml = projectToXML(p);
    expect(xml).not.toContain('<preset');
    expect(xml).not.toContain('<asset');
    const back = projectFromXML(xml);
    expect(back.presets).toBeUndefined();
    expect(back.assets).toBeUndefined();
  });

  it('rejects bad files, unknown symbols and missing references', () => {
    const xml = projectToXML(withAssets());
    const bad = [
      xml.replace('mime="image/svg+xml"', 'mime="text/html"'),
      xml.replace(`data="${SVG}"`, 'data="http://x/y.svg"'),
      xml.replace('symbol="sofa"', 'symbol="throne"'),
      xml.replace('symbol="asset:a1"', 'symbol="asset:gone"'),
      xml.replace('mount="wall"', 'mount="opening"'),
      xml.replace('fit="uniform"', 'fit="crop"'),
      xml.replace(/<preset id="p-plug"[^>]*>/, (m) => m.replace('w="0.1"', 'w="0"')),
    ];
    for (const b of bad) {
      expect(b).not.toBe(xml);
      expect(() => projectFromXML(b), b.slice(0, 0)).toThrow();
    }
  });
});
