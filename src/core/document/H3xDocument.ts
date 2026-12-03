import { DEFAULT_SLAB_THICKNESS, FORMAT_VERSION } from '../constants';
import { normalizeFloors } from '../floors/stack';
import { H3xValidationError } from '../errors';
import { normalizeRoomOrientation } from '../rooms/normalize';
import { layoutValidator, validateLayout } from '../validate/layout';
import { lockValidator } from '../commands/lock';
import { validateColumnSupport } from '../validate/floors';
import { validateStairs } from '../validate/stairs';
import { validateStairParams } from '../commands/stairs';
import { validateRoofParams } from '../commands/roofs';
import { checkRefs } from '../validate/refs';
import { placementValidator, validatePlacements } from '../validate/placement';
import { createPresetResolver } from '../openings/presets';
import { normalizeOpening, type RawOpening } from '../openings/normalize';
import { validateOpeningParams } from '../openings/params';
import type {
  Floor,
  Id,
  Issue,
  PresetInfo,
  PresetResolver,
  Project,
  ProjectPreset,
} from '../types';
import { projectFromXML } from '../xml/parse';
import { projectToXML } from '../xml/serialize';
import { applyChanges, isProjectLevel, mergeChanges, swapChange } from './changes';
import { followDimensions } from '../dimensions/follow';
import type { Command, CommandContext, EntityChange } from './changes';
import { Emitter } from './emitter';
import { History, deepEqual } from './history';

export type { Command, CommandContext, EntityChange } from './changes';

export interface ChangeEvent {
  reason: 'execute' | 'undo' | 'redo' | 'load' | 'cancel';
  /** Deep-cloned snapshots. For undo, entries are inverted so `after` is always the new state. */
  changes: EntityChange[];
}
export interface ActiveFloorEvent {
  floorId: Id;
  previous: Id;
}
export type Validator = (doc: H3xDocument, changes: EntityChange[]) => Issue[];
export interface ExecuteOptions {
  /** Commands sharing a key form one undo step until the group is closed. */
  coalesceKey?: string;
  /**
   * With `coalesceKey`: run the command on the state from before the open group of that key and
   * replace the group with the result, so a drag depends on where it is, not on the path it took.
   * A rejected command leaves the group as it was.
   */
  restart?: boolean;
}

const invert = (changes: EntityChange[]): EntityChange[] =>
  changes.slice().reverse().map(swapChange);

function hasNonFinite(v: unknown): boolean {
  if (typeof v === 'number') return !Number.isFinite(v);
  if (typeof v !== 'object' || v === null) return false;
  return Object.values(v).some(hasNonFinite);
}

/** Blocking 'invalid-number' issues for changes whose new state holds NaN / Infinity. */
function numberIssues(changes: EntityChange[]): Issue[] {
  return changes
    .filter((c) => c.after !== null && hasNonFinite(c.after))
    .map((c) => ({
      code: 'invalid-number',
      ids: [c.id],
      message: `${c.kind} ${c.id} has a value that is not a finite number`,
    }));
}

export class H3xDocument {
  readonly presets: PresetResolver;
  private readonly _project: Project;
  private readonly history = new History();
  private readonly emitter = new Emitter<ChangeEvent>();
  private readonly activeEmitter = new Emitter<ActiveFloorEvent>();
  private readonly validators: Validator[] = [];
  private _activeFloorId: Id;

  private constructor(project: Project, presets?: PresetResolver) {
    normalizeFloors(project);
    this._project = project;
    // normalizeFloors guarantees a level-0 floor.
    this._activeFloorId = (project.floors.find((f) => f.level === 0) ?? project.floors[0]!).id;
    // Project presets are read live, so undo, redo and loading apply at once.
    this.presets = createPresetResolver((id) => {
      const host = presets?.(id);
      if (host) return host;
      const own = Object.hasOwn(this._project.presets ?? {}, id)
        ? this._project.presets![id]
        : undefined;
      if (!own) return undefined;
      const info: Partial<ProjectPreset> = structuredClone(own);
      delete info.id;
      delete info.name;
      return info as PresetInfo;
    });
    this.validators.push(lockValidator, layoutValidator, placementValidator);
  }

