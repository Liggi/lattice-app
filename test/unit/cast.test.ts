/** Who somebody new is drawn as, and what a version with fewer people in it makes of them. */
import { describe, expect, it } from 'vitest';
import { CAST, drawnAs, faceFor, FIGURES, ORIGINALS, type Seen } from '../../src/utils/cast.js';

/** Meets people one at a time, each in a project of six. */
function meet(count: number, seen: Seen[] = []): Seen[] {
  for (let n = 0; n < count; n++) {
    const project = Math.floor(n / 6), here = seen.map((each, i) => ({ ...each, here: Number(i >= seen.length - (n - project * 6)) }));
    seen.push({ who: faceFor(here), visits: 1, last: seen.length + 1, here: 0 });
  }
  return seen;
}

describe('who somebody new is drawn as', () => {
  it('has more than a hundred to choose from, no two of them made up the same', () => {
    expect(CAST).toBeGreaterThanOrEqual(100);
    expect(new Set(FIGURES.map((figure) => [figure.hat ?? figure.hair, figure.hatCloth ?? figure.tint].join())).size).toBe(FIGURES.length);
  });

  it('is somebody nobody else is until everybody has been, and then nobody who has been in the project', () => {
    const seen = meet(CAST);
    expect(new Set(seen.map(({ who }) => who)).size).toBe(CAST);
    const here = new Set(seen.slice(0, 40).map(({ who }) => who));
    expect(faceFor(seen.map((each, i) => ({ ...each, here: Number(i < 40) })))).toBe(seen[40].who);
    // Everybody has been here: still somebody.
    expect(faceFor(seen.map((each) => ({ ...each, here: 1 })))).toBe(seen[0].who);
    expect(here.has(seen[40].who)).toBe(false);
  });

  it('is not somebody who keeps coming back, while there is anybody who has only been once', () => {
    const seen = meet(CAST).map((each, i) => ({ ...each, visits: i < CAST - 1 ? 3 : 1 }));
    expect(faceFor(seen)).toBe(seen[CAST - 1].who);
    // Of two with the same face, the one better known counts.
    expect(faceFor([...seen, { ...seen[CAST - 1], visits: 9 }])).toBe(seen[0].who);
  });

  it('is unlike the others in a project, who have no two heads of the same shape', () => {
    const shape = (who: number): string => { const figure = FIGURES[who - ORIGINALS]; return figure ? figure.hat ?? figure.hair : `first ${who}`; };
    const seen = meet(ORIGINALS * 6);
    for (let i = 0; i < seen.length; i += 6) expect(new Set(seen.slice(i, i + 6).map(({ who }) => shape(who))).size).toBe(6);
  });

  it('is who they were before there were more, where a newer version has given them somebody this one does not have', () => {
    expect(drawnAs({ look: 4 })).toBe(4);
    expect(drawnAs({ look: 4, figure: 60 })).toBe(60);
    expect(drawnAs({ look: 4, figure: CAST })).toBe(4);
  });
});
