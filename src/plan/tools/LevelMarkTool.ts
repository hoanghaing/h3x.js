import { addLevelMark } from '../../core';
import type { PlanPointerEvent, Tool, ToolContext } from './Tool';

export interface LevelMarkToolOptions {
  /** Level (m) the marks show; without it they show the floor elevation. */
  value?: number;
}

/** Places a level mark per click at the snapped point (`addLevelMark`) and selects it. Alt disables snapping. */
export class LevelMarkTool implements Tool {
  private ctx: ToolContext | null = null;

  constructor(private readonly opts: LevelMarkToolOptions = {}) {}

  activate(ctx: ToolContext): void {
    this.ctx = ctx;
  }

  deactivate(): void {
    this.ctx?.showGuides([]);
    this.ctx = null;
  }

  onPointerDown(e: PlanPointerEvent): boolean {
    const ctx = this.ctx;
    if (!ctx || e.native.button !== 0) return false;
    const { point } = ctx.snapDraw(e.plan, undefined, (e.native as MouseEvent).altKey);
    const cmd = addLevelMark({
      x: point.x,
      y: point.y,
      ...(this.opts.value !== undefined ? { value: this.opts.value } : {}),
    });
    const res = ctx.doc.tryExecute(cmd);
    if (!res.ok) {
      ctx.plan.reportRejected(res.issues);
      return true;
    }
    ctx.plan.reportRejected([]);
    ctx.plan.select({ kind: 'levelMark', id: cmd.createdId });
    return true;
  }

  onPointerMove(e: PlanPointerEvent): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const r = ctx.snapDraw(e.plan, undefined, (e.native as MouseEvent).altKey);
    ctx.showGuides(r.guides, r.marks);
  }
}
