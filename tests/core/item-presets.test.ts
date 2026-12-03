import { describe, expect, it } from 'vitest';
import { ITEM_PRESETS, createPresetResolver } from '../../src/core';

describe('built-in item presets', () => {
  it('covers the basic set with mounts, true sizes and symbols', () => {
    const ids = [
      'outlet-01',
      'switch-01',
      'light-ceiling-01',
      'table-dining-01',
      'chair-01',
      'sofa-3s-01',
      'bed-double-01',
      'bed-single-01',
      'wardrobe-01',
      'kitchen-counter-01',
      'wc-01',
      'basin-01',
      'rug-01',
    ];
    for (const id of ids) {
      const p = ITEM_PRESETS[id]!;
      expect(p, id).toBeDefined();
      expect(p.symbol, id).toBeDefined();
      expect(p.footprint.w > 0 && p.footprint.d > 0 && p.footprint.h > 0, id).toBe(true);
    }
    expect(ITEM_PRESETS['outlet-01']!.mount).toBe('wall');
    expect(ITEM_PRESETS['light-ceiling-01']!.mount).toBe('ceiling');
    expect(ITEM_PRESETS['sofa-3s-01']!.footprint).toEqual({ w: 2.1, d: 0.9, h: 0.85 });
    expect(ITEM_PRESETS['rug-01']!.layer).toBe('covering');
  });

  it('resolves host presets first, then openings, then items (copies)', () => {
    const r = createPresetResolver((id) =>
      id === 'sofa-3s-01' ? { mount: 'floor', footprint: { w: 1, d: 1, h: 1 } } : undefined,
    );
    expect(r('sofa-3s-01')!.footprint.w).toBe(1);
    expect(r('bed-double-01')!.footprint.w).toBe(1.6);
    expect(r('door-single-01')!.mount).toBe('opening');
    r('bed-double-01')!.footprint.w = 99;
    expect(ITEM_PRESETS['bed-double-01']!.footprint.w).toBe(1.6);
  });
});
