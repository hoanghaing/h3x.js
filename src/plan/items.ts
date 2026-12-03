import type { ItemSymbol, Vec2 } from '../core';

/** Coordinates rounded to 0.1 mm, so the path data stays short. */
const n = (v: number): string => String(Math.round(v * 10000) / 10000);

function rect(x0: number, y0: number, x1: number, y1: number): string {
  return `M${n(x0)},${n(y0)}H${n(x1)}V${n(y1)}H${n(x0)}Z`;
}

function line(x0: number, y0: number, x1: number, y1: number): string {
  return `M${n(x0)},${n(y0)}L${n(x1)},${n(y1)}`;
}

function ellipse(cx: number, cy: number, rx: number, ry: number): string {
  const a = `A${n(rx)},${n(ry)} 0 1 0`;
  return `M${n(cx + rx)},${n(cy)}${a} ${n(cx - rx)},${n(cy)}${a} ${n(cx + rx)},${n(cy)}Z`;
}

/**
 * SVG path data of an item symbol in the item's own frame: origin at the footprint centre, x along
 * its width `w`, +y towards its front (away from the wall for wall items), metres. Symbols stay
 * inside the w × d footprint, except outlets and switches, whose marks stand out in front of their
 * thin plates so they stay readable. An unknown symbol gives ''.
 */
export function itemSymbolPaths(symbol: ItemSymbol | undefined, w: number, d: number): string {
  const x0 = -w / 2;
  const x1 = w / 2;
  const y0 = -d / 2;
  const y1 = d / 2;
  switch (symbol) {
    case 'sofa': {
      const back = Math.min(0.2, d * 0.25);
      const arm = Math.min(0.18, w * 0.1);
      const seats = w > 1.5 ? 3 : w > 0.9 ? 2 : 1;
      const parts = [
        line(x0, y0 + back, x1, y0 + back),
        line(x0 + arm, y0 + back, x0 + arm, y1),
        line(x1 - arm, y0 + back, x1 - arm, y1),
      ];
      const seatW = (w - 2 * arm) / seats;
      for (let i = 1; i < seats; i++) {
        const x = x0 + arm + i * seatW;
        parts.push(line(x, y0 + back, x, y1));
      }
      return parts.join('');
    }
    case 'bed': {
      const inset = Math.min(0.08, w * 0.05);
      const pillowD = Math.min(0.3, d * 0.15);
      const pillows = w >= 1.2 ? 2 : 1;
      const gap = inset;
      const pw = (w - 2 * inset - (pillows - 1) * gap) / pillows;
      const parts: string[] = [];
      for (let i = 0; i < pillows; i++) {
        const px = x0 + inset + i * (pw + gap);
        parts.push(rect(px, y0 + inset, px + pw, y0 + inset + pillowD));
      }
      const fold = y0 + inset * 2 + pillowD + Math.min(0.15, d * 0.08);
      parts.push(line(x0, fold, x1, fold));
      const turn = Math.min(0.3, w * 0.25);
      parts.push(line(x1 - turn, fold, x1, fold + turn));
      return parts.join('');
    }
    case 'table': {
      const rim = Math.min(0.04, Math.min(w, d) * 0.1);
      return rect(x0 + rim, y0 + rim, x1 - rim, y1 - rim);
    }
    case 'chair': {
      const back = Math.min(0.08, d * 0.2);
      const inset = Math.min(0.03, w * 0.08);
      return (
        line(x0, y0 + back, x1, y0 + back) + rect(x0 + inset, y0 + back, x1 - inset, y1 - inset)
      );
    }
    case 'wardrobe': {
      const doors = Math.max(1, Math.round(w / 0.6));
      const dw = w / doors;
      const parts = [line(x0, 0, x1, 0)];
      for (let i = 0; i < doors; i++) {
        const a = x0 + i * dw;
        if (i > 0) parts.push(line(a, 0, a, y1));
        parts.push(line(a, y1, a + dw, 0));
      }
      return parts.join('');
    }
    case 'wall-cabinet':
      // Overhead units: the outline crossed, as drawn in plans.
      return line(x0, y0, x1, y1) + line(x0, y1, x1, y0);
    case 'counter': {
      const parts: string[] = [];
      const sw = Math.min(0.5, w * 0.4);
      const sd = Math.min(0.4, d * 0.7);
      const sinkX = w >= 1.2 ? x0 + w / 4 : 0;
      parts.push(rect(sinkX - sw / 2, -sd / 2, sinkX + sw / 2, sd / 2));
      if (w >= 1.2) {
        const r = Math.min(0.08, d * 0.15);
        const hx = x1 - w / 4;
        const s = Math.min(0.12, d * 0.22);
        for (const [dx, dy] of [
          [-s, -s],
          [s, -s],
          [-s, s],
          [s, s],
        ] as const) {
          parts.push(ellipse(hx + dx, dy, r, r));
        }
      }
      return parts.join('');
    }
    case 'wc': {
      const tank = Math.min(0.18, d * 0.26);
      const tw = w * 0.9;
      const bowlTop = y0 + tank;
      return (
        rect(-tw / 2, y0, tw / 2, bowlTop) +
        ellipse(0, (bowlTop + y1) / 2, w * 0.42, ((y1 - bowlTop) / 2) * 0.92)
      );
    }
    case 'basin':
      return ellipse(0, d * 0.05, w * 0.38, d * 0.33);
    case 'outlet': {
      // Half circle on the plate with two prongs: the usual socket mark.
      const r = w / 2;
      return (
        `M${n(-r)},${n(y0)}A${n(r)},${n(r)} 0 0 0 ${n(r)},${n(y0)}` +
        line(-r / 2, y0 + r * 0.87, -r / 2, y0 + r * 1.6) +
        line(r / 2, y0 + r * 0.87, r / 2, y0 + r * 1.6)
      );
    }
    case 'switch': {
      // Small circle with a slanted lever.
      const r = w / 4;
      const cy = y0 + r;
      return ellipse(0, cy, r, r) + line(r * 0.7, cy + r * 0.7, w / 2, cy + w * 0.6);
    }
    case 'light': {
      const r = (Math.min(w, d) / 2) * 0.9;
      const k = r * Math.SQRT1_2;
      return ellipse(0, 0, r, r) + line(-k, -k, k, k) + line(-k, k, k, -k);
    }
    case 'rug': {
      const inset = Math.min(0.08, Math.min(w, d) * 0.1);
      return rect(x0 + inset, y0 + inset, x1 - inset, y1 - inset);
    }
    default:
      return '';
  }
}

