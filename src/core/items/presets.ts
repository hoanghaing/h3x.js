import type { ItemSymbol, Mount, PresetInfo } from '../types';

const item = (
  mount: Exclude<Mount, 'opening'>,
  symbol: ItemSymbol,
  w: number,
  d: number,
  h: number,
  extra: Partial<PresetInfo> = {},
): PresetInfo => ({ mount, symbol, footprint: { w, d, h }, ...extra });

/** Every plan symbol an item preset may name. */
export const ITEM_SYMBOLS: readonly ItemSymbol[] = [
  'outlet',
  'switch',
  'light',
  'basin',
  'table',
  'chair',
  'sofa',
  'bed',
  'wardrobe',
  'counter',
  'wall-cabinet',
  'wc',
  'rug',
];

/** Built-in furniture and fixtures (width × depth × height in metres), drawn with their own symbols. */
export const ITEM_PRESETS: Record<string, PresetInfo> = {
  'outlet-01': item('wall', 'outlet', 0.08, 0.02, 0.08, { elevation: 0.3 }),
  'switch-01': item('wall', 'switch', 0.08, 0.02, 0.08, { elevation: 1.2 }),
  'basin-01': item('wall', 'basin', 0.5, 0.45, 0.85),
  'light-ceiling-01': item('ceiling', 'light', 0.4, 0.4, 0.15),
  'table-dining-01': item('floor', 'table', 1.6, 0.9, 0.75),
  'chair-01': item('floor', 'chair', 0.45, 0.5, 0.9),
  'sofa-3s-01': item('floor', 'sofa', 2.1, 0.9, 0.85),
  'bed-double-01': item('floor', 'bed', 1.6, 2.0, 0.5),
  'bed-single-01': item('floor', 'bed', 1.0, 2.0, 0.5),
  'wardrobe-01': item('floor', 'wardrobe', 1.2, 0.6, 2.2, { resize: { min: 0.6, max: 4 } }),
  'kitchen-counter-01': item('floor', 'counter', 2.4, 0.6, 0.85, { resize: { min: 0.6, max: 6 } }),
  'kitchen-wall-cabinet-01': item('wall', 'wall-cabinet', 2.4, 0.35, 0.7, {
    elevation: 1.5,
    resize: { min: 0.3, max: 6 },
  }),
  'wc-01': item('floor', 'wc', 0.4, 0.7, 0.8),
  'rug-01': item('floor', 'rug', 2.0, 1.5, 0.01, { layer: 'covering' }),
};
