// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { H3xParseError } from '../../src/core/errors';
import { projectFromXML } from '../../src/core/xml/parse';
import { projectToXML } from '../../src/core/xml/serialize';
import { oneRoomFloor } from '../fixtures/floors';
import type { Dimension, Project } from '../../src/core/types';

function project(dims: Dimension[]): Project {
  const f = oneRoomFloor();
  for (const d of dims) f.dimensions[d.id] = d;
  return {
    version: 1,
    unit: 'm',
    meta: { name: 't', created: '2026-01-01T00:00:00Z' },
    floors: [f],
    axes: {
      v: { id: 'v', label: '1', a: { x: 6, y: -1 }, b: { x: 6, y: 5 } },
      h: { id: 'h', label: 'A', a: { x: -1, y: 2 }, b: { x: 8, y: 2 } },
    },
  };
}

const dims: Dimension[] = [
  { id: 'd1', a: { x: 0, y: 0, node: 'n1' }, b: { x: 6, y: 2, axes: ['v', 'h'] }, offset: 0.5 },
  { id: 'd2', a: { x: 1.23456, y: 7 }, b: { x: 3, y: 7 }, offset: -0.25 },
];

const withDim = (attrs: string): string =>
  projectToXML(project([])).replace('</floor>', `<dimension ${attrs}/></floor>`);

const parseErr = (xml: string): H3xParseError | undefined => {
  try {
    projectFromXML(xml);
  } catch (e) {
    return e as H3xParseError;
  }
  return undefined;
};

describe('dimension XML', () => {
  it('round-trips fixed and anchored ends', () => {
    const xml = projectToXML(project(dims));
    const back = projectFromXML(xml);
    expect(back.floors[0]!.dimensions.d1).toEqual(dims[0]);
    expect(back.floors[0]!.dimensions.d2!.a.x).toBe(1.2346);
    expect(projectToXML(back)).toBe(xml);
  });

  it('drops anchors that do not resolve, keeping the coordinates', () => {
    const back = projectFromXML(
      withDim('id="q" a="1,2" b="3,4" offset="0.5" anode="ghost" baxes="v nope"'),
    );
    expect(back.floors[0]!.dimensions.q).toEqual({
      id: 'q',
      a: { x: 1, y: 2 },
      b: { x: 3, y: 4 },
      offset: 0.5,
    });
  });

  it.each([
    ['bad point', 'id="q" a="1" b="3,4" offset="0"'],
    ['too short', 'id="q" a="1,2" b="1,2.001" offset="0"'],
    ['bad offset', 'id="q" a="1,2" b="3,4" offset="x"'],
    ['two anchors', 'id="q" a="1,2" b="3,4" offset="0" anode="n1" aaxes="v h"'],
  ])('rejects %s', (_, attrs) => {
    expect(parseErr(withDim(attrs))?.element).toBe('dimension');
  });
});
