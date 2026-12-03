import { inlineSvgAssets } from './assets';
import { pngSize } from './sheet';

/**
 * Renders an exported sheet (`exportPlanSvg(...).svg`) to a PNG at `dpi` (default 150). Browser only:
 * it draws the SVG on a canvas. Outside files (item symbol files by URL) are inlined first
 * (`inlineSvgAssets`, with `fetch` if given), since an SVG drawn as an image loads none.
 */
export async function exportPlanPng(
  sheet: string,
  opts: { widthMm: number; heightMm: number; dpi?: number; fetch?: typeof fetch },
): Promise<Blob> {
  const svg = await inlineSvgAssets(sheet, opts.fetch ? { fetch: opts.fetch } : {});
  const { width, height } = pngSize(opts.widthMm, opts.heightMm, opts.dpi ?? 150);
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  return new Promise<Blob>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('exportPlanPng: no 2D canvas');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('exportPlanPng: encoding failed'))),
          'image/png',
        );
      } catch (e) {
        reject(e as Error);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('exportPlanPng: the SVG could not be loaded'));
    };
    img.src = url;
  });
}

/** Fallback (ms) for removing the print frame when the browser sends no afterprint. */
const PRINT_FRAME_MS = 30_000;

/**
 * Prints an exported sheet through the browser's print dialog (where "Save as PDF" makes a vector PDF):
 * a hidden iframe whose page size is the sheet size. Returns the iframe, removed again afterwards.
 */
export function printPlan(
  svg: string,
  opts: { widthMm: number; heightMm: number },
): HTMLIFrameElement {
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.cssText =
    'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.appendChild(iframe);
  const done = (): void => iframe.remove();
  const doc = iframe.contentDocument;
  if (!doc) {
    done();
    throw new Error('printPlan: the print frame has no document');
  }
  doc.open();
  doc.write(
    `<!doctype html><html><head><meta charset="utf-8"><style>@page { size: ${opts.widthMm}mm ${opts.heightMm}mm; margin: 0; } html, body { margin: 0; padding: 0; } svg { display: block; width: ${opts.widthMm}mm; height: ${opts.heightMm}mm; }</style></head><body>${svg}</body></html>`,
  );
  doc.close();
  setTimeout(() => {
    const win = iframe.contentWindow;
    if (!win) return done();
    // Removed when printing ends; the timer is a fallback for browsers without afterprint.
    win.addEventListener('afterprint', done, { once: true });
    setTimeout(done, PRINT_FRAME_MS);
    try {
      win.focus();
      win.print();
    } catch (e) {
      done();
      throw e;
    }
  }, 50);
  return iframe;
}