  static create(opts: { name?: string; presets?: PresetResolver } = {}): H3xDocument {
    const floor: Floor = {
      id: 'f1',
      level: 0,
      elevation: 0,
      wallHeight: 3.2,
      slabThickness: DEFAULT_SLAB_THICKNESS,
      nodes: {},
      walls: {},
      openings: {},
      rooms: {},
      items: {},
      columns: {},
      stairs: {},
      roofs: {},
      dimensions: {},
      levelMarks: {},
      texts: {},
      images: {},
    };
    return new H3xDocument(
      {
        version: FORMAT_VERSION,
        unit: 'm',
        meta: { name: opts.name ?? '', created: new Date().toISOString() },
        floors: [floor],
      },
      opts.presets,
    );
  }

  static fromXML(xml: string, opts: { presets?: PresetResolver } = {}): H3xDocument {
    return new H3xDocument(projectFromXML(xml), opts.presets);
  }

  /**
   * Throws H3xValidationError 'no-floor' for an empty floor list, 'duplicate-id' for
   * repeated floor ids, 'invalid-floor-dimension' for a non-finite or non-positive
   * slabThickness (a missing one defaults to 0.15), 'invalid-stair' for a stair failing
   * validateStairParams, 'invalid-roof' for a roof failing validateRoofParams and 'bad-reference' for dangling wall / node references. Levels and
   * elevations are normalised as in fromXML.
   */
  static fromProject(p: Project, opts: { presets?: PresetResolver } = {}): H3xDocument {
    if (p.floors.length === 0) {
      throw new H3xValidationError([
        { code: 'no-floor', ids: [], message: 'Project has no floor' },
      ]);
    }
    const project = structuredClone(p);
    const ids = new Set<Id>();
    for (const f of project.floors) {
      if (ids.has(f.id)) {
        throw new H3xValidationError([
          { code: 'duplicate-id', ids: [f.id], message: `Duplicate floor id ${f.id}` },
        ]);
      }
      ids.add(f.id);
    }
    for (const f of project.floors) {
      // Floors from before columns existed (M3) have no `columns` map.
      (f as { columns?: Floor['columns'] }).columns ??= {};
      (f as { stairs?: Floor['stairs'] }).stairs ??= {};
      const stairIssues = Object.values(f.stairs).flatMap(validateStairParams);
      if (stairIssues.length > 0) throw new H3xValidationError(stairIssues);
      (f as { roofs?: Floor['roofs'] }).roofs ??= {};
      (f as { dimensions?: Floor['dimensions'] }).dimensions ??= {};
      (f as { levelMarks?: Floor['levelMarks'] }).levelMarks ??= {};
      (f as { texts?: Floor['texts'] }).texts ??= {};
      (f as { images?: Floor['images'] }).images ??= {};
      for (const d of Object.values(f.dimensions)) {
        if (![d.a.x, d.a.y, d.b.x, d.b.y, d.offset].every(Number.isFinite)) {
          throw new H3xValidationError([
            {
              code: 'dimension-invalid',
              ids: [d.id],
              message: `Dimension ${d.id} needs finite numbers`,
            },
          ]);
        }
        // Anchors naming a node or axis that does not exist are dropped (the point stays).
        for (const k of ['a', 'b'] as const) {
          const e = d[k];
          const lost =
            (e.node !== undefined && !f.nodes[e.node]) ||
            (e.axes && !(project.axes?.[e.axes[0]] && project.axes[e.axes[1]]));
          if (lost) d[k] = { x: e.x, y: e.y };
        }
      }
      const roofIssues = Object.values(f.roofs).flatMap(validateRoofParams);
      if (roofIssues.length > 0) throw new H3xValidationError(roofIssues);
      for (const [id, o] of Object.entries(f.openings)) {
        f.openings[id] = normalizeOpening(o as RawOpening);
      }
      const paramIssues = Object.values(f.openings).flatMap(validateOpeningParams);
      if (paramIssues.length > 0) throw new H3xValidationError(paramIssues);
      const badWidths = Object.values(f.openings).filter((o) => !(o.width > 0));
      if (badWidths.length > 0) {
        throw new H3xValidationError(
          badWidths.map((o) => ({
            code: 'invalid-opening',
            ids: [o.id],
            message: `Opening ${o.id} width must be above 0`,
          })),
        );
      }
      (f as { slabThickness?: number }).slabThickness ??= DEFAULT_SLAB_THICKNESS;
      if (!Number.isFinite(f.slabThickness) || f.slabThickness <= 0) {
        throw new H3xValidationError([
          {
            code: 'invalid-floor-dimension',
            ids: [f.id],
            message: `Floor ${f.id} slabThickness must be a positive number`,
          },
        ]);
      }
      const bad = checkRefs(f);
      if (bad.length > 0) {
        throw new H3xValidationError(
          bad.map((r) => ({ code: 'bad-reference', ids: [r.id, r.target], message: r.message })),
        );
      }
      normalizeRoomOrientation(f);
    }
    return new H3xDocument(project, opts.presets);
  }

