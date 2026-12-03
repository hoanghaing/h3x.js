import type { Command } from '../document/changes';
import { createId } from '../ids';
import type { Floor, Id, LevelMark, TextNote } from '../types';
import { assertFreeId, fail, notFound } from './shared';

type Created = Command & { createdId: Id };

/** Default text height (m) of a text note. */
export const DEFAULT_TEXT_SIZE = 0.25;

const bad = (ids: Id[], message: string) => fail('annotation-invalid', ids, message);
const finite = (...v: number[]): boolean => v.every(Number.isFinite);

/** The level a mark shows: its own value, else the elevation of its floor. */
export function levelValue(floor: Readonly<Floor>, mark: Readonly<LevelMark>): number {
  return mark.value ?? floor.elevation;
}

/** `±0.000`, `+3.600`, `-0.150`. */
export function levelLabel(v: number): string {
  const r = Math.round(v * 1000) / 1000;
  if (r === 0) return '±0.000';
  return (r > 0 ? '+' : '-') + Math.abs(r).toFixed(3);
}

function checkMark(m: LevelMark): void {
  if (!finite(m.x, m.y) || (m.value !== undefined && !finite(m.value))) {
    throw bad([m.id], 'Level mark needs finite numbers');
  }
}

export function addLevelMark(
  input: { x: number; y: number; value?: number },
  id: Id = createId(),
): Created {
  return {
    label: 'addLevelMark',
    createdId: id,
    run: (ctx) => {
      assertFreeId(ctx, id);
      const after: LevelMark = { id, x: input.x, y: input.y };
      if (input.value !== undefined) after.value = input.value;
      checkMark(after);
      return [{ kind: 'levelMark', id, before: null, after }];
    },
  };
}

/** Moves a level mark or sets its value; `value: null` makes it show the floor elevation again. */
export function updateLevelMark(
  id: Id,
  patch: { x?: number; y?: number; value?: number | null },
): Command {
  return {
    label: 'updateLevelMark',
    run: (ctx) => {
      const before = ctx.floor.levelMarks[id];
      if (!before) throw notFound('Level mark', id);
      const after: LevelMark = {
        ...structuredClone(before),
        x: patch.x ?? before.x,
        y: patch.y ?? before.y,
      };
      if (patch.value === null) delete after.value;
      else if (patch.value !== undefined) after.value = patch.value;
      checkMark(after);
      return [{ kind: 'levelMark', id, before: structuredClone(before), after }];
    },
  };
}

export function removeLevelMark(id: Id): Command {
  return {
    label: 'removeLevelMark',
    run: (ctx) => {
      const before = ctx.floor.levelMarks[id];
      if (!before) throw notFound('Level mark', id);
      return [{ kind: 'levelMark', id, before: structuredClone(before), after: null }];
    },
  };
}

function checkText(t: TextNote): void {
  if (!t.text.trim()) throw bad([t.id], 'Text is empty');
  if (!finite(t.x, t.y, t.rotation) || !(t.size > 0) || !finite(t.size)) {
    throw bad([t.id], 'Text needs finite numbers and a positive size');
  }
}

export function addText(
  input: { x: number; y: number; text: string; size?: number; rotation?: number },
  id: Id = createId(),
): Created {
  return {
    label: 'addText',
    createdId: id,
    run: (ctx) => {
      assertFreeId(ctx, id);
      const after: TextNote = {
        id,
        x: input.x,
        y: input.y,
        text: input.text,
        size: input.size ?? DEFAULT_TEXT_SIZE,
        rotation: input.rotation ?? 0,
      };
      checkText(after);
      return [{ kind: 'text', id, before: null, after }];
    },
  };
}

export function updateText(id: Id, patch: Partial<Omit<TextNote, 'id'>>): Command {
  return {
    label: 'updateText',
    run: (ctx) => {
      const before = ctx.floor.texts[id];
      if (!before) throw notFound('Text', id);
      const after: TextNote = { ...structuredClone(before), ...patch, id };
      checkText(after);
      return [{ kind: 'text', id, before: structuredClone(before), after }];
    },
  };
}

export function removeText(id: Id): Command {
  return {
    label: 'removeText',
    run: (ctx) => {
      const before = ctx.floor.texts[id];
      if (!before) throw notFound('Text', id);
      return [{ kind: 'text', id, before: structuredClone(before), after: null }];
    },
  };
}

/** Sets the project north: degrees counter-clockwise from plan +y, kept in [0, 360). */
export function setNorth(deg: number): Command {
  return {
    label: 'setNorth',
    run: (ctx) => {
      if (!finite(deg)) throw bad([], 'North angle must be finite');
      const north = ((deg % 360) + 360) % 360;
      const before = structuredClone(ctx.project.meta);
      return [{ kind: 'meta', id: 'meta', before, after: { ...before, north } }];
    },
  };
}
