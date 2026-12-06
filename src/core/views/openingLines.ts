import { openingLeaves } from '../openings/params';
import type { Opening } from '../types';

/** A line in the opening's own frame: s from the cut's node-a side, z from its bottom (m). */
export type LocalLine = [[number, number], [number, number]];

/** Inset of the frame drawn inside an opening, metres. */
const FRAME = 0.05;
/** Spacing of the slats of a rolling door, metres. */
const SLAT = 0.1;
/** Overlap of the panels of a sliding window or door, metres. */
const OVERLAP = 0.05;

/**
 * Elevation detail lines of an opening `w` wide and `h` high: the frame, leaf joints, opening
 * triangles of hinged leaves (apex on the hinge side), sliding panel overlaps, rolling slats.
 */
export function openingLines(o: Opening, w: number, h: number): LocalLine[] {
  if (o.type === 'opening' || w <= 2 * FRAME || h <= 2 * FRAME) return [];
  const s0 = FRAME;
  const s1 = w - FRAME;
  const z0 = o.sill > 0 ? FRAME : 0;
  const z1 = h - FRAME;
  const lines: LocalLine[] = [
    [
      [s0, z0],
      [s1, z0],
    ],
    [
      [s1, z0],
      [s1, z1],
    ],
    [
      [s1, z1],
      [s0, z1],
    ],
    [
      [s0, z1],
      [s0, z0],
    ],
  ];
  const n = Math.max(1, openingLeaves(o));
  // Leaf joints: equal leaves, a double door split by `split` (larger leaf on the hinge side).
  let joints = Array.from({ length: n - 1 }, (_, i) => s0 + ((s1 - s0) * (i + 1)) / n);
  if (o.type === 'door-double') {
    const share = o.split ?? 0.5;
    joints = [s0 + (s1 - s0) * (o.hinge === 'a' ? share : 1 - share)];
  }
  const edges = [s0, ...joints, s1];
  const vertical = (s: number): LocalLine => [
    [s, z0],
    [s, z1],
  ];

  switch (o.type) {
    case 'window-sliding':
    case 'door-sliding':
      for (const s of joints) lines.push(vertical(s - OVERLAP / 2), vertical(s + OVERLAP / 2));
      break;
    case 'door-rolling':
      for (let z = z0 + SLAT; z < z1 - 1e-9; z += SLAT)
        lines.push([
          [s0, z],
          [s1, z],
        ]);
      break;
    case 'window-awning':
      for (const s of joints) lines.push(vertical(s));
      for (let i = 0; i < n; i++) {
        const a = edges[i]!;
        const b = edges[i + 1]!;
        const apex: [number, number] = [(a + b) / 2, z1];
        lines.push([[a, z0], apex], [[b, z0], apex]);
      }
      break;
    case 'door-swing':
    case 'door-double':
    case 'window-casement': {
      for (const s of joints) lines.push(vertical(s));
      for (let i = 0; i < n; i++) {
        const a = edges[i]!;
        const b = edges[i + 1]!;
        // One leaf hinges on o.hinge; several leaves hinge on the outer sides.
        const hingeAtA = n === 1 ? o.hinge === 'a' : i < n / 2;
        const [hs, fs] = hingeAtA ? [a, b] : [b, a];
        const apex: [number, number] = [hs, (z0 + z1) / 2];
        lines.push([[fs, z0], apex], [[fs, z1], apex]);
      }
      break;
    }
    default:
      for (const s of joints) lines.push(vertical(s));
  }
  return lines;
}
