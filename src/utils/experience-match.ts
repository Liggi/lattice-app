/**
 * Who has done the kind of work a new brief is likely to turn into, judged by
 * the tools and file types their past assignments really used, and not by the
 * words of anybody's notes (`familiar-fit.ts` does that).
 *
 * Which kinds a brief leads to is learned from earlier briefs and what came of
 * them: a fixed list of keywords did little better than chance when replayed
 * over past assignments, and this did well (26 December 2026). All of it is
 * arithmetic on what it is given, so nothing is read, written or sent.
 */
import { wordsOf } from './familiar-fit.js';
import { programOf, shellCommands } from './shell-commands.js';
import { toolKinds } from './work-activity.js';

export const FIELDS = ['browser', 'interface', 'code', 'jvm', 'data', 'databases', 'testing', 'operations', 'pictures', 'messages', 'research'] as const;
export type Field = (typeof FIELDS)[number];
/** How much there is of each field, in the order of `FIELDS`. */
export type Mix = readonly number[];

const BY_EXTENSION = new Map<string, Field>(Object.entries({
  interface: 'tsx jsx css scss html svg svelte vue', code: 'ts mts cts js mjs cjs', jvm: 'kt java', data: 'py ipynb csv jsonl parquet',
  databases: 'sql', operations: 'sh yaml yml toml tf', pictures: 'png jpg jpeg webp gif',
}).flatMap(([field, endings]) => endings.split(' ').map((ending): [string, Field] => [ending, field as Field])));
const BY_PROGRAM = new Map<string, Field>(Object.entries({
  databases: 'sqlite3 psql bq duckdb mysql', operations: 'launchctl systemctl docker tailscale lsof kill pkill ssh scp kubectl gcloud terraform brew netstat',
  pictures: 'sips ffmpeg convert magick',
}).flatMap(([field, programs]) => programs.split(' ').map((program): [string, Field] => [program, field as Field])));
const TEMP = /^(?:\/private)?\/tmp\//, FILE = /^[\w.@~/-]+\.(\w{1,7})$/;
const TEST = /(?:^|\/)(?:tests?|__tests__|spec)\/|[._-](?:test|spec|check)\.\w+$|(?:^|\/)test_\w+\.py$/;

/** The fields one step of somebody's work was in. Most steps, such as reading a note or looking at a diff, are in none. */
export function fieldsOf(name: string, input: Record<string, unknown>): Set<Field> {
  const fields = new Set<Field>(), command = typeof input.command === 'string' ? input.command : '', runs = command ? shellCommands(command) : [];
  if (/^mcp__(?:chrome|playwright)/.test(name)) fields.add('browser');
  else if (/^mcp__.*(?:slack|linear|notion|gmail|calendar|drive)/i.test(name)) fields.add('messages');
  if (/^(?:WebSearch|WebFetch)$/.test(name)) fields.add('research');
  if (/view_?image|screenshot/i.test(name)) fields.add('pictures');
  if (toolKinds(name, input).includes('check')) fields.add('testing');
  const paths = [input.file_path, ...(Array.isArray(input.changes) ? (input.changes as { path?: unknown }[]).map((change) => change?.path) : []), ...runs.flatMap(({ words, writes }) => [...words.slice(1), ...writes])];
  for (const path of paths) {
    const ending = typeof path === 'string' && !TEMP.test(path) ? FILE.exec(path)?.[1].toLowerCase() : undefined, field = ending && BY_EXTENSION.get(ending);
    if (field) fields.add(field);
    if (field && TEST.test(path as string)) fields.add('testing');
  }
  for (const run of runs) {
    const field = BY_PROGRAM.get(programOf(run));
    if (field) fields.add(field);
    if (run.words.some((word) => /\bplaywright\b/.test(word))) fields.add('browser');
  }
  return fields;
}

const total = (mix: Mix): number => mix.reduce((sum, n) => sum + n, 0);
const none = (): number[] => FIELDS.map(() => 0);
/** Shares that add up to 1, of how many steps were in each field. A hundred steps in one count for more than ten, and not for ten times more. */
export function sharesOf(steps: Mix): number[] {
  const logs = steps.map((n) => Math.log1p(n)), all = total(logs);
  return logs.map((n) => (all > 0 ? n / all : 0));
}
/** The biggest, or null of nothing. */
export const mainOf = (mix: Mix): Field | null => (total(mix) > 0 ? FIELDS[mix.indexOf(Math.max(...mix))] : null);
export function meanOf(mixes: readonly Mix[]): number[] {
  const sum = none();
  for (const mix of mixes) mix.forEach((n, i) => { sum[i] += n / mixes.length; });
  return sum;
}
export function likeness(a: Mix, b: Mix): number {
  const size = Math.sqrt(total(a.map((n) => n * n)) * total(b.map((n) => n * n)));
  return size > 0 ? total(a.map((n, i) => n * b[i])) / size : 0;
}

