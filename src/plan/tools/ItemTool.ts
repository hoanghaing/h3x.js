import {
  addItem,
  resolveAssetUrl,
  itemFootprint,
  type Floor,
  type Id,
  type Issue,
  type Item,
  type NewItem,
  type PresetInfo,
  type Vec2,
} from '../../core';
import { cross, dot, normalize, sub } from '../../core/geometry/vec';
import { wallUsableRange } from '../../core/validate/layout';
import { itemFrame, itemSymbolPaths } from '../items';
import { OPENING_REACH_PX as REACH_PX } from './openingEdit';
import type { PlanPointerEvent, Tool, ToolContext } from './Tool';

/** Side (m) of the square shown at the pointer when the preset cannot be placed there. */
const FALLBACK_SIZE = 0.3;
const QUARTER = Math.PI / 2;

export interface ItemToolOptions {
  /** Item preset to place, e.g. 'sofa-3s-01'. */
  preset: string;
  /** Floor / ceiling items: starting rotation in radians. Default 0. */
  rotation?: number;
  /** Wall items: height of the bottom above the floor. Default: the preset's, else 0. */
  elevation?: number;
}

interface Pointer {
  plan: Vec2;
  free: boolean;
}

/** What a click would add, with its outline and the issues that make it invalid. */
interface Candidate {
  input: NewItem;
  outline: Vec2[];
  issues: Issue[];
}

/**
 * Places furniture and fixtures from an item preset. Floor and ceiling items follow the snapped
 * pointer and Space turns them by 90°; wall items stand against the face of the nearest wall in
 * reach, on the pointer's side. A ghost with the item's symbol shows where it goes, red where it
 * may not; a click adds it (`addItem`, one undo step) and selects it, and the tool stays. Alt turns
 * snapping off; Esc clears the ghost.
 */
export class ItemTool implements Tool {
  private preset: string;
  private rotation: number;
  private elevation: number | undefined;
  private ctx: ToolContext | null = null;
  private pointer: Pointer | null = null;
  private candidate: Candidate | null = null;
  private shown = false;
  private unsubscribe: (() => void) | null = null;

  constructor(opts: ItemToolOptions) {
    this.preset = opts.preset;
    this.rotation = opts.rotation ?? 0;
    this.elevation = opts.elevation;
  }

  /** Changes what is placed; the ghost follows at once. */
  setOptions(opts: { preset?: string; rotation?: number; elevation?: number }): void {
    if (opts.preset !== undefined) this.preset = opts.preset;
    if (opts.rotation !== undefined) this.rotation = opts.rotation;
    if (opts.elevation !== undefined) this.elevation = opts.elevation;
    if (this.shown) this.redraw();
  }

  activate(ctx: ToolContext): void {
    this.ctx = ctx;
    this.unsubscribe = ctx.doc.on('change', () => {
      if (this.shown) this.redraw();
    });
  }

  deactivate(): void {
    this.clear();
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.ctx = null;
  }

  onPointerLeave(): void {
    this.hide();
  }

  onKeyUp(e: KeyboardEvent): void {
    if (e.key === 'Alt') this.setFree(false);
  }

  onPointerMove(e: PlanPointerEvent): void {
    if (!this.ctx) return;
    this.pointer = { plan: e.plan, free: (e.native as MouseEvent).altKey };
    this.redraw();
  }

  onPointerDown(e: PlanPointerEvent): boolean {
    const ctx = this.ctx;
    if (!ctx || e.native.button !== 0) return false;
    this.pointer = { plan: e.plan, free: (e.native as MouseEvent).altKey };
    const info = this.info();
    if (!info) {
      ctx.plan.reportRejected([notItemPreset(this.preset)]);
      return true;
    }
    const c = this.resolve(info);
    if (!c) {
      ctx.plan.reportRejected([noHost()]);
      return true;
    }
    if (c.issues.length > 0) {
      ctx.plan.reportRejected(c.issues);
      return true;
    }
    const cmd = addItem(c.input);
    const res = ctx.doc.tryExecute(cmd);
    if (!res.ok) {
      ctx.plan.reportRejected(res.issues);
      return true;
    }
    ctx.plan.reportRejected([]);
    ctx.plan.select({ kind: 'item', id: cmd.createdId });
    this.hide();
    return true;
  }

  onKeyDown(e: KeyboardEvent): boolean {
    if (!this.ctx || e.ctrlKey || e.metaKey) return false;
    if (e.key === 'Alt') {
      this.setFree(true);
      return false;
    }
    if (e.key === 'Escape') {
      if (!this.shown) return false;
      this.clear();
      return true;
    }
    if (e.key === ' ') {
      const info = this.info();
      if (!info || info.mount === 'wall') return false;
      this.rotation = (this.rotation + QUARTER) % (2 * Math.PI);
      if (this.pointer) this.redraw();
      return true;
    }
    return false;
  }

  /** The preset when it is an item preset. */
  private info(): PresetInfo | undefined {
    const info = this.ctx?.doc.presets(this.preset);
    return info && info.mount !== 'opening' ? info : undefined;
  }

