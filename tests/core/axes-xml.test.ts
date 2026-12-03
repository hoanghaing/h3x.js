// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { H3xParseError } from '../../src/core/errors';
import { projectFromXML } from '../../src/core/xml/parse';
import { projectToXML } from '../../src/core/xml/serialize';
import { twoRoomFloor } from '../fixtures/floors';
import type { GridAxis, Project } from '../../src/core/types';

function project(axes?: GridAxis[]): Project {
  return {
    version: 1,
    unit: 'm',
    meta: { name: 't', created: '2026-01-01T00:00:00Z' },
    floors: [twoRoomFloor()],
    site: {
      id: 'site',
      points: [
        { x: -2, y: -2 },
        { x: 20, y: -2 },
        { x: 20, y: 20 },
      ],
    },
    ...(axes ? { axes: Object.fromEntries(axes.map((x) => [x.id, x])) } : {}),
  };
}

const axes: GridAxis[] = [
  { id: 'x2', label: 'B', a: { x: -1, y: 5 }, b: { x: 8.123456, y: 5 } },
  { id: 'x1', label: '1', a: { x: 0, y: -1 }, b: { x: 0, y: 6 } },
  { id: 'x3', label: 'A & <1>', a: { x: -1, y: 0 }, b: { x: 8, y: 0 } },
];

const withAxis = (attrs: string): string =>
  projectToXML(project()).replace('</h3x>', `<axis ${attrs}/></h3x>`);

const parseErr = (xml: string): H3xParseError | undefined => {
  try {
    projectFromXML(xml);
  } catch (e) {
    return e as H3xParseError;
  }
  return undefined;
};

describe('axis XML', () => {
  it('round-trips axes, after <site>, sorted by id', () => {
    const xml = projectToXML(project(axes));
    expect(xml.indexOf('<site')).toBeLessThan(xml.indexOf('<axis'));
    expect(xml.indexOf('id="x1"')).toBeLessThan(xml.indexOf('id="x2"'));
    const back = projectFromXML(xml);
    expect(back.axes?.x2?.b.x).toBe(8.1235);
    expect(back.axes?.x3?.label).toBe('A & <1>');
    expect(back.axes?.x1).toEqual(axes[1]);
    expect(projectToXML(back)).toBe(xml);
  });

  it('loads a file without axes', () => {
    expect(projectFromXML(projectToXML(project())).axes).toBeUndefined();
  });

  it.each([
    ['missing label', 'id="q" a="0,0" b="5,0"'],
    ['empty label', 'id="q" label=" " a="0,0" b="5,0"'],
    ['bad point', 'id="q" label="A" a="0" b="5,0"'],
    ['non-finite', 'id="q" label="A" a="0,NaN" b="5,0"'],
    ['too short', 'id="q" label="A" a="0,0" b="0.1,0"'],
  ])('rejects %s', (_, attrs) => {
    const e = parseErr(withAxis(attrs));
    expect(e).toBeInstanceOf(H3xParseError);
    expect(e?.element).toBe('axis');
  });

  it('rejects duplicate ids and case-insensitive duplicate labels', () => {
    const base = projectToXML(project());
    const two = (a: string, b: string): string =>
      base.replace('</h3x>', `<axis ${a}/><axis ${b}/></h3x>`);
    expect(
      parseErr(two('id="q" label="A" a="0,0" b="5,0"', 'id="q" label="B" a="0,1" b="5,1"'))
        ?.element,
    ).toBe('axis');
    expect(
      parseErr(two('id="q" label="A" a="0,0" b="5,0"', 'id="r" label="a" a="0,1" b="5,1"'))
        ?.element,
    ).toBe('axis');
  });
});
