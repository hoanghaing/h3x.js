import { describe, expect, it } from 'vitest';
import { convexOverlap } from '../../src/core/shapes';

const sq = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

describe('convexOverlap guards', () => {
  it('an empty or degenerate polygon overlaps nothing', () => {
    expect(convexOverlap([], sq)).toBe(false);
    expect(convexOverlap(sq, [{ x: 0.5, y: 0.5 }])).toBe(false);
    const dot = [
      { x: 0.5, y: 0.5 },
      { x: 0.5, y: 0.5 },
      { x: 0.5, y: 0.5 },
    ];
    expect(convexOverlap(dot, sq)).toBe(false);
    expect(convexOverlap(sq, sq)).toBe(true);
  });
});
