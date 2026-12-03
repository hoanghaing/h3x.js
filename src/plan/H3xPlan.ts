import type {
  AlignEdge,
  ChangeEvent,
  Clipboard,
  EntityChange,
  Floor,
  H3xDocument,
  Hinge,
  Id,
  Issue,
  ObjectSet,
  PresetResolver,
  RoofEdge,
  RoofGeometry,
  Transform,
  Vec2,
} from '../core';
import { isProjectLevel } from '../core/document/changes';
import { Emitter } from '../core/document/emitter';
import {
  isWarningIssue,
  resolveAssetUrl,
  removeAxis,
  removeDimension,
  removeImage,
  removeLevelMark,
  removeText,
  removeColumn,
  removeItem,
  removeNode,
  removeObjects,
  removeOpening,
  alignObjects,
  setLocked,
  arrayObjects,
  clipboardCenter,
  clipboardIsEmpty,
  copyObjects,
  pasteObjects,
  removeRoof,
  removeStair,
  removeWall,
  setOpeningDistance,
  setSite,
  setWallLength,
  stairRise,
  transformObjects,
} from '../core';
import { planRect, selectInRect } from './boxSelect';
import { pickAnchor } from './anchor';
import { computeJoins, type Joins } from '../shared/walls/joins';
import { PlanInput } from './input';
import { roofHandles } from './roofEdit';
import {
  hitTest,
  type HitScene,
  type HitTarget,
  type ItemEditHits,
  type OpeningEditHits,
} from './hit';
import { openingDistanceLabels, openingHandles, type OpeningShape } from './openings';
import { snapDraw, snapPoint, snapScalar, type SnapMark, type SnapResult } from './snap';
import type { Tool, ToolContext } from './tools/Tool';
import { SelectEditTool } from './tools/SelectEditTool';
import {
  NON_SCALING,
  gridPaths,
  rootTransform,
  setAttr,
  svgEl,
  type RenderContext,
} from './render';
import { screenSpaceTransform } from './svg';
import { dimensionChains, renderChains } from './chains';
import {
  createHatchPattern,
  hatchTransform,
  renderDecorations,
  type DecorationOptions,
} from './decorations';
import type { DimensionState } from './dimensions';
import {
  renderDropTarget,
  renderGhost,
  renderGuides,
  renderOpeningEdit,
  renderPreview,
  renderItemHandles,
  renderRoofHandles,
  syncDimensions,
  type PreviewState,
} from './overlay';
import { KINDS, LAYERS, entitiesOf, type LayerName, type PlanDom } from './kinds';
import { dirtyEntities, syncEntity, syncJoins } from './reconcile';
import { itemFootprint, wallOutline } from './shapes';
import { DEFAULT_CSS } from './style';
import { createUnderlayLayer, renderUnderlay } from './underlay';
import { DEFAULT_STAIR_LABELS, type StairLabels } from './stairs';
import type { PlanIssues, PlanKind, Rect, ScreenPoint, Selection } from './types';
import {
  DEFAULT_SCALE,
  MAX_SCALE,
  MIN_SCALE,
  fitBounds,
  planToScreen,
  screenToPlan,
  type View,
} from './view';

export interface H3xPlanOptions {
  /** Draw the background grid. Default true. */
  grid?: boolean;
  /** Snapping used by editing tools. Default `{ grid: 0.05, align: true }`. */
  snap?: { grid?: number; align?: boolean };
  /** Prefix of every class name the plan sets. Default 'h3x-plan'. */
  classPrefix?: string;
  /** Resolves item presets (footprints). Default `doc.presets`. */
  presets?: PresetResolver;
  /** Editing tool. Default `new SelectEditTool()`; `null` means no tool (the plan only pans and zooms). */
  tool?: Tool | null;
  /** Stair label texts (walking up on the stair's floor, down on the floor above). Default `{ up: 'UP', down: 'DN' }`. */
  stairLabels?: StairLabels;
}

/** A change touching more ids than this re-reconciles every entity. */
const FULL_RECONCILE_THRESHOLD = 50;
/** Default padding (px) of fitToContent. */
const FIT_PADDING_PX = 40;
/** fitToContent frames at least this many meters on each axis. */
const MIN_FIT_EXTENT = 1;

/** Alignment reach of tool snapping, in screen px. */
const ALIGN_RADIUS_PX = 8;

/** How long a rejected edit stays flashed. */
const REJECTED_FLASH_MS = 600;

export interface LengthEditRequest {
  wallId: Id;
  length: number;
  anchor: 'a' | 'b';
  /** Screen rect (px) of the wall's dimension label. */
  anchorRect: Rect;
}

/** Asks the host to edit one roof edge (an outline edge of an independent roof, or a follow roof's wall). */
export interface RoofEdgeRequest {
  roofId: Id;
  /**
   * Index of the edge in its ring. For follow roofs `wallId` is authoritative and `index` is
   * within the first body's outer ring (the ring the vertex handles cover).
   */
  index: number;
  /** Set when the edge belongs to a hole of the roof. */
  hole?: number;
  /** Set for follow roofs: the wall the edge stands on. */
  wallId?: Id;
  current: RoofEdge;
  /** Where the edge was clicked, in viewport pixels. */
  at: ScreenPoint;
}

/** Fired when a follow roof was turned independent by editing; `newIds` are roofs split off it. */
export interface RoofDetached {
  roofId: Id;
  newIds: Id[];
}

/** Asks the host for the length of the wall segment being drawn. */
export interface SegmentLengthRequest {
  /** Start of the segment. */
  from: Vec2;
  /** Unit direction of the current preview, or zero when the pointer has not moved yet. */
  direction: Vec2;
  /** Current length (0 when the segment starts). */
  length: number;
}

/** Asks the host for one clear distance of an opening; answer with `setOpeningDistance`. */
export interface OpeningDistanceRequest {
  openingId: Id;
  /** The jamb the distance is measured from. */
  end: Hinge;
  from: 'face';
  /** The current clear distance (m), unrounded. */
  distance: number;
  /** Centre of the clicked label, in viewport pixels. */
  at: ScreenPoint;
}

/** Asks the host to edit an opening (its type and parameters). */
export interface TextEditRequest {
  textId: Id;
  /** Where it was double-clicked, in viewport pixels. */
  at: ScreenPoint;
}

export interface OpeningEditRequest {
  openingId: Id;
  /** Where it was double-clicked, in viewport pixels. */
  at: ScreenPoint;
}

/** The floor a change is on; undefined for the (project-level) site. */
const floorOf = (c: EntityChange): Id | undefined =>
  isProjectLevel(c.kind) ? undefined : c.floorId;

