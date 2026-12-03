import { addText } from '../../core';
import type { PlanPointerEvent, Tool, ToolContext } from './Tool';

export interface TextToolOptions {
  /** The text to place, read at each click (the host's input); blank places nothing. */
  text: () => string;
  /** Text height in m (default 0.25). */
  size?: number;
  rotation?: number;
}

/** Places a text note per click at the snapped point (`addText`) and selects it. Alt disables snapping. */
export class TextTool implements Tool {
  private ctx: ToolContext | null = null;

  constructor(private readonly opts: TextToolOptions) {}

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
    const text = this.opts.text();
    if (!text.trim()) return true;
    const { point } = ctx.snapDraw(e.plan, undefined, (e.native as MouseEvent).altKey);
    const cmd = addText({
      x: point.x,
      y: point.y,
      text,
      ...(this.opts.size !== undefined ? { size: this.opts.size } : {}),
      ...(this.opts.rotation !== undefined ? { rotation: this.opts.rotation } : {}),
    });
    const res = ctx.doc.tryExecute(cmd);
    if (!res.ok) {
      ctx.plan.reportRejected(res.issues);
      return true;
    }
    ctx.plan.reportRejected([]);
    ctx.plan.select({ kind: 'text', id: cmd.createdId });
    return true;
  }

  onPointerMove(e: PlanPointerEvent): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const r = ctx.snapDraw(e.plan, undefined, (e.native as MouseEvent).altKey);
    ctx.showGuides(r.guides, r.marks);
  }
}
