import type { Id, Vec2 } from '../../core';
import { imageHit } from '../annotations';
import type { PlanPointerEvent, Tool, ToolContext } from './Tool';

/** Two points picked on a reference image and their distance in the plan as it is drawn now. */
export interface ImageMeasure {
  imageId: Id;
  p1: Vec2;
  p2: Vec2;
  measured: number;
}

export interface CalibrateImageToolOptions {
  /** Called with the two points; the host asks the real distance and runs `calibrateImage`. */
  onMeasure: (m: ImageMeasure) => void;
}

/**
 * Scale calibration of a reference image: click two points of a known distance on it (the topmost
 * image, locked or not, under the first click, else the selected image). Points snap like drawn points unless Alt is held.
 * Escape drops the first point.
 */
export class CalibrateImageTool implements Tool {
  private ctx: ToolContext | null = null;
  private first: { imageId: Id; p: Vec2 } | null = null;

  constructor(private readonly opts: CalibrateImageToolOptions) {}

  activate(ctx: ToolContext): void {
    this.ctx = ctx;
    this.first = null;
  }

  deactivate(): void {
    this.ctx?.showGuides([]);
    this.ctx = null;
    this.first = null;
  }

  private point(e: PlanPointerEvent): Vec2 {
    const r = this.ctx!.snapDraw(e.plan, this.first?.p, (e.native as MouseEvent).altKey);
    return { x: r.point.x, y: r.point.y };
  }

  onPointerDown(e: PlanPointerEvent): boolean {
    const ctx = this.ctx;
    if (!ctx || e.native.button !== 0) return false;
    const p = this.point(e);
    if (!this.first) {
      // The image under the clicked (not the snapped) point, else the selected image.
      const images = Object.values(ctx.doc.floor.images);
      const under = [...images].reverse().find((im) => imageHit(im, e.plan));
      const sel = ctx.plan.selection;
      const id =
        under?.id ?? (sel?.kind === 'image' && ctx.doc.floor.images[sel.id] ? sel.id : undefined);
      if (id) this.first = { imageId: id, p };
      return true;
    }
    const { imageId, p: p1 } = this.first;
    this.first = null;
    ctx.showGuides([]);
    const measured = Math.hypot(p.x - p1.x, p.y - p1.y);
    if (measured > 0) this.opts.onMeasure({ imageId, p1, p2: p, measured });
    return true;
  }

  onPointerMove(e: PlanPointerEvent): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const p = this.point(e);
    ctx.showGuides([], this.first ? [{ kind: 'ray', at: p, from: this.first.p }] : []);
  }

  onKeyDown(e: KeyboardEvent): boolean {
    if (e.key !== 'Escape' || !this.first) return false;
    this.first = null;
    this.ctx?.showGuides([]);
    return true;
  }
}
