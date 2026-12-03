import { addDimension, type DimEnd, type Vec2 } from '../../core';
import { dot, leftNormal, sub } from '../../core/geometry/vec';
import type { DrawSnapResult } from '../snap';
import { snapScalar } from '../snap';
import type { PlanPointerEvent, Tool, ToolContext } from './Tool';

/** A dimension end from a snap: anchored to the node or axis crossing it locked onto, else fixed. */
export function endFromSnap(r: DrawSnapResult): DimEnd {
  const { x, y } = r.point;
  if (r.target.kind === 'node') return { x, y, node: r.target.id };
  if (r.target.kind === 'axis-cross') return { x, y, axes: [r.target.ids[0], r.target.ids[1]] };
  return { x, y };
}

/**
 * Draws a manual dimension: click its first and second point, then click where its line goes
 * (`addDimension`, one undo step) and select it. A point snapped onto a wall node or an axis
 * crossing is anchored and follows it. Alt disables snapping; Escape steps back one point.
 */
export class DimensionTool implements Tool {
  private ctx: ToolContext | null = null;
  private a: DimEnd | null = null;
  private b: DimEnd | null = null;

  activate(ctx: ToolContext): void {
    this.ctx = ctx;
    this.a = this.b = null;
  }

  deactivate(): void {
    this.ctx?.showGuides([]);
    this.ctx = null;
    this.a = this.b = null;
  }

  private offsetAt(p: Vec2, free: boolean): number {
    const a = this.a!;
    const b = this.b!;
    const n = leftNormal(sub(b, a));
    const len = Math.hypot(n.x, n.y);
    const d = len === 0 ? 0 : dot(sub(p, a), n) / len;
    return free ? d : snapScalar(d, this.ctx!.plan.snapOptions.grid);
  }

  onPointerDown(e: PlanPointerEvent): boolean {
    const ctx = this.ctx;
    if (!ctx || e.native.button !== 0) return false;
    const free = (e.native as MouseEvent).altKey;
    if (!this.a || !this.b) {
      const r = ctx.snapDraw(e.plan, this.a ?? undefined, free);
      if (!this.a) this.a = endFromSnap(r);
      else this.b = endFromSnap(r);
      return true;
    }
    const cmd = addDimension(this.a, this.b, this.offsetAt(e.plan, free));
    const res = ctx.doc.tryExecute(cmd);
    if (!res.ok) {
      ctx.plan.reportRejected(res.issues);
      return true;
    }
    this.a = this.b = null;
    ctx.showGuides([]);
    ctx.plan.reportRejected([]);
    ctx.plan.select({ kind: 'dimension', id: cmd.createdId });
    return true;
  }

  onPointerMove(e: PlanPointerEvent): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const free = (e.native as MouseEvent).altKey;
    if (this.a && this.b) {
      const n = leftNormal(sub(this.b, this.a));
      const len = Math.hypot(n.x, n.y) || 1;
      const k = this.offsetAt(e.plan, free) / len;
      const from = { x: this.a.x + n.x * k, y: this.a.y + n.y * k };
      const at = { x: this.b.x + n.x * k, y: this.b.y + n.y * k };
      ctx.showGuides([], [{ kind: 'ray', at, from }]);
      return;
    }
    const r = ctx.snapDraw(e.plan, this.a ?? undefined, free);
    const marks = this.a
      ? [...(r.marks ?? []), { kind: 'ray' as const, at: r.point, from: this.a }]
      : r.marks;
    ctx.showGuides(r.guides, marks);
  }

  onKeyDown(e: KeyboardEvent): boolean {
    if (e.key !== 'Escape' || !this.a) return false;
    if (this.b) this.b = null;
    else this.a = null;
    this.ctx?.showGuides([]);
    return true;
  }
}
