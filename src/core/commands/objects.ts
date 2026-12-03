import type { Command } from '../document/changes';
import { assertFreeId, fail, notFound, presetFor, type Created } from './shared';
import { createId } from '../ids';
import type { CeilingItem, FloorItem, Id, Item, PresetInfo, WallItem } from '../types';

/** Throws `invalid-item-width` unless `width` is allowed by the preset's resize range. */
function checkWidth(info: PresetInfo, preset: string, width: number, ids: Id[]): void {
  const r = info.resize;
  if (!r) {
    throw fail('invalid-item-width', ids, `Preset ${preset} has a fixed width`);
  }
  if (!Number.isFinite(width) || width < r.min - 1e-9 || width > r.max + 1e-9) {
    throw fail(
      'invalid-item-width',
      ids,
      `Width ${width} of preset ${preset} must be between ${r.min} and ${r.max}`,
    );
  }
}

export type NewItem = Omit<FloorItem, 'id'> | Omit<WallItem, 'id'> | Omit<CeilingItem, 'id'>;

export function addItem(input: NewItem): Created {
  const id = createId();
  return {
    label: 'addItem',
    createdId: id,
    run: (ctx) => {
      assertFreeId(ctx, id);
      const info = presetFor(ctx, input.preset, [id]);
      if (info.mount !== input.mount) {
        throw fail(
          'mount-mismatch',
          [id],
          `Preset ${input.preset} mounts on ${info.mount}, not ${input.mount}`,
        );
      }
      if (input.mount === 'wall' && !ctx.floor.walls[input.wall]) {
        throw notFound('Wall', input.wall);
      }
      if (input.width !== undefined) checkWidth(info, input.preset, input.width, [id]);
      const after = { ...structuredClone(input), id } as Item;
      return [{ kind: 'item', id, before: null, after }];
    },
  };
}

type ItemPatch = Partial<{
  x: number;
  y: number;
  rotation: number;
  wall: Id;
  side: 'left' | 'right';
  offset: number;
  elevation: number;
  variant: string;
}>;

const KEYS: Record<Item['mount'], (keyof ItemPatch)[]> = {
  floor: ['x', 'y', 'rotation', 'variant'],
  ceiling: ['x', 'y', 'rotation', 'variant'],
  wall: ['wall', 'side', 'offset', 'elevation', 'variant'],
};

/** Keys that do not apply to the item's mount are ignored. */
export function moveItem(id: Id, patch: ItemPatch): Command {
  return {
    label: 'moveItem',
    run: (ctx) => {
      const it = ctx.floor.items[id];
      if (!it) throw notFound('Item', id);
      const after: Record<string, unknown> = { ...structuredClone(it) };
      for (const k of KEYS[it.mount]) if (patch[k] !== undefined) after[k] = patch[k];
      if (it.mount === 'wall' && !ctx.floor.walls[after.wall as Id]) {
        throw notFound('Wall', after.wall as Id);
      }
      return [{ kind: 'item', id, before: structuredClone(it), after: after as unknown as Item }];
    },
  };
}

/**
 * Sets the width of an item whose preset is resizable, keeping its centre (`anchor: 'centre'`,
 * default) or one end fixed: `'start'` the end at the item's -x (towards the wall's start node for
 * wall items), `'end'` the other. Rejected with `invalid-item-width` outside the preset's range.
 */
export function resizeItem(
  id: Id,
  { width, anchor = 'centre' }: { width: number; anchor?: 'start' | 'centre' | 'end' },
): Command {
  return {
    label: 'resizeItem',
    run: (ctx) => {
      const it = ctx.floor.items[id];
      if (!it) throw notFound('Item', id);
      const info = presetFor(ctx, it.preset, [id]);
      checkWidth(info, it.preset, width, [id]);
      const old = it.width ?? info.footprint.w;
      const shift = anchor === 'centre' ? 0 : ((anchor === 'start' ? 1 : -1) * (width - old)) / 2;
      const after = { ...structuredClone(it), width } as Item;
      if (after.mount === 'wall') {
        after.offset += shift;
      } else {
        after.x += Math.cos(after.rotation) * shift;
        after.y += Math.sin(after.rotation) * shift;
      }
      return [{ kind: 'item', id, before: structuredClone(it), after }];
    },
  };
}

export function removeItem(id: Id): Command {
  return {
    label: 'removeItem',
    run: (ctx) => {
      const it = ctx.floor.items[id];
      if (!it) throw notFound('Item', id);
      return [{ kind: 'item', id, before: structuredClone(it), after: null }];
    },
  };
}
