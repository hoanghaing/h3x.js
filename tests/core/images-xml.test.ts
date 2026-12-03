// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { H3xParseError } from '../../src/core/errors';
import { projectFromXML } from '../../src/core/xml/parse';
import { projectToXML } from '../../src/core/xml/serialize';
import { oneRoomFloor } from '../fixtures/floors';
import type { Project } from '../../src/core/types';

const big = 'data:image/png;base64,' + 'A'.repeat(200_000) + '+/=';
function project(): Project {
  const f = oneRoomFloor();
  f.images.i1 = {
    id: 'i1',
    href: big,
    x: 1,
    y: 2,
    width: 8,
    height: 6,
    rotation: 15,
    opacity: 0.4,
    locked: true,
  };
  f.images.i2 = {
    id: 'i2',
    href: 'plans/old.jpg?a=1&b=2',
    x: 0,
    y: 0,
    width: 1,
    height: 1,
    rotation: 0,
    opacity: 0.5,
  };
  return { version: 1, unit: 'm', meta: { name: 't', created: '' }, floors: [f] };
}
const parseErr = (s: string): H3xParseError | undefined => {
  try {
    projectFromXML(projectToXML(project()).replace('</floor>', `${s}</floor>`));
  } catch (e) {
    return e as H3xParseError;
  }
  return undefined;
};

describe('image XML', () => {
  it('round-trips images, large data URLs and URLs with &', () => {
    const xml = projectToXML(project());
    const back = projectFromXML(xml);
    expect(back.floors[0]!.images).toEqual(project().floors[0]!.images);
    expect(projectToXML(back)).toBe(xml);
  });

  it.each([
    ['empty href', '<image id="q" href="" x="0" y="0" width="1" height="1"/>'],
    ['zero width', '<image id="q" href="a.png" x="0" y="0" width="0" height="1"/>'],
    ['bad opacity', '<image id="q" href="a.png" x="0" y="0" width="1" height="1" opacity="2"/>'],
  ])('rejects %s', (_, s) => {
    expect(parseErr(s)?.element).toBe('image');
  });
});
