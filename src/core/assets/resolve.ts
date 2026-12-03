import type { AssetRef, Project } from '../types';

/** Prefix of a reference to a file embedded in the project. */
export const ASSET_PREFIX = 'asset:';

/** Mimes an embedded file may have. */
export const ASSET_MIMES = ['image/svg+xml', 'model/gltf-binary'] as const;

/** The embedded asset id of `ref`, or undefined when it is a URL. */
export function assetIdOf(ref: AssetRef): string | undefined {
  return ref.startsWith(ASSET_PREFIX) ? ref.slice(ASSET_PREFIX.length) : undefined;
}

/**
 * What a browser loads for `ref`: the data URL of an embedded file (undefined when the project
 * has no such file), or the URL itself.
 */
export function resolveAssetUrl(
  project: Readonly<Project>,
  ref: AssetRef | undefined,
): string | undefined {
  if (ref === undefined || ref === '') return undefined;
  const id = assetIdOf(ref);
  return id === undefined ? ref : project.assets?.[id]?.data;
}
