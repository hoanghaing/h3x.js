// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { H3xDocument, addItem, setPreset, type PresetAssets, type Project } from '../../src/core';
import { exportPlanPng, exportPlanSvg, inlineSvgAssets } from '../../src/plan';
import { oneRoomFloor } from '../fixtures/floors';

function docWith(assets: PresetAssets): { doc: H3xDocument; id: string } {
  const floor = oneRoomFloor();
  floor.openings = {};
  const doc = H3xDocument.fromProject({
    version: 1,
    unit: 'm',
    meta: { name: 't', created: '' },
    floors: [floor],
  } as Project);
  doc.execute(
    setPreset({
      id: 'p',
      mount: 'floor',
      footprint: { w: 2, d: 1, h: 0.8 },
      symbol: 'sofa',
      assets,
    }),
  );
  const cmd = addItem({ mount: 'floor', preset: 'p', x: 2, y: 2, rotation: 0 });
  doc.execute(cmd);
  return { doc, id: cmd.createdId };
}

const parse = (svg: string): Document => new DOMParser().parseFromString(svg, 'image/svg+xml');
const symbolOf = (d: Document) => d.querySelector('image[data-h3x-symbol]');

describe('symbol files in exports', () => {
  it('exports the symbol image with the built-in drawing hidden beside it', () => {
    const { doc } = docWith({ symbol: 'https://cdn.example/sofa.svg' });
    const { svg } = exportPlanSvg(doc, { paper: 'A4', orientation: 'landscape', scale: 50 });
    const d = parse(svg);
    const image = symbolOf(d)!;
    expect(image.getAttribute('href')).toBe('https://cdn.example/sofa.svg');
    expect(image.parentElement!.querySelector('path')!.getAttribute('display')).toBe('none');
  });

  it('inlines external files as data URLs, each fetched once', async () => {
    const { doc } = docWith({ symbol: 'https://cdn.example/sofa.svg' });
    doc.execute(addItem({ mount: 'floor', preset: 'p', x: 2, y: 3.2, rotation: 0 }));
    const { svg } = exportPlanSvg(doc, { paper: 'A4', orientation: 'landscape', scale: 50 });
    const fetch = vi.fn(
      async () =>
        new Response(new TextEncoder().encode('<svg/>'), {
          status: 200,
          headers: { 'content-type': 'image/svg+xml' },
        }),
    );
    const out = parse(await inlineSvgAssets(svg, { fetch }));
    expect(fetch).toHaveBeenCalledTimes(1);
    const hrefs = Array.from(out.querySelectorAll('image[data-h3x-symbol]')).map((i) =>
      i.getAttribute('href'),
    );
    expect(hrefs).toEqual([
      'data:image/svg+xml;base64,' + btoa('<svg/>'),
      'data:image/svg+xml;base64,' + btoa('<svg/>'),
    ]);
  });

  it('falls back to the built-in drawing when a file cannot be fetched', async () => {
    const { doc } = docWith({ symbol: 'https://cdn.example/gone.svg' });
    const { svg } = exportPlanSvg(doc, { paper: 'A4', orientation: 'landscape', scale: 50 });
    const fetch = vi.fn(async () => new Response('', { status: 404 }));
    const out = parse(await inlineSvgAssets(svg, { fetch }));
    expect(symbolOf(out)).toBeNull();
    const paths = Array.from(out.querySelectorAll('path')).filter(
      (p) => p.getAttribute('display') === 'none',
    );
    expect(paths.filter((p) => p.closest('[data-h3x-kind="item"]'))).toEqual([]);
  });

  it('exportPlanPng inlines files before drawing the sheet', async () => {
    const { doc } = docWith({ symbol: 'https://cdn.example/sofa.svg' });
    const { svg, widthMm, heightMm } = exportPlanSvg(doc, {
      paper: 'A4',
      orientation: 'landscape',
      scale: 50,
    });
    const blobs: Blob[] = [];
    const urls = URL as unknown as Record<string, unknown>;
    const saved = { create: urls.createObjectURL, revoke: urls.revokeObjectURL };
    urls.createObjectURL = (b: Blob) => {
      blobs.push(b);
      return 'blob:x';
    };
    urls.revokeObjectURL = () => {};
    vi.stubGlobal(
      'Image',
      class {
        onerror: (() => void) | null = null;
        set src(_: string) {
          queueMicrotask(() => this.onerror?.());
        }
      },
    );
    const fetch = vi.fn(async () => new Response('<svg/>', { status: 200 }));
    await expect(exportPlanPng(svg, { widthMm, heightMm, fetch })).rejects.toThrow();
    vi.unstubAllGlobals();
    urls.createObjectURL = saved.create;
    urls.revokeObjectURL = saved.revoke;
    expect(fetch).toHaveBeenCalledTimes(1);
    const text = await new Promise<string>((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.readAsText(blobs[0]!);
    });
    expect(text).toContain('data:image/svg+xml;base64,');
  });

  it('leaves data URLs and documents without files untouched', async () => {
    const { doc } = docWith({});
    const { svg } = exportPlanSvg(doc, { paper: 'A4', orientation: 'landscape', scale: 50 });
    const fetch = vi.fn();
    expect(await inlineSvgAssets(svg, { fetch })).toBe(svg);
    expect(fetch).not.toHaveBeenCalled();
  });
});
