import { itemFootprint } from '../shapes';
import type { Floor, Item, ItemSymbol, PresetResolver, Vec2 } from '../types';

/** What a solid is made of; the 3D layer picks a material per role. */
export type ItemRole = 'wood' | 'fabric' | 'porcelain' | 'metal' | 'light' | 'plastic';

/**
 * One solid of an item in plan metres: a box `w` × `d` turned by `rotation` (radians, CCW, the
 * width along the turned +x), or a vertical cylinder whose ellipse fits that box. `z0` / `z1`
 * are heights above the floor level.
 */
export interface ItemSolid {
  role: ItemRole;
  shape: 'box' | 'cylinder';
  centre: Vec2;
  w: number;
  d: number;
  rotation: number;
  z0: number;
  z1: number;
}

/** A part in the item's own frame: x across its width from the left, y from its back, z up. */
interface Part {
  role: ItemRole;
  shape: 'box' | 'cylinder';
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  z0: number;
  z1: number;
}

const box = (
  role: ItemRole,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
): Part => ({
  role,
  shape: 'box',
  x0,
  x1,
  y0,
  y1,
  z0,
  z1,
});
const cyl = (
  role: ItemRole,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
): Part => ({
  ...box(role, x0, x1, y0, y1, z0, z1),
  shape: 'cylinder',
});

/** Four legs of side `s` at the corners, inset by `i`, from 0 to `top`. */
function legs(role: ItemRole, w: number, d: number, s: number, i: number, top: number): Part[] {
  return [
    [i, i],
    [w - i - s, i],
    [i, d - i - s],
    [w - i - s, d - i - s],
  ].map(([x, y]) => box(role, x!, x! + s, y!, y! + s, 0, top));
}

