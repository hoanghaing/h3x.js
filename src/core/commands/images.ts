import type { Command } from '../document/changes';
import { createId } from '../ids';
import type { FloorImage, Id, Vec2 } from '../types';
import { assertFreeId, fail, notFound } from './shared';

/** Default opacity of a floor image. */
export const DEFAULT_IMAGE_OPACITY = 0.5;

const bad = (id: Id, message: string) => fail('image-invalid', [id], message);

function check(im: FloorImage): void {
  if (!im.href) throw bad(im.id, 'Image needs an href');
  if (![im.x, im.y, im.width, im.height, im.rotation, im.opacity].every(Number.isFinite)) {
    throw bad(im.id, 'Image needs finite numbers');
  }
  if (!(im.width > 0) || !(im.height > 0)) throw bad(im.id, 'Image size must be positive');
  if (im.opacity < 0 || im.opacity > 1) throw bad(im.id, 'Image opacity must be between 0 and 1');
}

export type ImageInput = Omit<FloorImage, 'id' | 'rotation' | 'opacity' | 'locked'> &
  Partial<Pick<FloorImage, 'rotation' | 'opacity' | 'locked'>>;

/** Puts a reference image under the floor: centre `x, y`, size in m. */
export function addImage(input: ImageInput, id: Id = createId()): Command & { createdId: Id } {
  return {
    label: 'addImage',
    createdId: id,
    run: (ctx) => {
      assertFreeId(ctx, id);
      const after: FloorImage = {
        id,
        href: input.href,
        x: input.x,
        y: input.y,
        width: input.width,
        height: input.height,
        rotation: input.rotation ?? 0,
        opacity: input.opacity ?? DEFAULT_IMAGE_OPACITY,
      };
      if (input.locked) after.locked = true;
      check(after);
      return [{ kind: 'image', id, before: null, after }];
    },
  };
}

// FloorImage holds only primitives: a spread is a full copy and avoids deep-cloning large data URLs.

/** Moves, resizes, turns, fades or (un)locks an image. */
export function updateImage(id: Id, patch: Partial<Omit<FloorImage, 'id'>>): Command {
  return {
    label: 'updateImage',
    run: (ctx) => {
      const before = ctx.floor.images[id];
      if (!before) throw notFound('Image', id);
      const after: FloorImage = { ...{ ...before }, ...patch, id };
      if (!after.locked) delete after.locked;
      check(after);
      return [{ kind: 'image', id, before: { ...before }, after }];
    },
  };
}

export function removeImage(id: Id): Command {
  return {
    label: 'removeImage',
    run: (ctx) => {
      const before = ctx.floor.images[id];
      if (!before) throw notFound('Image', id);
      return [{ kind: 'image', id, before: { ...before }, after: null }];
    },
  };
}

/**
 * Scales an image about `p1` so that the plan distance from `p1` to `p2` (two points picked on the
 * image) becomes `distance` m.
 */
export function calibrateImage(id: Id, p1: Vec2, p2: Vec2, distance: number): Command {
  return {
    label: 'calibrateImage',
    run: (ctx) => {
      const before = ctx.floor.images[id];
      if (!before) throw notFound('Image', id);
      const measured = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      if (!(measured > 0) || !Number.isFinite(measured)) throw bad(id, 'Pick two different points');
      if (!(distance > 0) || !Number.isFinite(distance)) throw bad(id, 'Distance must be positive');
      const k = distance / measured;
      const after: FloorImage = {
        ...{ ...before },
        x: p1.x + (before.x - p1.x) * k,
        y: p1.y + (before.y - p1.y) * k,
        width: before.width * k,
        height: before.height * k,
      };
      check(after);
      return [{ kind: 'image', id, before: { ...before }, after }];
    },
  };
}