  private setFree(free: boolean): void {
    if (!this.pointer || this.pointer.free === free) return;
    this.pointer = { ...this.pointer, free };
    if (this.shown) this.redraw();
  }

  private redraw(): void {
    const ctx = this.ctx;
    if (!ctx || !this.pointer) return;
    const info = this.info();
    const c = info ? this.resolve(info) : null;
    this.candidate = c;
    this.shown = true;
    if (!info || !c) {
      const fp = info?.footprint;
      const s = FALLBACK_SIZE / 2;
      const w = fp ? fp.w / 2 : s;
      const d = fp ? Math.max(fp.d, 0.02) / 2 : s;
      const { x, y } = this.pointer.plan;
      const outline = [
        { x: x - w, y: y - d },
        { x: x + w, y: y - d },
        { x: x + w, y: y + d },
        { x: x - w, y: y + d },
      ];
      ctx.showGhost({ outline }, true);
      return;
    }
    const { w, d } = itemFrame(c.outline);
    const href = resolveAssetUrl(ctx.doc.project, info.assets?.symbol);
    const fit = info.assets?.fit;
    ctx.showGhost(
      {
        outline: c.outline,
        symbol: itemSymbolPaths(info.symbol, w, d),
        ...(href !== undefined ? { image: { href, ...(fit ? { fit } : {}) } } : {}),
      },
      c.issues.length > 0,
    );
  }

  /** Where the preset goes for the last pointer, or null when a wall item has no wall in reach. */
  private resolve(info: PresetInfo): Candidate | null {
    const ctx = this.ctx!;
    const p = this.pointer!;
    let input: NewItem;
    if (info.mount === 'wall') {
      const host = nearestWall(ctx, p.plan, info.footprint.w);
      if (!host) return null;
      const offset = p.free ? host.offset : snapOffset(host, ctx.plan.snapOptions.grid);
      input = {
        mount: 'wall',
        preset: this.preset,
        wall: host.wall,
        side: host.side,
        offset: tidy(offset),
        elevation: this.elevation ?? info.elevation ?? 0,
      };
    } else {
      const { point } = ctx.snapDraw(p.plan, undefined, p.free);
      input = {
        mount: info.mount as 'floor' | 'ceiling',
        preset: this.preset,
        x: tidy(point.x),
        y: tidy(point.y),
        rotation: this.rotation,
      };
    }
    const outline = itemFootprint({ ...input, id: '' } as Item, ctx.doc.floor, ctx.doc.presets);
    if (!outline) return null;
    const issues = ctx.doc.preview(addItem(input));
    return { input, outline, issues };
  }

  private hide(): void {
    this.shown = false;
    this.candidate = null;
    this.ctx?.showGhost(null);
  }

  private clear(): void {
    this.hide();
    this.pointer = null;
  }
}

interface Host {
  wall: Id;
  side: 'left' | 'right';
  /** Centre offset from the wall's start, kept in the wall's usable range (`wallUsableRange`). */
  offset: number;
  /** Offset under the pointer, before it is kept in range. */
  raw: number;
  lo: number;
  hi: number;
}

/** The wall whose face is nearest `p` within reach, the side `p` is on and the offset there. */
function nearestWall(ctx: ToolContext, p: Vec2, width: number): Host | null {
  const floor = ctx.doc.floor;
  const reach = REACH_PX / ctx.plan.view.scale;
  let best: (Host & { gap: number }) | null = null;
  for (const wall of Object.values(floor.walls)) {
    const a = floor.nodes[wall.a];
    const b = floor.nodes[wall.b];
    if (!a || !b) continue;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 1e-9) continue;
    const dir = normalize(sub(b, a));
    const t = dot(sub(p, a), dir);
    if (t < 0 || t > len) continue;
    const across = cross(dir, sub(p, a));
    const gap = Math.abs(across) - wall.thickness / 2;
    if (gap > reach || (best && gap >= best.gap)) continue;
    const range = wallUsableRange(floor as Floor, wall.id, { width });
    const fits = range.hi >= range.lo;
    const lo = fits ? range.lo : len / 2;
    const hi = fits ? range.hi : len / 2;
    best = {
      wall: wall.id,
      side: across >= 0 ? 'left' : 'right',
      offset: Math.min(Math.max(t, lo), hi),
      raw: t,
      lo,
      hi,
      gap,
    };
  }
  return best;
}

/** The offset on the grid, kept in the wall's usable range. */
function snapOffset(host: Host, grid: number): number {
  if (!(grid > 0)) return host.offset;
  const snapped = Math.round(host.raw / grid) * grid;
  return Math.min(Math.max(snapped, host.lo), host.hi);
}

/** Rounded to 0.1 mm, so placed values read cleanly. */
function tidy(v: number): number {
  return Math.round(v * 10000) / 10000;
}

function noHost(): Issue {
  return { code: 'placement-no-host', ids: [], message: 'No wall is near enough to hold the item' };
}

function notItemPreset(preset: string): Issue {
  return { code: 'unknown-preset', ids: [], message: `Preset ${preset} is not an item preset` };
}
