import type { Floor, FloorImage, LevelMark, TextNote, Vec2 } from '../core';
import { levelLabel, levelValue } from '../core';
import type { View } from './view';

/** Half width and height (px) of a level mark's triangle; its apex is the marked point. */
const TRI_HALF_PX = 5;
const TRI_HEIGHT_PX = 8;
/** Length (px) of the line the level value stands on. */
const LINE_PX = 46;
/** Average glyph width of a text note, as a share of its height. */
const GLYPH = 0.6;

export interface LevelMarkParts {
  triangle: Vec2[];
  line: [Vec2, Vec2];
  /** Centre of the label (drawn in screen space). */
  labelAt: Vec2;
  text: string;
}

/** A level mark drawn at `view`'s scale: a triangle pointing at the point, a line and the value above it. */
export function levelMarkParts(floor: Readonly<Floor>, m: LevelMark, view: View): LevelMarkParts {
  const px = 1 / view.scale;
  const top = m.y + TRI_HEIGHT_PX * px;
  return {
    triangle: [
      { x: m.x, y: m.y },
      { x: m.x - TRI_HALF_PX * px, y: top },
      { x: m.x + TRI_HALF_PX * px, y: top },
    ],
    line: [
      { x: m.x - TRI_HALF_PX * px, y: top },
      { x: m.x + LINE_PX * px, y: top },
    ],
    labelAt: { x: m.x + (LINE_PX / 2) * px, y: top + 7 * px },
    text: levelLabel(levelValue(floor, m)),
  };
}

/** Whether `p` is on a level mark: near its point or over its line and label. */
export function levelMarkHit(m: LevelMark, p: Vec2, view: View, reachPx = 10): boolean {
  const dx = (p.x - m.x) * view.scale;
  const dy = (p.y - m.y) * view.scale;
  if (Math.hypot(dx, dy) <= reachPx) return true;
  return dx >= -TRI_HALF_PX && dx <= LINE_PX && dy >= 0 && dy <= TRI_HEIGHT_PX + 14;
}

/** Whether `p` lies inside an image's (rotated) rectangle. */
export function imageHit(im: FloorImage, p: Vec2): boolean {
  const a = (-im.rotation * Math.PI) / 180;
  const dx = p.x - im.x;
  const dy = p.y - im.y;
  const u = dx * Math.cos(a) - dy * Math.sin(a);
  const v = dx * Math.sin(a) + dy * Math.cos(a);
  return Math.abs(u) <= im.width / 2 && Math.abs(v) <= im.height / 2;
}

/** SVG transform drawing a text note upright at its point, rotated counter-clockwise, in plan units. */
export function textTransform(t: Pick<TextNote, 'x' | 'y' | 'rotation'>): string {
  const base = `matrix(1,0,0,-1,${t.x},${t.y})`;
  return t.rotation ? `${base} rotate(${-t.rotation})` : base;
}

/** Whether `p` lies on the (estimated) box of a text note, `reach` m around it. */
export function textHit(t: TextNote, p: Vec2, reach = 0): boolean {
  const a = (-t.rotation * Math.PI) / 180;
  const dx = p.x - t.x;
  const dy = p.y - t.y;
  const u = dx * Math.cos(a) - dy * Math.sin(a);
  const v = dx * Math.sin(a) + dy * Math.cos(a);
  const lines = t.text.split('\n');
  const w = Math.max(...lines.map((l) => l.length)) * t.size * GLYPH;
  const h = lines.length * t.size;
  return (
    u >= -reach && u <= w + reach && v >= -h + 0.8 * t.size - reach && v <= 0.8 * t.size + reach
  );
}