  /** Live internal object. Callers must not mutate it. */
  get project(): Readonly<Project> {
    return this._project;
  }

  /**
   * Live internal active floor. Commands and validators operate on it.
   * Callers must not mutate it.
   */
  get floor(): Readonly<Floor> {
    // The fallback only shows between applying a change that removes the active floor
    // and moving the active floor (validators are skipped in that window).
    return this.floorById(this._activeFloorId) ?? this._project.floors[0]!;
  }

  /** Id of the floor commands, validators and `floor` work on. Default: level 0. */
  get activeFloorId(): Id {
    return this._activeFloorId;
  }

  /**
   * Not undoable and not saved. Throws H3xValidationError 'unknown-floor' for a
   * bad id; a no-op for the current floor. Closes any open coalesced gesture.
   */
  setActiveFloor(id: Id): void {
    if (!this.floorById(id)) {
      throw new H3xValidationError([
        { code: 'unknown-floor', ids: [id], message: `No floor with id ${id}` },
      ]);
    }
    if (id === this._activeFloorId) return;
    const previous = this._activeFloorId;
    this.endCoalesce();
    this._activeFloorId = id;
    this.activeEmitter.emit({ floorId: id, previous });
  }

  /** Live internal floor. Callers must not mutate it. */
  floorById(id: Id): Readonly<Floor> | undefined {
    return this._project.floors.find((f) => f.id === id);
  }

  /** The floor one level below `id`, if any. */
  floorBelow(id: Id): Readonly<Floor> | undefined {
    const i = this._project.floors.findIndex((f) => f.id === id);
    return i > 0 ? this._project.floors[i - 1] : undefined;
  }

  /** The floor one level above `id`, if any. */
  floorAbove(id: Id): Readonly<Floor> | undefined {
    const i = this._project.floors.findIndex((f) => f.id === id);
    return i >= 0 ? this._project.floors[i + 1] : undefined;
  }

  private ctx(): CommandContext {
    const site = this._project.site;
    return {
      floor: this.floor,
      floorId: this._activeFloorId,
      project: this._project,
      ...(site ? { site } : {}),
      presets: this.presets,
    };
  }

  toXML(opts: { pretty?: boolean } = {}): string {
    return projectToXML(this._project, opts);
  }

  /** All layout issues, including non-blocking ones. */
  validateLayout(): Issue[] {
    return [
      ...validateLayout(this.floor as Floor, this._project.site),
      ...validateColumnSupport(
        this.floor as Floor,
        this.floorBelow(this.floor.id) as Floor | undefined,
      ),
      ...validateStairs(this.floor as Floor, this.floorAbove(this.floor.id) as Floor | undefined),
    ];
  }