/** An earlier assignment: the words it was given in, and the shares of what came of it. */
export interface Past { words: Brief; shares: Mix }
export interface Brief { task: ReadonlySet<string>; rest: ReadonlySet<string> }
/** Only how a brief opens. The replays the numbers below are from read this much. */
export function briefOf(task: string | null | undefined, brief: string): Brief {
  const first = [...wordsOf(task ?? '')].slice(0, 40), rest = [...wordsOf(brief.slice(0, 4000))].filter((word) => !first.includes(word)).slice(0, 120);
  return { task: new Set(first), rest: new Set(rest) };
}

/**
 * The mix of work a brief is likely to lead to, or null when hardly a word of
 * it has been seen before. Each word speaks for what followed it before, over
 * and above what usually follows, and a word half of all briefs have says little.
 */
export function expect({ task, rest }: Brief, past: readonly Past[]): number[] | null {
  const usual = meanOf(past.map(({ shares }) => shares)), found = none();
  let known = 0;
  for (const [word, says] of [...[...task].map((each) => [each, 2.5] as const), ...[...rest].map((each) => [each, 1] as const)]) {
    const having = past.filter(({ words }) => words.task.has(word) || words.rest.has(word));
    if (having.length < 2) continue;
    known += 1;
    const rare = Math.log((past.length + 2) / (having.length + 1)) / Math.log(past.length + 2), sum = none();
    for (const { shares } of having) shares.forEach((n, i) => { sum[i] += n; });
    sum.forEach((n, i) => { found[i] += says * rare ** 2 * Math.max(0, (n + 5 * usual[i]) / (having.length + 5) - 0.6 * usual[i]); });
  }
  return known >= KNOWN && total(found) > 0 ? found.map((n) => n / total(found)) : null;
}

/** Fewer words than this seen before, and what a brief leads to is a guess. */
const KNOWN = 5;
/**
 * How like the work expected somebody's own has to be, and how many of
 * everybody may be that like it before nobody stands out and a newcomer does as
 * well. A bar on likeness alone lets nearly everything through once there are
 * enough people for somebody to be close. Over 242 past assignments, with the
 * 42 people there were on average, these brought somebody back for 17%.
 */
export const LIKE = 0.8, FEW = 1 / 3;
/** This near the best is as good, and whoever has been suggested least comes, so that one person doesn't get everything. */
const AS_GOOD = 0.1;

export interface Experienced { id: string; shares: Mix; /** In no session that is still out. */ free: boolean; /** How often they have been suggested lately. */ suggested: number; /** When they last worked. */ lastAt: number }
export type Verdict = 'match' | 'many-alike' | 'nobody-close' | 'nobody-free' | 'nobody-yet';
export interface Choice { verdict: Verdict; /** Who comes, and only for a match. */ person?: Experienced; /** How like the work expected their own is, or the nearest person's. */ like: number; /** How many people are as like it as it takes. */ alike: number; /** Whoever is nearest, before anybody is ruled out. */ nearest?: Experienced }

/** Who suits the work expected, or why nobody comes. */
export function choose(expected: Mix, people: readonly Experienced[]): Choice {
  const each = people.map((person) => ({ person, like: likeness(expected, person.shares) })).sort((a, b) => b.like - a.like || (a.person.id < b.person.id ? -1 : 1));
  const alike = each.filter(({ like }) => like >= LIKE), free = alike.filter(({ person }) => person.free), nearest = each[0]?.person, like = each[0]?.like ?? 0;
  const verdict = each.length === 0 ? 'nobody-yet' : alike.length === 0 ? 'nobody-close' : alike.length > 1 && alike.length > each.length * FEW ? 'many-alike' : free.length === 0 ? 'nobody-free' : 'match';
  if (verdict !== 'match') return { verdict, like, alike: alike.length, nearest };
  const [chosen] = free.filter((one) => one.like >= free[0].like - AS_GOOD)
    .sort(({ person: a }, { person: b }) => a.suggested - b.suggested || a.lastAt - b.lastAt || (a.id < b.id ? -1 : 1));
  return { verdict, person: chosen.person, like: chosen.like, alike: alike.length, nearest };
}
