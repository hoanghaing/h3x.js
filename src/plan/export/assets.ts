import { base64 } from '../../core/assets/embed';

const BY_EXTENSION: Record<string, string> = {
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
};

/** The mime of a file whose server sent no image type: by its extension, else SVG for symbols. */
function mimeOf(url: string, symbol: boolean): string {
  const ext = /\.([a-z0-9]+)(?:[?#]|$)/i.exec(url)?.[1]?.toLowerCase();
  return (ext && BY_EXTENSION[ext]) ?? (symbol ? 'image/svg+xml' : 'image/png');
}

/**
 * Inlines the external files an exported sheet (`exportPlanSvg(...).svg`) refers to, as data URLs,
 * so it renders where outside files cannot load (a PNG drawn through an image, a sent file). Each
 * URL is fetched once. An item symbol file that cannot be fetched is dropped and the item's built-in
 * drawing shown instead; another image that fails is dropped. Returns `svg` unchanged when it
 * refers to no outside file.
 */
export async function inlineSvgAssets(
  svg: string,
  opts: { fetch?: typeof fetch } = {},
): Promise<string> {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const images = Array.from(doc.querySelectorAll('image')).filter((i) => {
    const href = i.getAttribute('href');
    return href !== null && href !== '' && !href.startsWith('data:');
  });
  if (images.length === 0) return svg;
  const get = opts.fetch ?? globalThis.fetch;
  const loaded = new Map<string, Promise<string | null>>();
  const load = (url: string, symbol: boolean): Promise<string | null> => {
    let p = loaded.get(url);
    if (!p) {
      p = (async () => {
        try {
          const res = await get(url);
          if (!res.ok) return null;
          const type = (res.headers.get('content-type') ?? '').split(';')[0]!.trim();
          const mime = type.startsWith('image/') ? type : mimeOf(url, symbol);
          return `data:${mime};base64,${base64(await res.arrayBuffer())}`;
        } catch {
          return null;
        }
      })();
      loaded.set(url, p);
    }
    return p;
  };
  await Promise.all(
    images.map(async (image) => {
      const data = await load(image.getAttribute('href')!, image.hasAttribute('data-h3x-symbol'));
      if (data) {
        image.setAttribute('href', data);
        return;
      }
      if (image.hasAttribute('data-h3x-symbol')) {
        image.parentElement?.querySelector('path')?.removeAttribute('display');
      }
      image.remove();
    }),
  );
  return new XMLSerializer().serializeToString(doc);
}
