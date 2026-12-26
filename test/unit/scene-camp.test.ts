import { describe, expect, it } from 'vitest';
import type { Dweller, Place } from '../../src/utils/project-places';
import { createKeeping } from '../../src/web/chat/components/Visualiser/Camp/keeping';
import { tentAt } from '../../src/web/chat/components/Visualiser/Camp/places';
import { type Bringing, type Company, createCompany, type Member } from '../../src/web/chat/components/Visualiser/Together/company';
import { groundFor } from '../../src/web/chat/components/Visualiser/Walking/ground';

const project = (dweller: Dweller = 'fox'): Place => ({ country: 'maple', dweller, crew: 0, camp: true });
const camp: Place = { country: 'maple', dweller: 'fox', crew: 0, near: { look: 0, view: 0, kit: 1, alone: true } };
const host = (over: Partial<Member> = {}): Member => ({ who: 0, place: 0, bearing: 'resting', habit: 'juggle', animal: 'fox', ...over });
const settled = (moon: boolean, phone: boolean, place: Place, member = host()): Company => {
  const company = createCompany(groundFor(moon, phone, place));
  company.update([member], 0, true, false);
  return company;
};
const views = [[false, true], [false, false], [true, true], [true, false]] as const;

describe('bringing something to the table', () => {
  it('has a clear way from the tent and from the shore, whatever lives there', () => {
    for (const [moon, phone] of views) for (const dweller of ['fox', 'owl', 'whale', 'tortoise', 'octopus', 'crane'] as const) for (const how of ['camp', 'founded'] as const) {
      const company = settled(moon, phone, project(dweller)), home = company.parts(0)[0];
      const down = company.bring({ id: 'a', how, what: 'carving' }, 0);
      expect(down, `${moon} ${phone} ${dweller} ${how}`).toBeGreaterThan(1);
      const [first] = company.parts(0);
      if (how === 'camp') expect(Math.hypot(first.x - tentAt(moon, phone)[0], first.y - tentAt(moon, phone)[1])).toBeLessThan(20);
      expect(company.bringing(down! - 0.1)).toBe(true);
      expect(company.bringing(down! + 0.1)).toBe(false);
      // Set down, they are at the table and no longer on their way to it.
      expect(company.parts(down! + 0.1)[0].place).toBe(0);
      let [last] = company.parts(down!);
      for (let sec = down!; sec < down! + 14; sec += 0.25) [last] = company.parts(sec);
      expect([last.x, last.y]).toEqual([home.x, home.y]);
    }
  });

  it('is set down facing the stump at a camp', () => {
    for (const [moon, phone] of views) {
      const company = settled(moon, phone, camp, host({ place: 1 })), down = company.bring({ id: 'a', how: 'earned', what: 'carving' }, 0)!;
      expect(company.parts(down - 0.2)[0]).toMatchObject({ face: 'right', doing: { kind: 'place', holds: 'carving' } });
    }
  });
});

describe('a habit', () => {
  const does = (member: Member): boolean => { const company = settled(false, true, project(), member); return Array.from({ length: 80 }, (_, i) => company.parts(i / 2)[0].doing?.kind).includes('habit'); };
  it('is for a quiet moment, never for the middle of a turn or a question', () => {
    expect(does(host())).toBe(true);
    expect(does(host({ bearing: 'waiting' }))).toBe(true);
    expect(does(host({ bearing: 'working', activity: 'make' }))).toBe(false);
    expect(does(host({ bearing: 'asking' }))).toBe(false);
  });
});

describe('what somebody carries', () => {
  const uses = (company: Company, from: number, who = 0): (string | undefined)[] => Array.from({ length: 120 }, (_, i) => company.parts(from + i / 2).find(({ id }) => id === who)?.doing?.uses);

  it('is seen in use when they really go back to it, once, and in the middle of work', () => {
    const working = host({ bearing: 'working', activity: 'make', carries: ['casebook', 'checklist'], consulted: { at: 1, uses: 'casebook' } }), company = settled(false, true, project(), working);
    // It was before anybody looked.
    expect(new Set(uses(company, 0))).toEqual(new Set([undefined]));
    company.update([{ ...working, consulted: { at: 2, uses: 'checklist' } }], 60, false, false);
    const seen = uses(company, 60);
    expect(new Set(seen)).toEqual(new Set([undefined, 'checklist']));
    expect(seen.slice(seen.lastIndexOf('checklist') + 1).length).toBeGreaterThan(60);
  });

  it('is taken out in turn in a quiet moment, by a worker too', () => {
    const company = createCompany(groundFor(false, true, project()));
    company.update([host({ bearing: 'working' }), { who: 3, place: 3, bearing: 'resting', carries: ['sketchbook', 'album'] }], 0, true, true);
    expect(new Set([...uses(company, 0, 3), ...uses(company, 60, 3), ...uses(company, 120, 3)])).toEqual(new Set([undefined, 'sketchbook', 'album']));
  });
});

describe('what stands on the table', () => {
  const brings: Bringing = { id: 'conv 1', how: 'camp', what: 'carving' }, watched = { goesOn: false, watched: true, still: false };
  const standing = (keeping: ReturnType<typeof createKeeping>, company: Company, sec: number | null) => { keeping.start(company, sec); return keeping.stands(company, company.parts(sec), sec); };

  it('is brought once, and is simply there the next time', () => {
    const keeping = createKeeping(), company = settled(false, true, project());
    keeping.update('carving', brings, watched);
    expect(keeping.waits()).toBe(true);
    // Looking away before they have set out only holds it up.
    keeping.update('carving', brings, { goesOn: true, watched: false, still: false });
    expect(keeping.waits()).toBe(true);
    expect(standing(keeping, company, 0)).toBeUndefined();
    expect(standing(keeping, company, 30)).toEqual({ what: 'carving', shows: 1 });
    keeping.update('carving', brings, watched);
    expect(keeping.waits()).toBe(false);
    expect(standing(keeping, settled(false, true, project()), 0)).toEqual({ what: 'carving', shows: 1 });
  });

  it('is there from the start for somebody who asked for less motion', () => {
    const keeping = createKeeping();
    keeping.update('carving', brings, { goesOn: false, watched: true, still: true });
    expect(keeping.waits()).toBe(false);
    expect(standing(keeping, settled(false, true, project()), null)).toEqual({ what: 'carving', shows: 1 });
  });

  it('has the lantern of a new project go once nobody needs it', () => {
    const keeping = createKeeping(), company = settled(false, true, project());
    keeping.update('light', undefined, watched);
    expect(standing(keeping, company, 0)?.what).toBe('light');
    keeping.update(undefined, undefined, { ...watched, goesOn: true });
    expect(standing(keeping, company, 1)).toEqual({ what: 'light', shows: 1 });
    expect(standing(keeping, company, 3)).toBeUndefined();
  });
});
