// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { H3xParseError } from '../../src/core/errors';
import { projectFromXML } from '../../src/core/xml/parse';
import { projectToXML } from '../../src/core/xml/serialize';
import { oneRoomFloor } from '../fixtures/floors';
import type { Project } from '../../src/core/types';

function project(): Project {
  const f = oneRoomFloor();
  f.levelMarks.l1 = { id: 'l1', x: 1, y: 2 };
  f.levelMarks.l2 = { id: 'l2', x: 3, y: 2, value: -0.15 };
  f.texts.t1 = { id: 't1', x: 1, y: 1, text: 'Sân & <WC> "1"\ndòng 2', size: 0.3, rotation: 90 };
  return {
    version: 1,
    unit: 'm',
    meta: { name: 't', created: '2026-01-01T00:00:00Z', north: 30 },
    floors: [f],
  };
}
const parseErr = (xml: string): H3xParseError | undefined => {
  try {
    projectFromXML(xml);
  } catch (e) {
    return e as H3xParseError;
  }
  return undefined;
};
const withEl = (s: string): string => projectToXML(project()).replace('</floor>', `${s}</floor>`);

describe('annotation XML', () => {
  it('round-trips level marks, notes and north', () => {
    const p = project();
    const xml = projectToXML(p);
    const back = projectFromXML(xml);
    expect(back.floors[0]!.levelMarks).toEqual(p.floors[0]!.levelMarks);
    expect(back.floors[0]!.texts).toEqual(p.floors[0]!.texts);
    expect(back.meta.north).toBe(30);
    expect(projectToXML(back)).toBe(xml);
  });

  it('north is optional', () => {
    const p = project();
    delete p.meta.north;
    expect(projectFromXML(projectToXML(p)).meta.north).toBeUndefined();
  });

  it.each([
    ['level mark bad x', '<levelmark id="q" x="a" y="0"/>', 'levelmark'],
    ['empty note', '<note id="q" x="0" y="0" text=" " size="0.3" rotation="0"/>', 'note'],
    ['bad size', '<note id="q" x="0" y="0" text="a" size="0" rotation="0"/>', 'note'],
  ])('rejects %s', (_, s, element) => {
    expect(parseErr(withEl(s))?.element).toBe(element);
  });
});
