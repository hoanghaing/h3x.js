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
      return [{ kind: 'axis', id, before: null, after: { id, label, a: pt(a), b: pt(b) } }];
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
          after: { ...structuredClone(before), label },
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