  /** All placement issues for openings and items, including pre-existing ones and warnings. */
  validatePlacements(): Issue[] {
    return validatePlacements(
      this.floor as Floor,
      this.presets,
      this.floorAbove(this.floor.id) as Floor | undefined,
    );
  }

  addValidator(v: Validator): void {
    this.validators.push(v);
  }

  on(type: 'change', fn: (e: ChangeEvent) => void): () => void;
  on(type: 'activefloor', fn: (e: ActiveFloorEvent) => void): () => void;
  on(
    type: 'change' | 'activefloor',
    fn: ((e: ChangeEvent) => void) | ((e: ActiveFloorEvent) => void),
  ): () => void {
    if (type === 'activefloor') return this.activeEmitter.on(fn as (e: ActiveFloorEvent) => void);
    return this.emitter.on(fn as (e: ChangeEvent) => void);
  }

  /**
   * Emit the change event for changes already applied, then, if the active floor
   * `previous` no longer exists, move it to the floor that was below it (`level`
   * is its level before the apply), else the lowest floor, and emit
   * 'activefloor'. A change-listener error is rethrown after that.
   */
  private emitChange(event: ChangeEvent, previous: Id, level: number): void {
    let failed = false;
    let error: unknown;
    try {
      this.emitter.emit(event);
    } catch (err) {
      failed = true;
      error = err;
    }
    if (!this.floorById(previous)) {
      const floors = this._project.floors;
      const next = floors.filter((f) => f.level < level).pop() ?? floors[0]!;
      this._activeFloorId = next.id;
      try {
        this.activeEmitter.emit({ floorId: next.id, previous });
      } catch (err) {
        // The first failure wins: an 'activefloor' listener must not hide a 'change' one.
        if (!failed) {
          failed = true;
          error = err;
        }
      }
    }
    if (failed) throw error;
  }

  /** Apply history changes (undo / redo / cancel) and emit. */
  private replay(
    changes: EntityChange[],
    dir: 'forward' | 'backward',
    reason: ChangeEvent['reason'],
  ): void {
    const previous = this._activeFloorId;
    const level = this.floor.level;
    applyChanges(this._project, changes, dir);
    const emitted = dir === 'forward' ? changes : invert(changes);
    this.emitChange({ reason, changes: structuredClone(emitted) }, previous, level);
  }

  /** Fills in the active floor id on changes that have none ('site' never gets one). */
  private stamp(changes: EntityChange[]): EntityChange[] {
    for (const c of changes) {
      if (c.kind === 'floor') c.floorId = c.id;
      else if (!isProjectLevel(c.kind) && c.floorId === undefined) c.floorId = this._activeFloorId;
    }
    return changes;
  }

  /**
   * Validators see only active-floor and site changes, and are skipped when there are none
   * or when the change removed the active floor (`floor` would fall back to another one).
   */
  private validate(changes: EntityChange[]): Issue[] {
    if (!this.floorById(this._activeFloorId)) return [];
    const own = changes.filter((c) => isProjectLevel(c.kind) || c.floorId === this._activeFloorId);
    if (own.length === 0) return [];
    return this.validators.flatMap((v) => v(this, own));
  }

  get canUndo(): boolean {
    return this.history.canUndo;
  }
  get canRedo(): boolean {
    return this.history.canRedo;
  }

  endCoalesce(): void {
    this.history.seal();
  }

  /**
   * Revert the open coalesced gesture `key` as if it never happened: no undo entry
   * and the redo stack from before it is restored. Returns false (nothing changes,
   * nothing emitted) if the group is closed, has another key, or netted out to nothing.
   */
  cancelCoalesce(key: string): boolean {
    const changes = this.history.cancel(key);
    if (!changes) return false;
    this.replay(changes, 'backward', 'cancel');
    return true;
  }

