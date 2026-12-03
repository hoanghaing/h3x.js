import type { H3xDocument } from '../document/H3xDocument';
import type { Command, EntityChange } from '../document/changes';
import { createId } from '../ids';
import type { Asset, AssetRef, Id, PresetAssets, ProjectPreset } from '../types';
import { ASSET_PREFIX, assetIdOf } from './resolve';

const MIME: Record<'symbol' | 'model', string> = {
  symbol: 'image/svg+xml',
  model: 'model/gltf-binary',
};

/** Base64 of `buf`, in chunks so large files do not overflow the argument list. */
export function base64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

/** Last path segment of a URL, for the asset's name. */
function fileName(url: string): string | undefined {
  const path = url.split(/[?#]/)[0] ?? '';
  const name = path.slice(path.lastIndexOf('/') + 1);
  return name ? decodeURIComponent(name) : undefined;
}

/** A URL to fetch: not an embedded reference and not already a data URL. */
const external = (ref: AssetRef | undefined): ref is string =>
  ref !== undefined && ref !== '' && assetIdOf(ref) === undefined && !ref.startsWith('data:');

/**
 * Makes the project self-contained: every symbol and model file that a preset used by an item
 * names by URL is fetched and embedded (`asset:<id>`), and a project copy of the preset points at
 * it, all in one undo step. Each URL is fetched once; files that fail are listed in `failed` and
 * stay URLs. Presets no item uses are left alone.
 */
export async function embedAssets(
  doc: H3xDocument,
  opts: { fetch?: typeof fetch } = {},
): Promise<{ embedded: number; failed: AssetRef[] }> {
  const get = opts.fetch ?? globalThis.fetch;
  const used = new Set<string>();
  for (const f of doc.project.floors) for (const i of Object.values(f.items)) used.add(i.preset);

  const wanted = new Map<string, 'symbol' | 'model'>();
  const presets: Array<[Id, ProjectPreset]> = [];
  for (const id of used) {
    const info = doc.presets(id);
    if (!info || info.mount === 'opening' || !info.assets) continue;
    const kinds = (['symbol', 'model'] as const).filter((k) => external(info.assets![k]));
    if (kinds.length === 0) continue;
    for (const k of kinds) wanted.set(info.assets[k]!, k);
    const name = doc.project.presets?.[id]?.name;
    presets.push([id, { ...structuredClone(info), id, ...(name !== undefined ? { name } : {}) }]);
  }

  const assets = new Map<string, Asset>();
  const failed: AssetRef[] = [];
  await Promise.all(
    [...wanted].map(async ([url, kind]) => {
      try {
        const res = await get(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const mime = MIME[kind];
        const name = fileName(url);
        assets.set(url, {
          id: createId(),
          mime,
          data: `data:${mime};base64,${base64(await res.arrayBuffer())}`,
          ...(name !== undefined ? { name } : {}),
        });
      } catch {
        failed.push(url);
      }
    }),
  );

  const changes: EntityChange[] = [...assets.values()].map((a) => ({
    kind: 'asset',
    id: a.id,
    before: null,
    after: a,
  }));
  for (const [id, preset] of presets) {
    const files: PresetAssets = { ...preset.assets };
    let touched = false;
    for (const k of ['symbol', 'model'] as const) {
      const a = files[k] !== undefined ? assets.get(files[k]!) : undefined;
      if (a) {
        files[k] = ASSET_PREFIX + a.id;
        touched = true;
      }
    }
    if (!touched) continue;
    const before = doc.project.presets?.[id];
    changes.push({
      kind: 'preset',
      id,
      before: before ? structuredClone(before) : null,
      after: { ...preset, assets: files },
    });
  }
  if (changes.length > 0) {
    const cmd: Command = { label: 'embedAssets', run: () => changes };
    doc.execute(cmd);
  }
  return { embedded: assets.size, failed: failed.sort() };
}
