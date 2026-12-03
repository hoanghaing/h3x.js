import { ASSET_MIMES, assetIdOf } from '../assets/resolve';
import type { Command, CommandContext } from '../document/changes';
import type { Asset, Id, ProjectPreset } from '../types';
import { fail, notFound } from './shared';

/** Throws unless `asset` is an accepted mime with a base64 data URL of it. */
function checkAsset(asset: Asset): void {
  if (
    !(ASSET_MIMES as readonly string[]).includes(asset.mime) ||
    !asset.data.startsWith(`data:${asset.mime};base64,`)
  ) {
    throw fail(
      'asset-bad-mime',
      [asset.id],
      `Asset ${asset.id} must be a base64 data URL of ${ASSET_MIMES.join(' or ')}`,
    );
  }
}

/** Throws unless `p` is an item preset with a positive size whose embedded files exist. */
function checkPreset(ctx: CommandContext, p: ProjectPreset): void {
  const { w, d, h } = p.footprint;
  if (p.mount === 'opening' || ![w, d, h].every((n) => Number.isFinite(n) && n > 0)) {
    throw fail('preset-invalid', [p.id], `Preset ${p.id} must be an item preset with w, d, h > 0`);
  }
  if (p.resize) {
    const { min, max } = p.resize;
    if (!(Number.isFinite(min) && Number.isFinite(max) && min > 0 && max >= min)) {
      throw fail('preset-invalid', [p.id], `Preset ${p.id} resize range must be 0 < min <= max`);
    }
  }
  for (const ref of [p.assets?.symbol, p.assets?.model]) {
    const id = ref === undefined ? undefined : assetIdOf(ref);
    if (id !== undefined && !ctx.project.assets?.[id]) {
      throw fail('asset-missing', [p.id, id], `Preset ${p.id} uses missing asset ${id}`);
    }
  }
}

/** Embeds a file in the project. */
export function addAsset(asset: Asset): Command {
  return {
    label: 'addAsset',
    run: (ctx) => {
      if (ctx.project.assets?.[asset.id]) {
        throw fail('duplicate-id', [asset.id], `Asset ${asset.id} already exists`);
      }
      checkAsset(asset);
      return [{ kind: 'asset', id: asset.id, before: null, after: structuredClone(asset) }];
    },
  };
}

/** Removes an embedded file; refused while a project preset refers to it. */
export function removeAsset(id: Id): Command {
  return {
    label: 'removeAsset',
    run: (ctx) => {
      const before = ctx.project.assets?.[id];
      if (!before) throw notFound('Asset', id);
      const user = Object.values(ctx.project.presets ?? {}).find((p) =>
        [p.assets?.symbol, p.assets?.model].some((r) => r !== undefined && assetIdOf(r) === id),
      );
      if (user)
        throw fail('asset-in-use', [id, user.id], `Asset ${id} is used by preset ${user.id}`);
      return [{ kind: 'asset', id, before: structuredClone(before), after: null }];
    },
  };
}

/** Adds an item preset to the project, or replaces the one with the same id. */
export function setPreset(preset: ProjectPreset): Command {
  return {
    label: 'setPreset',
    run: (ctx) => {
      checkPreset(ctx, preset);
      const before = ctx.project.presets?.[preset.id];
      return [
        {
          kind: 'preset',
          id: preset.id,
          before: before ? structuredClone(before) : null,
          after: structuredClone(preset),
        },
      ];
    },
  };
}

/** Removes a project preset; refused while an item on any floor uses it. */
export function removePreset(id: Id): Command {
  return {
    label: 'removePreset',
    run: (ctx) => {
      const before = ctx.project.presets?.[id];
      if (!before) throw notFound('Preset', id);
      for (const f of ctx.project.floors) {
        const item = Object.values(f.items).find((i) => i.preset === id);
        if (item)
          throw fail('preset-in-use', [id, item.id], `Preset ${id} is used by item ${item.id}`);
      }
      return [{ kind: 'preset', id, before: structuredClone(before), after: null }];
    },
  };
}