  /**
   * Stamp, apply and validate; reverts on any issue or validator error.
   * `level` is the active floor's level before the apply.
   */
  private attempt(cmd: Command): { changes: EntityChange[]; issues: Issue[]; level: number } {
    const level = this.floor.level;
    const own = this.stamp(structuredClone(cmd.run(this.ctx())));
    const bad = numberIssues(own);
    if (bad.length > 0) return { changes: own, issues: bad, level };
    applyChanges(this._project, own, 'forward');
    // Anchored dimension ends follow moved / removed nodes and axes in the same step.
    const follow = followDimensions(this._project, own);
    applyChanges(this._project, follow, 'forward');
    const changes = [...own, ...follow];
    let issues: Issue[];
    try {
      issues = this.validate(changes);
    } catch (err) {
      applyChanges(this._project, changes, 'backward');
      throw err;
    }
    if (issues.length > 0) applyChanges(this._project, changes, 'backward');
    return { changes, issues, level };
  }

  /** `attempt`, from the start of the open group when `restart` asks; changes are from the state shown before. */
  private attemptFrom(cmd: Command, opts: ExecuteOptions): ReturnType<H3xDocument['attempt']> {
    const key = opts.restart ? opts.coalesceKey : undefined;
    const open = key === undefined ? undefined : this.history.open(key);
    if (!open) return this.attempt(cmd);
    applyChanges(this._project, open, 'backward');
    let done = false;
    try {
      const r = this.attempt(cmd);
      if (r.issues.length > 0) return r;
      done = true;
      const delta = mergeChanges(invert(open), r.changes);
      return { ...r, changes: delta.filter((c) => !deepEqual(c.before, c.after)) };
    } finally {
      if (!done) applyChanges(this._project, open, 'forward');
    }
  }

  /**
   * Push to history, then emit. A throwing listener does not undo the commit.
   * A no-op (no changes, or every change has before deep-equal to after) leaves
   * history (including its coalescing/seal state) untouched and emits nothing.
   */
  private commit(changes: EntityChange[], level: number, key?: string): void {
    if (changes.every((c) => deepEqual(c.before, c.after))) return;
    this.history.push(changes, key);
    const event: ChangeEvent = { reason: 'execute', changes: structuredClone(changes) };
    this.emitChange(event, this._activeFloorId, level);
  }

  /**
   * Throws H3xValidationError (state unchanged) on rejection. Listener errors are
   * rethrown after all listeners ran; the change is already committed by then.
   */
  execute(cmd: Command, opts: ExecuteOptions = {}): void {
    const { changes, issues, level } = this.attemptFrom(cmd, opts);
    if (issues.length > 0) throw new H3xValidationError(issues);
    this.commit(changes, level, opts.coalesceKey);
  }

  /** Like execute but returns issues instead of throwing. Listener errors still propagate after the commit. */
  tryExecute(
    cmd: Command,
    opts: ExecuteOptions = {},
  ): { ok: true } | { ok: false; issues: Issue[] } {
    let result: ReturnType<H3xDocument['attempt']>;
    try {
      result = this.attemptFrom(cmd, opts);
    } catch (err) {
      if (err instanceof H3xValidationError) return { ok: false, issues: err.issues };
      throw err;
    }
    if (result.issues.length > 0) return { ok: false, issues: result.issues };
    this.commit(result.changes, result.level, opts.coalesceKey);
    return { ok: true };
  }

  preview(cmd: Command): Issue[] {
    let changes: EntityChange[];
    try {
      changes = this.stamp(structuredClone(cmd.run(this.ctx())));
    } catch (err) {
      if (err instanceof H3xValidationError) return err.issues;
      throw err;
    }
    const bad = numberIssues(changes);
    if (bad.length > 0) return bad;
    applyChanges(this._project, changes, 'forward');
    try {
      return this.validate(changes);
    } finally {
      applyChanges(this._project, changes, 'backward');
    }
  }

  undo(): boolean {
    const changes = this.history.popUndo();
    if (!changes) return false;
    this.replay(changes, 'backward', 'undo');
    return true;
  }

  redo(): boolean {
    const changes = this.history.popRedo();
    if (!changes) return false;
    this.replay(changes, 'forward', 'redo');
    return true;
  }
}
