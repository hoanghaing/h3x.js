import { describe, expect, it } from 'vitest';
import { toView, viewFrame } from '../../src/core/views/frame';

const meta = (north?: number) => ({
  name: 't',
  created: '2026-01-01',
  ...(north === undefined ? {} : { north }),
});
const near = (v: { x: number; y: number }, x: number, y: number) => {
  expect(v.x).toBeCloseTo(x, 9);
  expect(v.y).toBeCloseTo(y, 9);
};

describe('viewFrame', () => {
  it('facing south looks north with +x to the right', () => {
    const f = viewFrame(meta(), { facing: 'south' });
    near(f.look, 0, 1);
    near(f.right, 1, 0);
  });
  it('facing north looks south', () => {
    const f = viewFrame(meta(), { facing: 'north' });
    near(f.look, 0, -1);
    near(f.right, -1, 0);
  });
  it('facing east looks west', () => {
    const f = viewFrame(meta(), { facing: 'east' });
    near(f.look, -1, 0);
    near(f.right, 0, 1);
  });
  it('follows the project north', () => {
    near(viewFrame(meta(90), { facing: 'north' }).look, 1, 0);
  });
  it('a line looks from its left side', () => {
    const f = viewFrame(meta(), {
      line: [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
      ],
    });
    near(f.look, 0, -1);
    near(f.right, -1, 0);
  });
  it('rejects a zero-length line', () => {
    expect(() =>
      viewFrame(meta(), {
        line: [
          { x: 1, y: 1 },
          { x: 1, y: 1 },
        ],
      }),
    ).toThrow(RangeError);
  });
  it('toView maps plan and height to u, v, depth', () => {
    const f = viewFrame(meta(), { facing: 'south' });
    expect(toView(f, { x: 2, y: 5 }, 3)).toEqual({ u: 2, v: 3, depth: 5 });
  });
});
