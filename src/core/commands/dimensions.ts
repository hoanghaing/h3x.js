import type { Command, CommandContext } from '../document/changes';
import { followEnd } from '../dimensions/follow';
import { createId } from '../ids';
import type { DimEnd, Dimension, Id } from '../types';
import { assertFreeId, fail, notFound } from './shared';

export { MIN_DIMENSION_LENGTH } from '../constants';
import { MIN_DIMENSION_LENGTH } from '../constants';

const bad = (id: Id, message: string) => fail('dimension-invalid', [id], message);

/** The end with its coordinates taken from its anchor; throws when the anchor does not resolve. */
function anchoredEnd(ctx: CommandContext, id: Id, e: DimEnd): DimEnd {
  if (e.node !== undefined && e.axes) throw bad(id, 'A dimension end has one anchor at most');
  const r = followEnd(ctx.project, ctx.floor, e);
  if ((e.node !== undefined && r.node === undefined) || (e.axes && !r.axes)) {
    throw bad(id, 'A dimension end is anchored to a missing node or to axes that do not cross');
  }
  if (!Number.isFinite(r.x) || !Number.isFinite(r.y))
    throw bad(id, 'Dimension ends must be finite');
  return r;
}

const checkOffset = (id: Id, offset: number): void => {
  if (!Number.isFinite(offset)) throw bad(id, 'Dimension offset must be finite');
};

/**
 * Adds an aligned dimension from `a` to `b`, its line `offset` m to the left of a->b. An end with a
 * `node` or `axes` anchor follows it (its coordinates are taken from the anchor).
 */
export function addDimension(
  a: DimEnd,
  b: DimEnd,
  offset: number,
  id: Id = createId(),
): Command & { createdId: Id } {
  return {
    label: 'addDimension',
    createdId: id,
    run: (ctx) => {
      assertFreeId(ctx, id);
      const ea = anchoredEnd(ctx, id, a);
      const eb = anchoredEnd(ctx, id, b);
      checkOffset(id, offset);
      if (Math.hypot(eb.x - ea.x, eb.y - ea.y) < MIN_DIMENSION_LENGTH) {
        throw bad(id, `Dimension must be at least ${MIN_DIMENSION_LENGTH} m long`);
      }
      const after: Dimension = { id, a: ea, b: eb, offset };
      return [{ kind: 'dimension', id, before: null, after }];
    },
  };
}

export function setDimensionOffset(id: Id, offset: number): Command {
  return {
    label: 'setDimensionOffset',
    run: (ctx) => {
      const d = ctx.floor.dimensions[id];
      if (!d) throw notFound('Dimension', id);
      checkOffset(id, offset);
      return [
        {
          kind: 'dimension',
          id,
          before: structuredClone(d),
          after: { ...structuredClone(d), offset },
        },
      ];
    },
  };
}

export function removeDimension(id: Id): Command {
  return {
    label: 'removeDimension',
    run: (ctx) => {
      const d = ctx.floor.dimensions[id];
      if (!d) throw notFound('Dimension', id);
      return [{ kind: 'dimension', id, before: structuredClone(d), after: null }];
    },
  };
}