const issueKey = (list: Issue[]): string =>
  list.map((i) => `${i.code}:${[...i.ids].join(',')}`).join('|');

/** An SVG 2D plan of an H3xDocument's floor, kept in sync as retained elements. */
export class H3xPlan {
  readonly svg: SVGSVGElement;
  readonly doc: H3xDocument;
  /** @internal Snapping options for editing tools. */
  readonly snapOptions: { grid: number; align: boolean };
  private readonly prefix: string;
  private readonly presets: PresetResolver | undefined;
  private readonly stairLabels: StairLabels;
  private _roofsVisible = true;
  private readonly root: SVGGElement;
  private readonly dom: PlanDom;
  private readonly grid: { major: SVGPathElement; minor: SVGPathElement } | undefined;
  /** Faded walls and columns of the floor below the active one. */
  private readonly underlay: SVGGElement;
  /** Which dimensions show; editing state is supplied here by later tools. */
  private readonly dimensionState: DimensionState = { selection: null, draggingNode: null };
  private chainLayer: SVGGElement | null = null;
  private readonly hatch: SVGPatternElement;
  private readonly decorations: SVGGElement;
  private northArrow = false;
  private scaleBar = false;
  private decorationInsets: DecorationOptions['insets'] = {};
  private _wallStyle: 'solid' | 'hatch' = 'solid';
  private joins: Joins = { corners: {}, junctions: {}, risers: {} };
  private _view: View;
  private readonly unsubscribe: () => void;
  private readonly unsubscribeActive: () => void;
  private readonly resizeObserver: ResizeObserver | undefined;
  private readonly onWindowResize = (): void => this.resize();
  private disposed = false;
  private readonly input: PlanInput;
  private _tool: Tool | null = null;
  private readonly toolContext: ToolContext;
  private _selection: Selection | null = null;
  /** The other members of a multiple selection (the primary one is `_selection`). */
  private _extra: Selection[] = [];
  private _clipboard: Clipboard | null = null;
  private standing: Issue[] = [];
  private rejected: Issue[] = [];
  private rejectedTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly selectionEmitter = new Emitter<Selection | null>();
  private readonly lengthEmitter = new Emitter<LengthEditRequest>();
  private readonly issuesEmitter = new Emitter<PlanIssues>();
  private readonly segmentEmitter = new Emitter<SegmentLengthRequest>();
  private readonly roofEdgeEmitter = new Emitter<RoofEdgeRequest>();
  private readonly roofDetachedEmitter = new Emitter<RoofDetached>();
  private readonly openingDistanceEmitter = new Emitter<OpeningDistanceRequest>();
  private readonly openingEditEmitter = new Emitter<OpeningEditRequest>();
  private readonly textEditEmitter = new Emitter<TextEditRequest>();
  /** Handles and distance labels of the selected opening, as last drawn. */
  private openingEdit: (OpeningEditHits & { distances: Record<Hinge, number> }) | null = null;
  private itemEdit: ItemEditHits | null = null;
  private preview: PreviewState | null = null;
  private dropTarget: Vec2 | null = null;

  constructor(
    private readonly container: HTMLElement,
    doc: H3xDocument,
    opts: H3xPlanOptions = {},
  ) {
    this.doc = doc;
    this.prefix = opts.classPrefix ?? 'h3x-plan';
    this.dom = {
      layers: {} as Record<LayerName, SVGGElement>,
      prefix: this.prefix,
      elements: Object.fromEntries(KINDS.map((k) => [k, new Map()])) as PlanDom['elements'],
      joins: new Map(),
      dimensions: new Map(),
      dimensionRects: new Map(),
      roofGeometry: new Map(),
      openingShapes: new Map(),
    };
    this.presets = opts.presets ?? doc.presets;
    this.stairLabels = { ...DEFAULT_STAIR_LABELS, ...opts.stairLabels };
    this.snapOptions = { grid: opts.snap?.grid ?? 0.05, align: opts.snap?.align ?? true };
    this._view = {
      cx: 0,
      cy: 0,
      scale: DEFAULT_SCALE,
      width: container.clientWidth,
      height: container.clientHeight,
    };

    this.svg = svgEl('svg', { class: this.prefix });
    this.svg.style.display = 'block';
    const style = svgEl('style');
    style.textContent = DEFAULT_CSS(this.prefix);
    this.root = svgEl('g');
    this.hatch = createHatchPattern(this.prefix);
    const defs = svgEl('defs');
    defs.append(this.hatch);
    this.decorations = svgEl('g', { class: `${this.prefix}-decorations` });
    this.svg.append(style, defs, this.root, this.decorations);
    for (const name of LAYERS) {
      const layer = svgEl('g', { class: `${this.prefix}-layer-${name}` });
      this.dom.layers[name] = layer;
      this.root.appendChild(layer);
    }
    if (opts.grid ?? true) {
      this.grid = {
        minor: svgEl('path', { class: `${this.prefix}-grid-minor`, ...NON_SCALING }),
        major: svgEl('path', { class: `${this.prefix}-grid-major`, ...NON_SCALING }),
      };
      this.dom.layers.grid.append(this.grid.minor, this.grid.major);
    }
    this.underlay = createUnderlayLayer(this.prefix);
    this.dom.layers.grid.after(this.underlay);

    this.standing = this.computeStanding();
    this.reconcileAll();
    this.refreshUnderlay();
    container.appendChild(this.svg);
    this.unsubscribe = doc.on('change', (e) => this.onChange(e));
    this.unsubscribeActive = doc.on('activefloor', () => this.onActiveFloor());

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(container);
    } else if (typeof window !== 'undefined') {
      window.addEventListener('resize', this.onWindowResize);
    }

