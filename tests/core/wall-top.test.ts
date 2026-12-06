import { describe, expect, it } from 'vitest';
import { wallTop } from '../../src/core/walls/top';

describe('wallTop', () => {
  it('is null without a profile or when the profile stays below the wall', () => {
    expect(wallTop(null, 3, 0)).toBeNull();
    expect(wallTop([], 3, 0)).toBeNull();
    expect(
      wallTop(
        [
          { x: 0, y: 2 },
          { x: 4, y: 3 },
        ],
        3,
        0,
      ),
    ).toBeNull();
  });

  it('follows the profile, clamped to its range and never below the wall height', () => {
    const top = wallTop(
      [
        { x: 0, y: 3 },
        { x: 2, y: 5 },
        { x: 4, y: 3 },
      ],
      3,
      0,
    )!;
    expect(top.at(2)).toBe(5);
    expect(top.at(1)).toBe(4);
    expect(top.at(-1)).toBe(3);
    expect(top.breaks).toEqual([0, 2, 4]);
  });

  it('measures heights above the floor elevation', () => {
    const top = wallTop(
      [
        { x: 0, y: 6 },
        { x: 2, y: 8 },
      ],
      3,
      3,
    )!;
    expect(top.at(2)).toBe(5);
  });
});
