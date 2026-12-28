/**
 * Whether what somebody has learned bears on a piece of work, and which of the
 * people free to take it that suits best.
 *
 * It compares words, so that a dispatch never waits on a model or sends a
 * brief anywhere. A word counts for more the fewer pieces of recent work use
 * it: "screen" is in half of a design project's briefs and "tidal" in one.
 * Volume never counts. A person is as good a fit as their best few items, so
 * somebody with forty notes doesn't beat somebody with the one that matters.
 */

export interface Learned {
  id: string;
  text: string;
  because?: string | null;
  /** The assignment it was learned in, which says what kind of work it is about: "Design the morning poster". */
  on?: string | null;
  /** The file or address it points at. */
  reference?: string | null;
  updatedAt: number;
}

export interface Familiar<T extends Learned = Learned> {
  characterId: string;
  items: readonly T[];
  /** Running, or stopped by the user: somebody else has to take this. */
  away?: boolean;
}

export interface Fit<T extends Learned = Learned> {
  characterId: string;
  /** What makes them suit it, best first. */
  because: T[];
  score: number;
}

const COMMON = new Set(`a about above after again all also an and any are as ask at back be because been before being below between both brief build but by came
can cannot change check come could current did do does doing done down each else end ensure even every find first fix follow for from front get give go
good had has have he help her here him his how i if implement in into is issue it its just keep know last leave let like look made make many may me might more most
much must my need new next no not note now of off on once one only onto open or other our out over own part people please project put read real
report right run said same say see send session she should show sit so some something start still such sure take task tell than that the their them then there
these they thing this those through time to too try two under until up update us use used user using very want was way we well were what when where whether which while who
why will with without work worker worked works would write yet you your`.split(/\s+/));

/** Enough to match "maps" with "map" and "flooding" with "floods", and no more. */
function stem(word: string): string {
  if (word.length <= 3) return word;
  let base = word.replace(/'s$/, '');
  if (base.length > 5) base = base.replace(/(?:ing|ed)$/, '');
  if (base.length > 4) base = base.replace(/ies$/, 'y').replace(/(?<=ss|sh|ch|x|z)es$/, '').replace(/(?<!s)s$/, '');
  if (base.length > 4) base = base.replace(/e$/, '');
  return base.replace(/([bdgklmnprt])\1$/, '$1');
}

/** The words that say what a text is about, each once. */
export function wordsOf(text: string): Set<string> {
  const words = new Set<string>();
  // Names in code are taken apart: `tideTable` and `tide-table` are both about tides and tables.
  for (const raw of text.replace(/([a-z\d])([A-Z])/g, '$1 $2').toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}']*/gu) ?? []) {
    if (raw.length < 3 || COMMON.has(raw) || /^\d+$/.test(raw)) continue;
    words.add(stem(raw));
  }
  return words;
}

/** A piece of work: each word of it, how much it says about what the work is (0 to 1), and which are its subject. */
export interface Work { words: ReadonlyMap<string, number>; subject: ReadonlySet<string> }

/** Words a subject can have and still be one. A longer opening is itself a brief. */
const SUBJECT = 25;
/** An opening of fewer words than this ("Hi there.") hasn't said what it is about yet, so the next sentence is read too. */
const OPENS = 5;

/**
 * What a piece of work is about: the line it was given, or how it opens, and
 * then the rest. A long brief touches on the phone, the backup and the
 * settings screen in passing, so what is only in its body counts for less the
 * more of it there is.
 */
export function workOf(task: string | null | undefined, brief: string): Work {
  const opening = brief.trim().split(/(?<=[.!?])\s+|\n+/), subject = wordsOf(task ?? '');
  while (!task?.trim() && opening.length && subject.size < OPENS) for (const word of wordsOf(opening.shift()!)) subject.add(word);
  const words = new Map<string, number>(), all = wordsOf(brief), rest = SUBJECT / Math.max(SUBJECT, all.size) / 2;
  for (const word of all) words.set(word, rest);
  for (const word of subject) words.set(word, Math.min(1, SUBJECT / subject.size));
  return { words, subject };
}

export type Weigh = (word: string) => number;

/** How much each word tells apart, from other pieces of work. A word none of them uses counts most. */
export function weighFrom(texts: readonly string[]): Weigh {
  const seen = new Map<string, number>();
  for (const text of texts) for (const word of wordsOf(text)) seen.set(word, (seen.get(word) ?? 0) + 1);
  const total = texts.length;
  return (word) => Math.log((total + 2) / ((seen.get(word) ?? 0) + 1)) / Math.log(total + 2);
}