    this.svg.setAttribute('tabindex', '0');
    this.toolContext = {
      plan: this,
      doc,
      hit: (s) => this.hitAt(s),
      snap: (p, exclude, disabled) => {
        if (disabled) return { point: p, guides: [] };
        const skip = new Set(exclude);
        const others = Object.values(doc.floor.nodes).filter((n) => !skip.has(n.id));
        return snapPoint(p, others, {
          grid: this.snapOptions.grid,
          align: this.snapOptions.align,
          alignRadius: ALIGN_RADIUS_PX / this._view.scale,
        });
      },
      snapDraw: (p, from, disabled, extra, o) => {
        if (disabled) return { point: p, guides: [], target: { kind: 'free' } };
        const radius = ALIGN_RADIUS_PX / this._view.scale;
        return snapDraw(p, doc.floor, {
          grid: this.snapOptions.grid,
          align: this.snapOptions.align,
          alignRadius: radius,
          reach: radius,
          ...(from ? { from } : {}),
          ...(extra ? { extra } : {}),
          ...(o?.structure === false ? { structure: false } : {}),
          ...(o?.exclude ? { exclude: o.exclude } : {}),
          ...(doc.project.site && o?.site !== false ? { site: doc.project.site.points } : {}),
          ...(doc.project.axes && o?.axes !== false
            ? {
                axes: Object.values(doc.project.axes).filter(
                  (x) => !Array.isArray(o?.axes) || !o.axes.includes(x.id),
                ),
              }
            : {}),
          ...(o?.ortho ? { ortho: true } : {}),
        });
      },
      showGuides: (g, marks) => this.showGuides(g, marks),
      showGhost: (g, invalid = false, guides = []) => {
        if (this.disposed) return;
        const ghost = g || guides.length > 0 ? { shape: g, invalid, guides } : null;
        renderGhost(this.dom.layers.overlay, this.prefix, ghost);
      },
      setDragging: (id) => {
        this.dimensionState.draggingNode = id;
        this.refreshDimensions();
      },
    };
    this.input = new PlanInput(this);
    this.setTool(opts.tool === undefined ? new SelectEditTool() : opts.tool);

