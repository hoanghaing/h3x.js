import type { Command, CommandContext } from '../document/changes';
import { MIN_WALL_LENGTH } from '../constants';
import { createId } from '../ids';
import type { GridAxis, Id, Project, Vec2 } from '../types';
import { fail, notFound } from './shared';

type Created = Command & { createdId: Id };

/** Throws `axis-label` unless `label` is non-empty and unique (case-insensitive) among the other axes. */
export function validateAxisLabel(project: Readonly<Project>, label: string, ignoreId?: Id): void {
  const key = label.trim().toLowerCase();
  if (!key) throw fail('axis-label', ignoreId ? [ignoreId] : [], 'Axis label is empty');
  const clash = Object.values(project.axes ?? {}).find(
    (x) => x.id !== ignoreId && x.label.trim().toLowerCase() === key,
  );
  if (clash) throw fail('axis-label', [clash.id], `Axis label "${label}" is already used`);
}

function checkLine(id: Id, a: Vec2, b: Vec2): void {
  const finite = [a.x, a.y, b.x, b.y].every(Number.isFinite);
  if (!finite || Math.hypot(b.x - a.x, b.y - a.y) < MIN_WALL_LENGTH) {
    throw fail('axis-invalid', [id], `Axis needs finite ends at least ${MIN_WALL_LENGTH} m apart`);
  }
}

const axisOf = (ctx: CommandContext, id: Id): GridAxis => {
  const x = ctx.project.axes?.[id];
  if (!x) throw notFound('Axis', id);
  return x;
};

const pt = (p: Vec2): Vec2 => ({ x: p.x, y: p.y });

/** Adds an axis line `a`-`b` labelled `label`. */
export function addAxis(label: string, a: Vec2, b: Vec2, id: Id = createId()): Created {
  return {
    label: 'addAxis',
    createdId: id,
    run: (ctx) => {
      if (ctx.project.axes?.[id]) throw fail('duplicate-id', [id], `Id ${id} is already used`);
      validateAxisLabel(ctx.project, label);
      checkLine(id, a, b);
      return [
        { kind: 'axis', id, before: null, after: { id, label: label.trim(), a: pt(a), b: pt(b) } },
      ];
    },
  };
}

/** Moves both ends of an axis. */
export function moveAxis(id: Id, a: Vec2, b: Vec2): Command {
  return {
    label: 'moveAxis',
    run: (ctx) => {
      const before = axisOf(ctx, id);
      checkLine(id, a, b);
      return [
        {
          kind: 'axis',
          id,
          before: structuredClone(before),
          after: { ...structuredClone(before), a: pt(a), b: pt(b) },
        },
      ];
    },
  };
}

export function renameAxis(id: Id, label: string): Command {
  return {
    label: 'renameAxis',
    run: (ctx) => {
      const before = axisOf(ctx, id);
      validateAxisLabel(ctx.project, label, id);
      return [
        {
          kind: 'axis',
          id,
          before: structuredClone(before),
          after: { ...structuredClone(before), label: label.trim() },
        },
      ];
    },
  };
}

export function removeAxis(id: Id): Command {
  return {
    label: 'removeAxis',
    run: (ctx) => [{ kind: 'axis', id, before: structuredClone(axisOf(ctx, id)), after: null }],
  };
}

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I, O

/** Letter label of the `i`-th lettered axis (0 -> A), skipping I and O, then AA, AB... */
export function axisLetter(i: number): string {
  let n = i;
  let s = '';
  do {
    s = LETTERS[n % LETTERS.length] + s;
    n = Math.floor(n / LETTERS.length) - 1;
  } while (n >= 0);
  return s;
}

export interface AxisGridOptions {
  origin: Vec2;
  /** Rotation in radians about `origin`; default 0. */
  angle?: number;
  /** Gaps between successive numbered axes (lines across x). */
  xSpacings: number[];
  /** Gaps between successive lettered axes (lines across y). */
  ySpacings: number[];
  /** How far each line runs past the outermost axes, default 1 m. */
  overhang?: number;
}

/**
 * Builds an orthogonal grid in one step: numbered axes 1, 2, 3... spaced along x and lettered axes A, B, C...
 * spaced along y (labels already in use are skipped), each overhanging the grid by `overhang`.
 */
export function createAxisGrid(o: AxisGridOptions): Command & { createdIds: Id[] } {
  const xs = o.xSpacings.length + 1;
  const ys = o.ySpacings.length + 1;
  const ids = Array.from({ length: xs + ys }, () => createId());
  return {
    label: 'createAxisGrid',
    createdIds: ids,
    run: (ctx) => {
      const gaps = [...o.xSpacings, ...o.ySpacings];
      const over = o.overhang ?? 1;
      if (
        gaps.length === 0 ||
        gaps.some((g) => !(g > 0) || !Number.isFinite(g)) ||
        !(over >= 0) ||
        !Number.isFinite(over) ||
        ![o.origin.x, o.origin.y, o.angle ?? 0].every(Number.isFinite)
      ) {
        throw fail('axis-invalid', [], 'Axis grid needs positive spacings');
      }
      const offsets = (g: number[]): number[] =>
        g.reduce((acc, d) => [...acc, acc.at(-1)! + d], [0]);
      const u = offsets(o.xSpacings);
      const v = offsets(o.ySpacings);
      const cos = Math.cos(o.angle ?? 0);
      const sin = Math.sin(o.angle ?? 0);
      const at = (x: number, y: number): Vec2 => ({
        x: o.origin.x + x * cos - y * sin,
        y: o.origin.y + x * sin + y * cos,
      });
      const used = new Set(
        Object.values(ctx.project.axes ?? {}).map((x) => x.label.trim().toLowerCase()),
      );
      const next = (make: (i: number) => string, from: number): [string, number] => {
        let i = from;
        while (used.has(make(i).toLowerCase())) i++;
        used.add(make(i).toLowerCase());
        return [make(i), i + 1];
      };
      const uMax = u.at(-1)!;
      const vMax = v.at(-1)!;
      const out: GridAxis[] = [];
      let n = 1;
      for (const x of u) {
        const [label, k] = next(String, n);
        n = k;
        out.push({ id: ids[out.length]!, label, a: at(x, -over), b: at(x, vMax + over) });
      }
      let l = 0;
      for (const y of v) {
        const [label, k] = next(axisLetter, l);
        l = k;
        out.push({ id: ids[out.length]!, label, a: at(-over, y), b: at(uMax + over, y) });
      }
      for (const x of out) {
        checkLine(x.id, x.a, x.b);
        if (ctx.project.axes?.[x.id])
          throw fail('duplicate-id', [x.id], `Id ${x.id} is already used`);
      }
      return out.map((after) => ({ kind: 'axis' as const, id: after.id, before: null, after }));
    },
  };
}
