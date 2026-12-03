import { addAxis, type GridAxis, type Id, type Vec2 } from '../../core';
import type { PlanPointerEvent, Tool, ToolContext } from './Tool';

/** The smallest positive number not yet used as an axis label. */
export function nextAxisNumber(axes: Readonly<Record<Id, GridAxis>>): string {
  const used = new Set(Object.values(axes).map((x) => x.label.trim()));
  let n = 1;
  while (used.has(String(n))) n++;
  return String(n);
}

/**
 * Draws an axis with two clicks (`addAxis`, one undo step), labelled with the next free number,
 * and selects it. Points snap like other drawing tools; Alt disables snapping, Escape drops
 * the first point.
 */
export class AxisTool implements Tool {
  private ctx: ToolContext | null = null;
  private start: Vec2 | null = null;

  activate(ctx: ToolContext): void {
    this.ctx = ctx;
    this.start = null;
  }

  deactivate(): void {
    this.ctx?.showGuides([]);
    this.ctx = null;
    this.start = null;
  }

  onPointerDown(e: PlanPointerEvent): boolean {
    const ctx = this.ctx;
    if (!ctx || e.native.button !== 0) return false;
    const { point } = ctx.snapDraw(
      e.plan,
      this.start ?? undefined,
      (e.native as MouseEvent).altKey,
    );
    if (!this.start) {
      this.start = { x: point.x, y: point.y };
      return true;
    }
    const cmd = addAxis(nextAxisNumber(ctx.doc.project.axes ?? {}), this.start, point);
    const res = ctx.doc.tryExecute(cmd);
    if (!res.ok) {
      ctx.plan.reportRejected(res.issues);
      return true;
    }
    this.start = null;
    ctx.showGuides([]);
    ctx.plan.reportRejected([]);
    ctx.plan.select({ kind: 'axis', id: cmd.createdId });
    return true;
  }

  onPointerMove(e: PlanPointerEvent): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const from = this.start ?? undefined;
    const r = ctx.snapDraw(e.plan, from, (e.native as MouseEvent).altKey);
    const marks = from
      ? [...(r.marks ?? []), { kind: 'ray' as const, at: r.point, from }]
      : r.marks;
    ctx.showGuides(r.guides, marks);
  }

  onKeyDown(e: KeyboardEvent): boolean {
    if (e.key !== 'Escape' || !this.start) return false;
    this.start = null;
    this.ctx?.showGuides([]);
    return true;
  }
}