    this.fitToContent();
  }

  /** The active tool, or null. */
  get tool(): Tool | null {
    return this._tool;
  }

  /** Swaps the editing tool; the old one is deactivated first. */
  setTool(tool: Tool | null): void {
    if (this.disposed) return;
    this._tool?.deactivate();
    this.input.cancelGesture();
    this._tool = tool;
    tool?.activate(this.toolContext);
  }

  /** @internal What is under a screen point. */
  hitAt(s: ScreenPoint): HitTarget {
    const scene: HitScene = {
      floor: this.doc.floor,
      view: this._view,
      corners: this.joins.corners,
      junctions: this.joins.junctions,
      dimensions: [...this.dom.dimensionRects].map(([wallId, rect]) => ({ wallId, rect })),
      presets: this.presets,
      site: this.doc.project.site,
      axes: this.doc.project.axes,
      stairRise: this.stairRise(),
      roofsVisible: this._roofsVisible,
      roofGeometry: this.dom.roofGeometry,
      openingShapes: this.dom.openingShapes,
      openingEdit: this.openingEdit,
      itemEdit: this.itemEdit,
      ...(this._selection?.kind === 'image' ? { selectedImage: this._selection.id } : {}),
    };
    return hitTest(scene, s);
  }

  private showGuides(guides: SnapResult['guides'], marks: readonly SnapMark[] = []): void {
    renderGuides(this.dom.layers.overlay, this._view, this.prefix, guides, marks);
  }

  /** @internal Draws a drawing tool's preview segments and label in the overlay; `null` clears. */
  showPreview(segments: Array<[Vec2, Vec2]> | null, label?: { at: Vec2; text: string }): void {
    if (this.disposed) return;
    this.preview = segments ? { segments, ...(label ? { label } : {}) } : null;
    renderPreview(this.dom.layers.overlay, this._view, this.prefix, this.preview);
  }

  /** @internal Marks where a dragged node would be dropped (join on drop); `null` clears. */
  showDropTarget(at: Vec2 | null): void {
    if (this.disposed) return;
    this.dropTarget = at ? { x: at.x, y: at.y } : null;
    renderDropTarget(this.dom.layers.overlay, this._view, this.prefix, this.dropTarget);
  }

  /** Shows or hides the roofs layer; hidden roofs are not hit. Default shown. */
  setRoofsVisible(visible: boolean): void {
    if (this.disposed) return;
    this._roofsVisible = visible;
    setAttr(this.dom.layers.roofs, 'display', visible ? 'inline' : 'none');
  }

  /** The current view (a copy). */
  get view(): View {
    return { ...this._view };
  }

  setView(v: Partial<Pick<View, 'cx' | 'cy' | 'scale'>>): void {
    const next = { ...this._view, ...v };
    next.scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, next.scale));
    this.applyView(next);
  }

  /** Frames every wall (or every node when there are no walls) with `paddingPx` around it. */
  fitToContent(paddingPx = FIT_PADDING_PX): void {
    const pts: Vec2[] = Object.values(this.joins.corners).flatMap(wallOutline);
    if (pts.length === 0) pts.push(...Object.values(this.doc.floor.nodes));
    if (pts.length === 0) {
      this.applyView(this._view);
      return;
    }
    const min = { x: Math.min(...pts.map((p) => p.x)), y: Math.min(...pts.map((p) => p.y)) };
    const max = { x: Math.max(...pts.map((p) => p.x)), y: Math.max(...pts.map((p) => p.y)) };
    for (const axis of ['x', 'y'] as const) {
      const grow = Math.max(0, MIN_FIT_EXTENT - (max[axis] - min[axis])) / 2;
      min[axis] -= grow;
      max[axis] += grow;
    }
    this.applyView(fitBounds(this._view, min, max, paddingPx));
  }

  planToScreen(p: Vec2): ScreenPoint {
    return planToScreen(this._view, p);
  }

  screenToPlan(s: ScreenPoint): Vec2 {
    return screenToPlan(this._view, s);
  }

  getElement(kind: PlanKind, id: Id): SVGGElement | undefined {
    return this.dom.elements[kind].get(id);
  }

  /** @internal Screen rects (px) of the visible dimension labels, keyed by wall id. */
  dimensionRects(): ReadonlyMap<Id, Rect> {
    return this.dom.dimensionRects;
  }

  get selection(): Selection | null {
    return this._selection;
  }

  /**
   * Every selected entity, the primary one (`selection`) first; empty when nothing is selected.
   * Shift / Ctrl + click and Shift + drag on empty space build a multiple selection.
   */
  get selectionSet(): Selection[] {
    return this._selection ? [this._selection, ...this._extra] : [];
  }

  /** Selects an entity; an unknown id selects nothing. Fires only when the selection changes. */
  select(sel: Selection | null): void {
    this.selectMany(sel ? [sel] : []);
  }

  /**
   * Selects these entities (the first is the primary one, `selection`); unknown ids and
   * duplicates are dropped. Fires `selectionchange` (with the primary one) only when the set
   * changes.
   */
  selectMany(list: readonly Selection[]): void {
    const seen = new Set<string>();
    const next: Selection[] = [];
    for (const s of list) {
      const key = `${s.kind}:${s.id}`;
      if (seen.has(key) || !this.dom.elements[s.kind].has(s.id)) continue;
      seen.add(key);
      next.push({ kind: s.kind, id: s.id });
    }
    const prev = this.selectionSet;
    const same =
      prev.length === next.length &&
      prev.every((p, i) => p.kind === next[i]!.kind && p.id === next[i]!.id);
    if (same) return;
    this._selection = next[0] ?? null;
    this._extra = next.slice(1);
    this.dimensionState.selection = next.length === 1 ? this._selection : null;
    this.refreshDimensions();
    this.refreshMarks();
    this.selectionEmitter.emit(this._selection);
  }

  /** Adds an entity to the selection, or removes it when it is already in it. */
  toggleSelection(sel: Selection): void {
    const set = this.selectionSet;
    const i = set.findIndex((s) => s.kind === sel.kind && s.id === sel.id);
    if (i >= 0) set.splice(i, 1);
    else set.push(sel);
    this.selectMany(set);
  }

  /**
   * Selects what the plan rectangle between corners `a` and `b` takes: 'inside' (default) the
   * walls, openings, columns, stairs, items, visible roofs, axes, dimensions, level marks, texts and
   * unlocked images wholly inside it, 'touching' those
   * with any part in it. `add` keeps the current selection. Returns how many entities it took.
   */
  selectInRect(
    a: Vec2,
    b: Vec2,
    opts: { mode?: 'inside' | 'touching'; add?: boolean } = {},
  ): number {
    const found = selectInRect(
      {
        floor: this.doc.floor as Floor,
        corners: this.joins.corners,
        presets: this.presets,
        stairRise: this.stairRise(),
        roofsVisible: this._roofsVisible,
        axes: this.doc.project.axes,
      },
      planRect(a, b),
      opts.mode ?? 'inside',
    );
    this.selectMany(opts.add ? [...this.selectionSet, ...found] : found);
    return found.length;
  }

  /** @internal The selection as an `ObjectSet` for group commands (the site is left out). */
  selectionObjects(): ObjectSet {
    const set: Record<string, Id[]> = {};
    const key: Partial<Record<PlanKind, keyof ObjectSet>> = {
      node: 'nodes',
      wall: 'walls',
      room: 'rooms',
      opening: 'openings',
      item: 'items',
      column: 'columns',
      stair: 'stairs',
      roof: 'roofs',
      axis: 'axes',
      dimension: 'dimensions',
      levelMark: 'levelMarks',
      text: 'texts',
      image: 'images',
    };
    for (const s of this.selectionSet) {
      const k = key[s.kind];
      if (k) (set[k] ??= []).push(s.id);
    }
    return set as ObjectSet;
  }

  /**
   * Moves, turns or mirrors the whole selection (`transformObjects`, one undo step). Returns false
   * when nothing is selected or the edit is rejected (reported as for any edit).
   */
  transformSelection(t: Transform): boolean {
    if (this.selectionSet.length === 0) return false;
    const res = this.doc.tryExecute(transformObjects(this.selectionObjects(), t));
    this.reportRejected(res.ok ? [] : res.issues);
    return res.ok;
  }

  /**
   * What `copySelection` copied last (plain data; null before any copy). An editor can set it, e.g.
   * from the system clipboard, and it survives floor switches, so copy, switch floor, paste works.
   */
  get clipboard(): Clipboard | null {
    return this._clipboard;
  }
  set clipboard(clip: Clipboard | null) {
    this._clipboard = clip ? structuredClone(clip) : null;
  }

  /** Copies the selection (`copyObjects`) to `clipboard`; null (clipboard unchanged) when nothing copyable is selected. */
  copySelection(): Clipboard | null {
    const clip = copyObjects(this.doc.floor, this.selectionObjects());
    if (clipboardIsEmpty(clip)) return null;
    this._clipboard = clip;
    return structuredClone(clip);
  }

  /**
   * Pastes `clipboard` on the active floor (`pasteObjects`, one undo step) and selects what it
   * created. `at` puts the clipboard's centre there (the move snaps to the grid); without it the
   * paste lands where it was copied (on another floor: right above / below). Returns false when
   * the clipboard is empty or the paste is rejected (flashed as for any edit).
   */
  paste(at?: Vec2): boolean {
    const clip = this._clipboard;
    const c = clip && clipboardCenter(clip);
    if (!clip || !c) return false;
    const grid = this.snapOptions.grid;
    const delta = at
      ? { x: snapScalar(at.x - c.x, grid), y: snapScalar(at.y - c.y, grid) }
      : { x: 0, y: 0 };
    const moved = delta.x !== 0 || delta.y !== 0;
    const cmd = pasteObjects(clip, moved ? { kind: 'translate', delta } : undefined);
    const res = this.doc.tryExecute(cmd);
    this.reportRejected(res.ok ? [] : res.issues);
    if (res.ok) this.selectObjects(cmd.created);
    return res.ok;
  }

  /** Copies the selection and pastes it `delta` away (default 1 m right and up); selects the copy. */
  duplicateSelection(delta: Vec2 = { x: 1, y: 1 }): boolean {
    const keep = this._clipboard;
    const clip = this.copySelection();
    this._clipboard = keep;
    const c = clip && clipboardCenter(clip);
    if (!clip || !c) return false;
    const cmd = pasteObjects(clip, { kind: 'translate', delta });
    const res = this.doc.tryExecute(cmd);
    this.reportRejected(res.ok ? [] : res.issues);
    if (res.ok) this.selectObjects(cmd.created);
    return res.ok;
  }

  /** `count` copies of the selection, the k-th k × `delta` away (`arrayObjects`, one undo step). */
  arraySelection(count: number, delta: Vec2): boolean {
    if (this.selectionSet.length === 0 || !(count >= 1)) return false;
    const res = this.doc.tryExecute(arrayObjects(this.selectionObjects(), count, delta));
    this.reportRejected(res.ok ? [] : res.issues);
    return res.ok;
  }

  /**
   * Locks or unlocks the selection (`setLocked`, one undo step): a locked object rejects every
   * edit until it is unlocked; it stays selectable and is drawn with the `<prefix>-locked` class.
   */
  lockSelection(locked: boolean): boolean {
    if (this.selectionSet.length === 0) return false;
    const res = this.doc.tryExecute(setLocked(this.selectionObjects(), locked));
    this.reportRejected(res.ok ? [] : res.issues);
    return res.ok;
  }

  /** Lines up the selection's columns, stairs, items and roofs on `edge` (`alignObjects`). */
  alignSelection(edge: AlignEdge): boolean {
    if (this.selectionSet.length < 2) return false;
    const res = this.doc.tryExecute(alignObjects(this.selectionObjects(), edge));
    this.reportRejected(res.ok ? [] : res.issues);
    return res.ok;
  }

  private selectObjects(set: ObjectSet): void {
    const kinds: Array<[keyof ObjectSet, PlanKind]> = [
      ['walls', 'wall'],
      ['openings', 'opening'],
      ['items', 'item'],
      ['columns', 'column'],
      ['stairs', 'stair'],
      ['roofs', 'roof'],
    ];
    this.selectMany(kinds.flatMap(([k, kind]) => (set[k] ?? []).map((id) => ({ kind, id }))));
  }

  /** The centre of the selection's bounding box in plan metres (null when nothing is selected). */
  selectionCenter(): Vec2 | null {
    const f = this.doc.floor;
    const pts: Vec2[] = [];
    for (const s of this.selectionSet) {
      if (s.kind === 'node' && f.nodes[s.id]) pts.push(f.nodes[s.id]!);
      else if (s.kind === 'wall') {
        const w = f.walls[s.id];
        for (const n of w ? [f.nodes[w.a], f.nodes[w.b]] : []) if (n) pts.push(n);
      } else if (s.kind === 'column' && f.columns[s.id]) pts.push(f.columns[s.id]!);
      else if (s.kind === 'stair' && f.stairs[s.id]) pts.push(f.stairs[s.id]!);
      else if (s.kind === 'item') {
        const it = f.items[s.id];
        if (it && it.mount !== 'wall') pts.push(it);
      } else if (s.kind === 'roof') pts.push(...(f.roofs[s.id]?.points ?? []));
    }
    if (pts.length === 0) return null;
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    return {
      x: (Math.min(...xs) + Math.max(...xs)) / 2,
      y: (Math.min(...ys) + Math.max(...ys)) / 2,
    };
  }

  /**
   * Deletes the selected node, wall, column, stair, roof, opening, item, site or axis (one undo step) and clears the
   * selection. Returns false when nothing deletable is selected or the edit is rejected (the
   * rejection is reported as for any edit). Tools call it for Delete / Backspace; editors can
   * call it from a button.
   */
  deleteSelection(): boolean {
    const sel = this._selection;
    if (!sel) return false;
    const cmd =
      this._extra.length > 0
        ? removeObjects(this.selectionObjects())
        : sel.kind === 'node'
          ? removeNode(sel.id)
          : sel.kind === 'wall'
            ? removeWall(sel.id)
            : sel.kind === 'column'
              ? removeColumn(sel.id)
              : sel.kind === 'stair'
                ? removeStair(sel.id)
                : sel.kind === 'roof'
                  ? removeRoof(sel.id)
                  : sel.kind === 'opening'
                    ? removeOpening(sel.id)
                    : sel.kind === 'item'
                      ? removeItem(sel.id)
                      : sel.kind === 'site'
                        ? setSite(null)
                        : sel.kind === 'axis'
                          ? removeAxis(sel.id)
                          : sel.kind === 'dimension'
                            ? removeDimension(sel.id)
                            : sel.kind === 'levelMark'
                              ? removeLevelMark(sel.id)
                              : sel.kind === 'text'
                                ? removeText(sel.id)
                                : sel.kind === 'image'
                                  ? removeImage(sel.id)
                                  : null;
    if (!cmd) return false;
    const res = this.doc.tryExecute(cmd);
    if (!res.ok) {
      this.reportRejected(res.issues);
      return false;
    }
    this.reportRejected([]);
    this.select(null);
    return true;
  }

  get issues(): PlanIssues {
    return { rejected: [...this.rejected], standing: [...this.standing] };
  }

  /** Flashes the entities of rejected edits for a moment; `[]` clears. */
  reportRejected(issues: Issue[]): void {
    if (this.disposed) return;
    clearTimeout(this.rejectedTimer);
    this.rejectedTimer = undefined;
    const before = this.rejected;
    this.rejected = [...issues];
    this.refreshMarks();
    if (issues.length > 0) {
      this.rejectedTimer = setTimeout(() => this.reportRejected([]), REJECTED_FLASH_MS);
    }
    if (before.length > 0 || issues.length > 0) this.issuesEmitter.emit(this.issues);
  }

  /** Sets a wall's length, keeping one end fixed; rejected edits are flashed. */
  setWallLength(
    wallId: Id,
    length: number,
    opts: { anchor?: 'a' | 'b' } = {},
  ): { ok: true } | { ok: false; issues: Issue[] } {
    const anchor = opts.anchor ?? pickAnchor(this.doc.floor, wallId);
    const res = this.doc.tryExecute(setWallLength(wallId, length, { anchor }));
    if (!res.ok) this.reportRejected(res.issues);
    return res;
  }

  /**
   * Sets the distance beside one jamb of an opening by moving it along its wall (see
   * `setOpeningDistance` in core; `from` defaults to 'face'); rejected edits are flashed.
   */
  setOpeningDistance(
    openingId: Id,
    opts: { end: Hinge; distance: number; from?: 'face' | 'axis' },
  ): { ok: true } | { ok: false; issues: Issue[] } {
    const res = this.doc.tryExecute(
      setOpeningDistance(openingId, {
        end: opts.end,
        distance: opts.distance,
        from: opts.from ?? 'face',
      }),
    );
    this.reportRejected(res.ok ? [] : res.issues);
    return res;
  }

  /** @internal Screen rects (px) of the selected opening's clear-distance labels. */
  openingDistanceRects(): Array<{ id: Id; end: Hinge; rect: Rect }> {
    const edit = this.openingEdit;
    return edit ? edit.labels.map((l) => ({ id: edit.id, ...l })) : [];
  }

  /** @internal Asks the host for a clear distance of the selected opening (used by tools). */
  emitOpeningDistanceRequest(openingId: Id, end: Hinge): void {
    const edit = this.openingEdit;
    const r = edit?.id === openingId ? edit.labels.find((l) => l.end === end)?.rect : undefined;
    if (!edit || !r) return;
    this.openingDistanceEmitter.emit({
      openingId,
      end,
      from: 'face',
      distance: edit.distances[end],
      at: { x: r.x + r.width / 2, y: r.y + r.height / 2 },
    });
  }

  /** @internal Asks the host to edit an opening (used by tools). */
  /** @internal Asks the host to edit a text note (the select tool calls it on a double-click). */
  emitTextEditRequest(textId: Id, at: ScreenPoint): void {
    if (!this.doc.floor.texts[textId]) return;
    this.textEditEmitter.emit({ textId, at: { x: at.x, y: at.y } });
  }

  emitOpeningEditRequest(openingId: Id, at: ScreenPoint): void {
    if (!this.doc.floor.openings[openingId]) return;
    this.openingEditEmitter.emit({ openingId, at: { x: at.x, y: at.y } });
  }

  on(type: 'selectionchange', fn: (s: Selection | null) => void): () => void;
  on(type: 'lengthEditRequest', fn: (e: LengthEditRequest) => void): () => void;
  on(type: 'issues', fn: (e: PlanIssues) => void): () => void;
  /** Fires when the user clicks an edge of the selected roof; answer with `setRoofEdge`. */
  on(type: 'roofEdgeRequest', fn: (e: RoofEdgeRequest) => void): () => void;
  /** Fires when dragging a vertex of a follow roof detached it from the walls. */
  on(type: 'roofdetached', fn: (e: RoofDetached) => void): () => void;
  /** Fires when a drawing tool starts a new segment; answer with `setPendingSegmentLength`. */
  on(type: 'segmentLengthRequest', fn: (e: SegmentLengthRequest) => void): () => void;
  /** Fires when the user clicks a clear distance of the selected opening; answer with `setOpeningDistance`. */
  on(type: 'openingDistanceRequest', fn: (e: OpeningDistanceRequest) => void): () => void;
  /** Fires when the user double-clicks an opening. */
  on(type: 'openingEditRequest', fn: (e: OpeningEditRequest) => void): () => void;
  /** Fires when the user double-clicks a text note; answer with `updateText`. */
  on(type: 'textEditRequest', fn: (e: TextEditRequest) => void): () => void;
  on(
    type:
      | 'selectionchange'
      | 'lengthEditRequest'
      | 'issues'
      | 'segmentLengthRequest'
      | 'roofEdgeRequest'
      | 'roofdetached'
      | 'openingDistanceRequest'
      | 'openingEditRequest'
      | 'textEditRequest',
    fn: ((s: Selection | null) => void) &
      ((e: OpeningDistanceRequest) => void) &
      ((e: OpeningEditRequest) => void) &
      ((e: TextEditRequest) => void) &
      ((e: LengthEditRequest) => void) &
      ((e: PlanIssues) => void) &
      ((e: SegmentLengthRequest) => void) &
      ((e: RoofEdgeRequest) => void) &
      ((e: RoofDetached) => void),
  ): () => void {
    if (type === 'openingDistanceRequest') return this.openingDistanceEmitter.on(fn);
    if (type === 'openingEditRequest') return this.openingEditEmitter.on(fn);
    if (type === 'textEditRequest') return this.textEditEmitter.on(fn);
    if (type === 'roofEdgeRequest') return this.roofEdgeEmitter.on(fn);
    if (type === 'roofdetached') return this.roofDetachedEmitter.on(fn);
    if (type === 'selectionchange') return this.selectionEmitter.on(fn);
    if (type === 'lengthEditRequest') return this.lengthEmitter.on(fn);
    if (type === 'segmentLengthRequest') return this.segmentEmitter.on(fn);
    return this.issuesEmitter.on(fn);
  }

  /**
   * Commits the segment the active drawing tool is drawing at `length` (meters), along the
   * current preview direction or, with `angle`, at that many degrees counter-clockwise from +x.
   * False when no segment is being drawn, `length` is not a finite positive number, `angle` is
   * not finite, or it was rejected.
   */
  setPendingSegmentLength(length: number, angle?: number): boolean {
    if (this.disposed) return false;
    return this._tool?.setPendingSegmentLength?.(length, angle) ?? false;
  }

  /** @internal Asks the host for a segment length (used by drawing tools). */
  emitSegmentLengthRequest(e: SegmentLengthRequest): void {
    this.segmentEmitter.emit(e);
  }

  /** @internal Asks the host to edit a roof edge (used by tools). */
  emitRoofEdgeRequest(e: RoofEdgeRequest): void {
    this.roofEdgeEmitter.emit(e);
  }

  /** @internal Tells the host a follow roof was detached (used by tools). */
  emitRoofDetached(e: RoofDetached): void {
    this.roofDetachedEmitter.emit(e);
  }

  /** @internal The shape cached when an opening was last drawn, if any. */
  cachedOpeningShape(id: Id): OpeningShape | undefined {
    return this.dom.openingShapes.get(id);
  }

  /** @internal The geometry cached when a roof was last drawn, if any. */
  cachedRoofGeometry(id: Id): RoofGeometry | undefined {
    return this.dom.roofGeometry.get(id);
  }

  /** @internal Asks the host to open a length editor for a wall (used by tools). */
  emitLengthEditRequest(wallId: Id, near?: Vec2): void {
    const wall = this.doc.floor.walls[wallId];
    const a = wall && this.doc.floor.nodes[wall.a];
    const b = wall && this.doc.floor.nodes[wall.b];
    if (!wall || !a || !b) return;
    const at = planToScreen(this._view, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    this.lengthEmitter.emit({
      wallId,
      length: Math.hypot(b.x - a.x, b.y - a.y),
      anchor: pickAnchor(this.doc.floor, wallId, near),
      anchorRect: this.dom.dimensionRects.get(wallId) ?? { x: at.x, y: at.y, width: 0, height: 0 },
    });
  }

  /** Idempotent: drops the document subscription, resize listeners and the SVG. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.input.dispose();
    this._tool?.deactivate();
    this._tool = null;
    this.unsubscribe();
    this.unsubscribeActive();
    clearTimeout(this.rejectedTimer);
    this.resizeObserver?.disconnect();
    if (typeof window !== 'undefined') window.removeEventListener('resize', this.onWindowResize);
    this.svg.remove();
  }

  // ---- view -------------------------------------------------------------

  private resize(): void {
    if (this.disposed) return;
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    if (width === this._view.width && height === this._view.height) return;
    this.applyView({ ...this._view, width, height });
  }

  private applyView(next: View): void {
    const scaleChanged = next.scale !== this._view.scale;
    this._view = next;
    setAttr(this.svg, 'width', String(next.width));
    setAttr(this.svg, 'height', String(next.height));
    setAttr(this.root, 'transform', rootTransform(next));
    if (this.grid) {
      const { major, minor } = gridPaths(next);
      setAttr(this.grid.major, 'd', major);
      setAttr(this.grid.minor, 'd', minor);
    }
    if (scaleChanged) {
      // Screen-space children (labels, handles) are counter-scaled.
      for (const kind of [
        'node',
        'room',
        'stair',
        'roof',
        'axis',
        'dimension',
        'levelMark',
      ] as const) {
        for (const id of this.dom.elements[kind].keys()) this.syncEntity(kind, id);
      }
      this.refreshUnderlay(); // stair labels below
    }
    this.refreshDimensions();
    this.refreshDecorations();
    this.refreshRoofHandles();
    this.refreshOpeningEdit();
    if (this.preview) renderPreview(this.dom.layers.overlay, next, this.prefix, this.preview);
    if (this.dropTarget)
      renderDropTarget(this.dom.layers.overlay, next, this.prefix, this.dropTarget);
  }

  // ---- document sync ----------------------------------------------------

  private onChange(e: ChangeEvent): void {
    if (this.disposed) return;
    this.refreshStanding(); // issues may depend on other floors (column support)
    const active = this.doc.activeFloorId;
    // The change removed the active floor: 'activefloor' follows and rebuilds.
    if (!this.doc.floorById(active)) return;
    const below = this.doc.floorBelow(active)?.id;
    const own = e.changes.filter((c) => isProjectLevel(c.kind) || floorOf(c) === active);
    if (e.changes.some((c) => c.kind === 'meta')) this.refreshDecorations();
    if (e.reason === 'execute') this.reportDetachedRoofs(e.changes);
    if (e.reason === 'load' || own.length > FULL_RECONCILE_THRESHOLD) {
      this.reconcileAll();
      this.refreshUnderlay();
      return;
    }
    const heights = e.changes.some((c) => c.kind === 'floor');
    if (heights || (below && e.changes.some((c) => floorOf(c) === below))) this.refreshUnderlay();
    // Storey heights set the rise of the active floor's stairs.
    if (heights) {
      for (const id of this.dom.elements.stair.keys()) this.syncEntity('stair', id);
      for (const id of this.dom.elements.roof.keys()) this.syncEntity('roof', id);
      // Level marks without a value show the floor elevation.
      for (const id of this.dom.elements.levelMark.keys()) this.syncEntity('levelMark', id);
    }
    // Nothing drawn per floor changed (e.g. only the project north): no joins to recompute.
    if (own.every((c) => c.kind === 'meta')) {
      this.refreshMarks();
      return;
    }
    this.joins = computeJoins(this.doc.floor);
    const dirty = dirtyEntities(this.doc.floor, own);
    // A preset or its files change how every item using it is drawn.
    if (own.some((c) => c.kind === 'preset' || c.kind === 'asset')) {
      for (const id of this.dom.elements.item.keys()) dirty.item.add(id);
    }
    for (const kind of KINDS) for (const id of dirty[kind]) this.syncEntity(kind, id);
    this.syncJoins();
    this.refreshDimensions();
    this.refreshMarks();
  }

  /** Fires 'roofdetached' for each follow roof an edit turned independent (by a drag or by itself). */
  private reportDetachedRoofs(changes: readonly EntityChange[]): void {
    const roofs = changes.filter((c) => c.kind === 'roof');
    const newIds = roofs.filter((c) => c.before === null && c.after !== null).map((c) => c.id);
    for (const c of roofs) {
      if (c.kind !== 'roof' || !c.before?.follow || !c.after || c.after.follow) continue;
      this.emitRoofDetached({ roofId: c.id, newIds: [...newIds] });
    }
  }

  /** Another floor became active: drop the selection and any gesture, then rebuild. */
  private onActiveFloor(): void {
    if (this.disposed) return;
    this.setTool(this._tool); // re-activating cancels the tool's gesture
    this.select(null);
    this.refreshStanding();
    this.reconcileAll();
    this.refreshUnderlay();
  }

  private refreshUnderlay(): void {
    const below = this.doc.floorBelow(this.doc.activeFloorId);
    const corners = below ? computeJoins(below).corners : {};
    const rise = below ? stairRise(below, this.doc.floorAbove(below.id)) : NaN;
    renderUnderlay(below, this.underlay, {
      view: this._view,
      corners,
      stairs: { rise, labels: this.stairLabels, prefix: this.prefix },
    });
  }

  private reconcileAll(): void {
    this.joins = computeJoins(this.doc.floor);
    const floor = this.doc.floor;
    for (const kind of KINDS) {
      const coll = entitiesOf(kind, floor, this.doc.project.site, this.doc.project.axes);
      for (const id of [...this.dom.elements[kind].keys()])
        if (!coll[id]) this.syncEntity(kind, id);
      for (const id of Object.keys(coll)) this.syncEntity(kind, id);
    }
    this.syncJoins();
    this.refreshDimensions();
    this.refreshMarks();
  }

  private computeStanding(): Issue[] {
    const placements = this.doc.validatePlacements();
    // Both checks report an opening that does not fit its wall; keep the placement one, which
    // also names the wall.
    const outOfWall = new Set(
      placements.filter((i) => i.code === 'opening-out-of-wall').map((i) => i.ids[0]),
    );
    const layout = this.doc
      .validateLayout()
      .filter((i) => i.code !== 'opening-out-of-wall' || !outOfWall.has(i.ids[0]));
    return [...layout, ...placements];
  }

  /** Recomputes standing problems and fires `issues` when their content changed. */
  private refreshStanding(): void {
    const before = issueKey(this.standing);
    this.standing = this.computeStanding();
    if (issueKey(this.standing) !== before) this.issuesEmitter.emit(this.issues);
  }

  /**
   * Toggles selected / invalid / warning / rejected classes on every entity element. An entity
   * named only by warnings (`isWarningIssue`) is marked as a warning, not as invalid.
   */
  private refreshMarks(): void {
    const blocking = this.standing.filter((i) => !isWarningIssue(i));
    const invalid = new Set(blocking.flatMap((i) => i.ids));
    const warned = new Set(this.standing.filter(isWarningIssue).flatMap((i) => i.ids));
    const rejected = new Set(this.rejected.flatMap((i) => i.ids));
    const set = this.selectionSet;
    if (set.some((s) => !this.dom.elements[s.kind].has(s.id))) {
      this.selectMany(set); // a selected entity was removed: drop it
      return;
    }
    const chosen = new Set(set.map((s) => `${s.kind}:${s.id}`));
    const floor = this.doc.floor;
    const lockable: Partial<Record<PlanKind, Readonly<Record<Id, { locked?: boolean }>>>> = {
      wall: floor.walls,
      opening: floor.openings,
      item: floor.items,
      column: floor.columns,
      stair: floor.stairs,
      roof: floor.roofs,
    };
    for (const kind of KINDS) {
      const coll = lockable[kind];
      for (const [id, g] of this.dom.elements[kind]) {
        g.classList.toggle(`${this.prefix}-selected`, chosen.has(`${kind}:${id}`));
        g.classList.toggle(`${this.prefix}-locked`, !!coll?.[id]?.locked);
        g.classList.toggle(`${this.prefix}-invalid`, invalid.has(id));
        g.classList.toggle(`${this.prefix}-warning`, warned.has(id) && !invalid.has(id));
        g.classList.toggle(`${this.prefix}-rejected`, rejected.has(id));
      }
    }
    this.refreshRoofHandles();
    this.refreshOpeningEdit();
    this.refreshItemHandles();
  }

  /** End handles of the selected item when its preset is resizable, in the overlay. */
  private refreshItemHandles(): void {
    const sel = this._selection;
    const floor = this.doc.floor;
    const it = sel?.kind === 'item' ? floor.items[sel.id] : undefined;
    const fp =
      it && this.presets?.(it.preset)?.resize ? itemFootprint(it, floor, this.presets) : undefined;
    const mid = (a: Vec2, b: Vec2): Vec2 => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    const handles = fp
      ? [
          { end: 'start' as const, at: mid(fp[0]!, fp[3]!) },
          { end: 'end' as const, at: mid(fp[1]!, fp[2]!) },
        ]
      : [];
    renderItemHandles(
      this.dom.layers.overlay,
      this._view,
      this.prefix,
      handles.map((h) => h.at),
    );
    this.itemEdit = it && handles.length > 0 ? { id: it.id, handles } : null;
  }

  /** Jamb handles and clear distances of the selected opening, in the overlay. */
  private refreshOpeningEdit(): void {
    const sel = this._selection;
    const floor = this.doc.floor;
    const o = sel?.kind === 'opening' ? floor.openings[sel.id] : undefined;
    const handles = o ? openingHandles(floor, o) : [];
    const labels = o && handles.length > 0 ? openingDistanceLabels(floor, o, this._view.scale) : [];
    const rects = renderOpeningEdit(
      this.dom.layers.overlay,
      this._view,
      this.prefix,
      o ? { handles, labels } : null,
    );
    const distances = { a: NaN, b: NaN };
    for (const l of labels) distances[l.end] = l.distance;
    this.openingEdit = o ? { id: o.id, handles, labels: rects, distances } : null;
  }

  /** Vertex handles of the selected roof, in the overlay. */
  private refreshRoofHandles(): void {
    const sel = this._selection;
    const roof = sel?.kind === 'roof' ? this.doc.floor.roofs[sel.id] : undefined;
    const points = roof ? roofHandles(roof, this.doc.floor).map((h) => h.at) : [];
    renderRoofHandles(this.dom.layers.overlay, this._view, this.prefix, points);
  }

  private syncEntity(kind: PlanKind, id: Id): void {
    syncEntity(kind, id, this.dom, this.renderContext());
  }

  private syncJoins(): void {
    syncJoins(this.joins, this.dom);
  }

  private renderContext(): RenderContext {
    return {
      floor: this.doc.floor,
      view: this._view,
      corners: this.joins.corners,
      presets: this.presets,
      assetUrl: (ref) => resolveAssetUrl(this.doc.project, ref),
      site: this.doc.project.site,
      axes: this.doc.project.axes,
      prefix: this.prefix,
      roofGeometry: this.dom.roofGeometry,
      openingShapes: this.dom.openingShapes,
      stairs: {
        rise: this.stairRise(),
        labels: this.stairLabels,
        prefix: this.prefix,
      },
    };
  }

  /** @internal Rise of the active floor's stairs to the floor above (NaN on the top floor). */
  stairRise(): number {
    return stairRise(this.doc.floor, this.doc.floorAbove(this.doc.activeFloorId));
  }

  private refreshDimensions(): void {
    syncDimensions(this.doc.floor, this._view, this.dimensionState, this.dom);
    if (!this.dimensionState.chains) {
      this.chainLayer?.remove();
      this.chainLayer = null;
      return;
    }
    if (!this.chainLayer) {
      this.chainLayer = svgEl('g', { class: `${this.prefix}-chains` });
      this.dom.layers.dimensions.appendChild(this.chainLayer);
    }
    const rows = dimensionChains(this.doc.floor, this.doc.project.axes ?? {}, this.joins.corners);
    renderChains(this.chainLayer, rows, this._view, this.prefix, {
      el: (tag, attrs) => svgEl(tag, attrs),
      textTransform: (p, angle) => screenSpaceTransform(this._view, p, angle),
    });
  }

  private refreshDecorations(): void {
    setAttr(this.hatch, 'patternTransform', hatchTransform(this._view));
    renderDecorations(
      this.decorations,
      this._view,
      {
        north: this.northArrow ? (this.doc.project.meta.north ?? 0) : null,
        scaleBar: this.scaleBar,
        insets: this.decorationInsets,
      },
      this.prefix,
    );
  }

  /** Shows or hides the north arrow (top right, turned by the project north). */
  setNorthArrow(on: boolean): void {
    if (this.disposed) return;
    this.northArrow = on;
    this.refreshDecorations();
  }

  /** Keeps the north arrow and scale bar this many pixels away from the edges a host covers. */
  setDecorationInsets(insets: {
    top?: number;
    right?: number;
    bottom?: number;
    left?: number;
  }): void {
    if (this.disposed) return;
    this.decorationInsets = { ...insets };
    this.refreshDecorations();
  }

  /** Shows or hides the scale bar (bottom left; its step follows the zoom). */
  setScaleBar(on: boolean): void {
    if (this.disposed) return;
    this.scaleBar = on;
    this.refreshDecorations();
  }

  get wallStyle(): 'solid' | 'hatch' {
    return this._wallStyle;
  }

  /** 'hatch' draws walls with a 45° hatch and columns solid dark; 'solid' (default) fills walls. */
  setWallStyle(style: 'solid' | 'hatch'): void {
    if (this.disposed) return;
    this._wallStyle = style;
    this.svg.classList.toggle(`${this.prefix}-hatch`, style === 'hatch');
    this.refreshDecorations();
  }

  /** Whether the exterior dimension chains (walls and openings, axes, overall) are drawn. */
  get dimensionChains(): boolean {
    return this.dimensionState.chains === true;
  }

  /**
   * Shows or hides the exterior dimension chains. While shown, the automatic length labels of
   * exterior walls are hidden; the label of a selected wall or node still shows for typing a length.
   */
  setDimensionChains(on: boolean): void {
    if (this.disposed) return;
    this.dimensionState.chains = on;
    this.refreshDimensions();
  }
}