/**
 * Transform placing a symbol file (drawn in top view with the item's front at the bottom of the
 * image) as a `w` × `d` image at 0,0 in the item frame `fp`, so it is not mirrored on screen: the
 * image is turned half a turn in a right-handed frame and flipped back in a mirrored one.
 */
export function itemImageTransform(fp: readonly Vec2[]): string {
  const { transform, w, d } = itemFrame(fp);
  const [p0, p1, , p3] = fp as [Vec2, Vec2, Vec2, Vec2];
  const handed = (p1.x - p0.x) * (p3.y - p0.y) - (p1.y - p0.y) * (p3.x - p0.x);
  const place =
    handed >= 0
      ? `matrix(-1,0,0,1,${n(w / 2)},${n(-d / 2)})`
      : `matrix(1,0,0,1,${n(-w / 2)},${n(-d / 2)})`;
  return `${transform} ${place}`;
}

/**
 * SVG transform from an item's frame to the plan, read from its footprint (corners in the
 * `obbCorners` order: back-left, back-right, front-right, front-left), with its width and depth.
 */
export function itemFrame(fp: readonly Vec2[]): { transform: string; w: number; d: number } {
  const [p0, p1, , p3] = fp as [Vec2, Vec2, Vec2, Vec2];
  const w = Math.hypot(p1.x - p0.x, p1.y - p0.y);
  const d = Math.hypot(p3.x - p0.x, p3.y - p0.y);
  const ux = w > 0 ? (p1.x - p0.x) / w : 1;
  const uy = w > 0 ? (p1.y - p0.y) / w : 0;
  const vx = d > 0 ? (p3.x - p0.x) / d : -uy;
  const vy = d > 0 ? (p3.y - p0.y) / d : ux;
  const cx = (p0.x + p1.x + p3.x + fp[2]!.x) / 4;
  const cy = (p0.y + p1.y + p3.y + fp[2]!.y) / 4;
  return { transform: `matrix(${n(ux)},${n(uy)},${n(vx)},${n(vy)},${cx},${cy})`, w, d };
}