const fileName = (reference: string): string => reference.split(/[/\\]/).filter(Boolean).at(-1) ?? reference;

/**
 * How much an item bears on the work, from 0. One shared word is a
 * coincidence, so it takes two, or the file itself being named.
 */
export function bearing(item: Learned, { words }: Work, weigh: Weigh): number {
  const about = wordsOf(`${item.text} ${item.on ?? ''}`), why = wordsOf(item.because ?? '');
  // A file's name is one thing and not several words. Every repository has a README, so that names nothing.
  const name = item.reference ? [...wordsOf(fileName(item.reference).replace(/\.\w+$/, ''))] : [];
  const named = name.length > 1 && name.every((word) => words.has(word)) ? Math.min(...name.map((word) => words.get(word)!)) : 0;
  let shared = 0, weight = 0;
  for (const [word, says] of words) {
    if (!about.has(word) && !why.has(word)) continue;
    shared += 1;
    weight += weigh(word) * says * (about.has(word) ? 1 : 0.5);
  }
  return shared >= 2 || named ? weight + 2 * named : 0;
}

/**
 * The least an item must bear on the work to count: about two words that few
 * other pieces of work use. Below it are pairs such as "layout" and "phone",
 * which most briefs in a design project share.
 */
export const BEARS = 1.2;
/**
 * The same for work somebody did before and kept nothing from, compared with
 * what they were asked then. Two briefs share more words than a brief and a
 * note do. Of 1,362 past dispatches with somebody free, 352 reached this, and
 * the person had touched one of the same files in 73% of those, against 52% for
 * anybody free. With another project's task put on top of the same brief, five
 * still did. At 1.5 it was 572, and 13 (28 December 2026).
 */
export const ALIKE = 2;
/** Fits this close are a tie, and whoever was here most recently comes. */
const TIE = 0.1;
/** Items past the third add nothing, so that volume doesn't. */
const COUNTED = 3;

/** Two words of the subject, or the file itself: a brief about payments that opens on "in the same hour" shares one with half of everything. */
function onSubject({ text, on, reference }: Learned, { subject }: Work): boolean {
  return [...wordsOf(`${text} ${on ?? ''} ${reference ? fileName(reference) : ''}`)].filter((word) => subject.has(word)).length >= 2;
}

/**
 * The items that bear on the work, the most relevant first, and the newer of
 * two alike. They have to be about its subject: something the end of a long
 * brief mentions in passing is no reason to put a memory in front of anybody.
 */
export function bearingOn<T extends Learned>(items: readonly T[], work: Work, weigh: Weigh, least = BEARS): { item: T; score: number }[] {
  return items
    .filter((item) => onSubject(item, work))
    .map((item) => ({ item, score: bearing(item, work, weigh) }))
    .filter(({ score }) => score >= least)
    .sort((a, b) => b.score - a.score || b.item.updatedAt - a.item.updatedAt || (a.item.id < b.item.id ? -1 : 1));
}

/**
 * Whoever suits the work, or null when a newcomer does as well as anybody.
 */
export function whoSuits<T extends Learned>(people: readonly Familiar<T>[], work: Work, weigh: Weigh, least = BEARS): Fit<T> | null {
  const fits = people.flatMap(({ characterId, items, away }) => {
    const bears = away ? [] : bearingOn(items, work, weigh, least).slice(0, COUNTED);
    if (!bears.length) return [];
    // The best item decides it; the next two settle who of two similar people knows more of it.
    const score = bears.reduce((sum, { score: one }, i) => sum + one / (i + 1) ** 2, 0);
    return [{ characterId, because: bears.map(({ item }) => item), score, lately: Math.max(...bears.map(({ item }) => item.updatedAt)) }];
  });
  if (!fits.length) return null;
  const best = Math.max(...fits.map(({ score }) => score));
  const [{ lately: _lately, ...chosen }] = fits.filter(({ score }) => score >= best * (1 - TIE))
    .sort((a, b) => b.lately - a.lately || b.score - a.score || (a.characterId < b.characterId ? -1 : 1));
  return chosen;
}

/** A brief that asks for an outside view, whether or not whoever sent it asked for somebody new. */
export const FRESH_EYES = /\b(?:second opinion|fresh eyes|refute|adversarial|devil.?s advocate|red[- ]?team|blind(?:ly)? (?:review|read|check|judge)|independent(?:ly)? (?:review|check|audit|verify))/i;
