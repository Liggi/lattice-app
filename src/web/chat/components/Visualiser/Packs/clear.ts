/** Moves what is over somebody's head to one side where it would be over somebody else's face, or over what is over their head. */
import type { Part } from '../Crew/actors';
import { headroom } from '../Crew/portrait';
import { lookOf } from '../Elsewhere/dress';

/** Half of a bubble, and of a head with what is on it. */
const BUBBLE = 10, HEAD = 9;
/** The furthest it goes is where its stem still starts over the head it belongs to. */
const STEPS = [0, 4, -4, 8, -8, 12, -12, 15, -15];

export type Aside = (parts: readonly Part[], width: number, still: boolean) => readonly Part[];
/** Keeps where each of them has got to, because they slide there. */
export function createAside(): Aside {
  const at = new Map<number, number>();
  return (parts, width, still) => {
    const set: { x: number; y: number }[] = [];
    const shown = parts.map((a) => {
      if (a.place < 0 || a.bearing === 'asking' || (!a.activity && !a.unheard && !a.doing)) return a;
      const y = a.y - 45 - headroom(lookOf(a.id));
      const over = (dx: number): number => {
        const x = a.x + dx;
        let sum = x < BUBBLE || x > width - BUBBLE ? 40 : 0;
        for (const b of parts) if (b !== a) {
          const top = b.y - 32 - headroom(lookOf(b.id));
          sum += Math.max(0, BUBBLE + HEAD - 3 - Math.abs(x - b.x)) * Math.max(0, Math.min(y + 13, b.y - 13) - Math.max(y - 10, top));
        }
        for (const b of set) sum += Math.max(0, BUBBLE * 2 - 1 - Math.abs(x - b.x)) * Math.max(0, 20 - Math.abs(y - b.y));
        return sum;
      };
      const costs = STEPS.map((dx) => over(dx) + Math.abs(dx) / 10), aim = STEPS[costs.indexOf(Math.min(...costs))];
      const was = at.get(a.id), now = was === undefined || still ? aim : was + Math.sign(aim - was) * Math.min(1, Math.abs(aim - was));
      at.set(a.id, now);
      set.push({ x: a.x + now, y });
      return now ? { ...a, x: a.x + now } : a;
    });
    for (const id of [...at.keys()]) if (!parts.some((a) => a.id === id && a.place >= 0)) at.delete(id);
    return shown;
  };
}