/** The parts of a symbol in a w × d × h box (back at y = 0, front at y = d). */
function parts(symbol: ItemSymbol | undefined, w: number, d: number, h: number): Part[] {
  const m = Math.min(w, d);
  switch (symbol) {
    case 'bed': {
      const frame = h * 0.5;
      const head = Math.min(0.08, d * 0.05);
      const pillowD = Math.min(0.3, d * 0.15);
      const pillows = w >= 1.2 ? 2 : 1;
      const gap = Math.min(0.08, w * 0.05);
      const pw = (w - (pillows + 1) * gap) / pillows;
      const out = [
        box('wood', 0, w, 0, d, 0, frame),
        box('wood', 0, w, 0, head, frame, h),
        box('fabric', 0, w, head, d, frame, frame + (h - frame) * 0.6),
      ];
      for (let i = 0; i < pillows; i++) {
        const x = gap + i * (pw + gap);
        out.push(
          box('fabric', x, x + pw, head + gap, head + gap + pillowD, frame + (h - frame) * 0.6, h),
        );
      }
      return out;
    }
    case 'sofa': {
      const back = Math.min(0.2, d * 0.25);
      const arm = Math.min(0.18, w * 0.1);
      const seat = h * 0.5;
      const seats = w > 1.5 ? 3 : w > 0.9 ? 2 : 1;
      const sw = (w - 2 * arm) / seats;
      const out = [
        box('fabric', 0, w, 0, d, 0, seat * 0.6),
        box('fabric', 0, w, 0, back, seat * 0.6, h),
        box('fabric', 0, arm, back, d, seat * 0.6, h * 0.75),
        box('fabric', w - arm, w, back, d, seat * 0.6, h * 0.75),
      ];
      for (let i = 0; i < seats; i++) {
        const x = arm + i * sw;
        out.push(box('fabric', x + sw * 0.02, x + sw * 0.98, back, d, seat * 0.6, seat));
      }
      return out;
    }
    case 'table': {
      const top = Math.min(0.04, h * 0.1);
      const s = Math.min(0.06, m * 0.1);
      return [box('wood', 0, w, 0, d, h - top, h), ...legs('wood', w, d, s, s, h - top)];
    }
    case 'chair': {
      const seat = Math.min(0.45, h * 0.5);
      const back = Math.min(0.05, d * 0.12);
      const s = Math.min(0.04, m * 0.1);
      const under = seat * 0.92;
      return [
        ...legs('wood', w, d, s, 0, under),
        box('wood', 0, w, 0, d, under, seat),
        box('wood', 0, w, 0, back, seat, h),
      ];
    }
    case 'wardrobe': {
      const doors = Math.max(1, Math.round(w / 0.6));
      const dw = w / doors;
      const face = Math.min(0.02, d * 0.05);
      const out = [box('wood', 0, w, 0, d - face, 0, h)];
      for (let i = 0; i < doors; i++) {
        // A 2 mm gap between doors.
        const x0 = i * dw + (i > 0 ? 0.001 : 0);
        const x1 = (i + 1) * dw - (i < doors - 1 ? 0.001 : 0);
        out.push(box('wood', x0, x1, d - face, d, 0, h));
      }
      return out;
    }
    case 'wall-cabinet': {
      const doors = Math.max(1, Math.round(w / 0.6));
      const dw = w / doors;
      const face = Math.min(0.02, d * 0.06);
      const out = [box('wood', 0, w, 0, d - face, 0, h)];
      for (let i = 0; i < doors; i++) {
        const x0 = i * dw + (i > 0 ? 0.001 : 0);
        const x1 = (i + 1) * dw - (i < doors - 1 ? 0.001 : 0);
        out.push(box('wood', x0, x1, d - face, d, 0, h));
      }
      return out;
    }
    case 'counter': {
      // Sink and hob are 5 mm inlays at the top of the worktop; door fronts per ~0.6 m module
      // under a recessed plinth.
      const top = Math.min(0.04, h * 0.05);
      const inlay = Math.min(0.005, top / 4);
      const plinth = Math.min(0.1, h * 0.12);
      const face = Math.min(0.02, d * 0.04);
      const body = d * 0.95;
      const out = [
        box('wood', 0, w, 0, body - face, 0, h - top),
        box('porcelain', 0, w, 0, d, h - top, h - inlay),
      ];
      const doors = Math.max(1, Math.round(w / 0.6));
      const dw = w / doors;
      for (let i = 0; i < doors; i++) {
        const x0 = i * dw + (i > 0 ? 0.001 : 0);
        const x1 = (i + 1) * dw - (i < doors - 1 ? 0.001 : 0);
        out.push(box('wood', x0, x1, body - face, body, plinth, h - top));
      }
      const sw = Math.min(0.5, w * 0.4);
      const sd = Math.min(0.4, d * 0.7);
      const sx = w >= 1.2 ? w / 4 : w / 2;
      out.push(
        box('metal', sx - sw / 2, sx + sw / 2, d / 2 - sd / 2, d / 2 + sd / 2, h - inlay, h),
      );
      if (w >= 1.2) {
        const hx = w - w / 4;
        const r = Math.min(0.08, d * 0.15);
        const s = Math.min(0.12, d * 0.22);
        for (const [dx, dy] of [
          [-s, -s],
          [s, -s],
          [-s, s],
          [s, s],
        ] as const) {
          const cx = hx + dx;
          const cy = d / 2 + dy;
          out.push(cyl('metal', cx - r, cx + r, cy - r, cy + r, h - inlay, h));
        }
      }
      return out;
    }
    case 'wc': {
      const tank = Math.min(0.18, d * 0.26);
      const seat = h * 0.5;
      return [
        box('porcelain', w * 0.05, w * 0.95, 0, tank, seat * 0.8, h),
        cyl('porcelain', w * 0.1, w * 0.9, tank, d, 0, seat),
      ];
    }
    case 'basin': {
      const bowl = Math.min(0.18, h * 0.25);
      const p = Math.min(0.16, m * 0.35);
      return [
        cyl('porcelain', w / 2 - p / 2, w / 2 + p / 2, d * 0.2, d * 0.2 + p, 0, h - bowl),
        box('porcelain', 0, w, 0, d, h - bowl, h),
      ];
    }
    case 'light': {
      const disc = Math.min(0.05, h * 0.4);
      const c = Math.min(0.1, m * 0.25);
      return [
        cyl('light', 0, w, 0, d, 0, disc),
        cyl('metal', w / 2 - c / 2, w / 2 + c / 2, d / 2 - c / 2, d / 2 + c / 2, disc, h),
      ];
    }
    case 'outlet':
    case 'switch':
      return [box('plastic', 0, w, 0, d, 0, h)];
    case 'rug':
      return [box('fabric', 0, w, 0, d, 0, h)];
    default:
      return [box('plastic', 0, w, 0, d, 0, h)];
  }
}

