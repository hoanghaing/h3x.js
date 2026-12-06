import { projectResolver } from '../quantities';
import type { Id, PresetResolver, Project } from '../types';
import { modelFaces } from './faces';
import { toView, viewFrame, type ElevationView } from './frame';
import { projectFaces, type ElevationFace } from './order';

export interface ElevationOptions {
  /** Item presets; default the project's own presets, then the built-in ones. */
  presets?: PresetResolver;
}

export interface ElevationLevel {
  /** The level shown (m): a floor elevation, or the highest roof point when `top`. */
  value: number;
  /** Height on the drawing (absolute, m). */
  v: number;
  floorId?: Id;
  top?: true;
}

/**
 * An elevation drawing in metres: x / u to the viewer's right, y / v up (absolute heights).
 * `faces` are in draw order, back to front.
 */
export interface Elevation {
  faces: ElevationFace[];
  /** Axes running along the view (seen end-on), by position. */
  axes: { label: string; u: number }[];
  levels: ElevationLevel[];
  /** The ground line: the ground floor elevation, past the building (and site) by a metre. */
  ground: { u0: number; u1: number; v: number };
  /** Extent of the faces (zero size when there are none). */
  bounds: { u0: number; u1: number; v0: number; v1: number };
}

/** Largest angle between an axis and the view direction for the axis to be drawn, degrees. */
const AXIS_ANGLE = 15;
/** How far the ground line runs past the building on each side, metres. */
const GROUND_PAST = 1;

/**
 * The elevation of the whole model seen from `view` (a compass facing, from the project north,
 * or the left side of a plan line): every visible face of walls, slabs, columns, roofs,
 * openings, stairs and items, hidden parts covered by nearer faces. Faces under the ground line
 * are left out. Throws `RangeError` for a view line of zero length.
 */
export function elevation(
  project: Project,
  view: ElevationView,
  opts: ElevationOptions = {},
): Elevation {
  const frame = viewFrame(project.meta, view);
  const ground0 = project.floors.find((f) => f.level === 0)?.elevation ?? 0;
  const all = modelFaces(project, opts.presets ?? projectResolver(project), frame.look);
  const faces = projectFaces(all, frame).filter(
    (f) => Math.max(...f.polygon.map((p) => p.y)) > ground0 + 1e-9,
  );

  const pts = faces.flatMap((f) => f.polygon);
  const us = pts.map((p) => p.x);
  const vs = pts.map((p) => p.y);
  const bounds = pts.length
    ? { u0: Math.min(...us), u1: Math.max(...us), v0: Math.min(...vs), v1: Math.max(...vs) }
    : { u0: 0, u1: 0, v0: ground0, v1: ground0 };

  const cos = Math.cos((AXIS_ANGLE * Math.PI) / 180);
  const axes = Object.values(project.axes ?? {})
    .flatMap((a) => {
      const dx = a.b.x - a.a.x;
      const dy = a.b.y - a.a.y;
      const len = Math.hypot(dx, dy);
      if (len === 0 || Math.abs(dx * frame.look.x + dy * frame.look.y) / len < cos) return [];
      const mid = { x: (a.a.x + a.b.x) / 2, y: (a.a.y + a.b.y) / 2 };
      return [{ label: a.label, u: toView(frame, mid, 0).u }];
    })
    .sort((p, q) => p.u - q.u);

  const levels: ElevationLevel[] = [...project.floors]
    .sort((a, b) => a.elevation - b.elevation)
    .filter((f) => f.elevation >= ground0 - 1e-9)
    .map((f) => ({ value: f.elevation, v: f.elevation, floorId: f.id }));
  // The highest roof point, seen or not, so every elevation shows the same top level.
  const roofTop = all.filter((f) => f.kind === 'roof').flatMap((f) => f.pts.map((p) => p.z));
  if (roofTop.length) {
    const top = Math.max(...roofTop);
    levels.push({ value: top, v: top, top: true });
  }

  let g0 = bounds.u0;
  let g1 = bounds.u1;
  for (const p of project.site?.points ?? []) {
    const u = toView(frame, p, 0).u;
    g0 = Math.min(g0, u);
    g1 = Math.max(g1, u);
  }
  return {
    faces,
    axes,
    levels,
    ground: { u0: g0 - GROUND_PAST, u1: g1 + GROUND_PAST, v: ground0 },
    bounds,
  };
}