/**
 * The solids an item is drawn with in 3D: its preset's symbol built from boxes and cylinders
 * inside the footprint (`itemFootprint`, so plan and 3D agree) and its height. Floor items stand
 * on the floor, wall items start at their elevation, ceiling items hang from the wall height.
 * A preset without a symbol gives one box; an unresolved preset or wall gives none.
 */
/**
 * The box an item fills: plan centre, width along its turned x, depth from back to front, the
 * unit plan direction its front faces (away from the wall for wall items) and its heights above
 * the floor level. Undefined when the preset or wall does not resolve or a size is not above 0.
 */
export interface ItemBox {
  centre: Vec2;
  w: number;
  d: number;
  front: Vec2;
  z0: number;
  z1: number;
}

export function itemBox(item: Item, floor: Floor, presets: PresetResolver): ItemBox | undefined {
  return frameOf(item, floor, presets)?.box;
}

function frameOf(item: Item, floor: Floor, presets: PresetResolver) {
  const info = presets(item.preset);
  if (!info) return undefined;
  const fp = itemFootprint(item, floor, presets);
  if (!fp) return undefined;
  const [p0, p1, p2, p3] = fp as [Vec2, Vec2, Vec2, Vec2];
  const w = Math.hypot(p1.x - p0.x, p1.y - p0.y);
  const d = Math.hypot(p3.x - p0.x, p3.y - p0.y);
  const h = info.footprint.h;
  if (!(w > 0 && d > 0 && h > 0)) return undefined;
  const u = { x: (p1.x - p0.x) / w, y: (p1.y - p0.y) / w };
  const v = { x: (p3.x - p0.x) / d, y: (p3.y - p0.y) / d };
  const base =
    item.mount === 'wall' ? item.elevation : item.mount === 'ceiling' ? floor.wallHeight - h : 0;
  const box: ItemBox = {
    centre: { x: (p0.x + p2.x) / 2, y: (p0.y + p2.y) / 2 },
    w,
    d,
    front: v,
    z0: base,
    z1: base + h,
  };
  return { info, p0, u, v, w, d, h, base, box };
}

export function itemSolids(item: Item, floor: Floor, presets: PresetResolver): ItemSolid[] {
  const frame = frameOf(item, floor, presets);
  if (!frame) return [];
  const { info, p0, u, v, w, d, h, base } = frame;
  const rotation = Math.atan2(u.y, u.x);
  const tidy = (n: number): number => Math.round(n * 1e9) / 1e9;
  return parts(info.symbol, w, d, h)
    .filter((p) => p.x1 > p.x0 && p.y1 > p.y0 && p.z1 > p.z0)
    .map((p) => {
      const cx = (p.x0 + p.x1) / 2;
      const cy = (p.y0 + p.y1) / 2;
      return {
        role: p.role,
        shape: p.shape,
        centre: { x: tidy(p0.x + u.x * cx + v.x * cy), y: tidy(p0.y + u.y * cx + v.y * cy) },
        w: tidy(p.x1 - p.x0),
        d: tidy(p.y1 - p.y0),
        rotation,
        z0: tidy(base + p.z0),
        z1: tidy(base + p.z1),
      };
    });
}
