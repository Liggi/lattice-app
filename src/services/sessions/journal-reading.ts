/**
 * What a model is asked about one finished assignment, and what is kept of its
 * answer (types/journal.ts).
 *
 * The answer is checked here and not trusted: a passage has to be in the
 * report it is said to be from, a name or number in the sources, and what came
 * of something has to be later than it and tied to it by words somebody wrote.
 * What fails is dropped, and the rest stands without it.
 */
import { HABIT_MARKS, type HabitMark, type JournalAfter, PICTURES, type Picture } from '../../types/journal.js';
import { TRAITS } from '../../types/character.js';
import { parseJson } from '../../utils/json.js';
import { unsupportedDetails } from '../insights/human-input.js';
import { userName } from '../user-profile.js';
import type { Assignment, Report, Told } from './journal-evidence.js';
import { hasSecret } from './reference-files.js';

/** Raised when what is asked or kept changes enough that finished work should be read again. */
export const READING = 1;
/**
 * How many separate pieces of work a recurring choice has to be on. With two,
 * somebody read for one nearly always had one, down to which phone width they
 * tried (all six read on 27 December 2026); with three, two of the six did.
 */
export const RECURS = 3;
/** How many pieces of work some examples are from. One is often given out as several assignments, and an assignment counts for one piece at most. */
export const piecesIn = (on: readonly { conversationId: string; from: number; piece?: number }[]): number =>
  new Set(new Map(on.map(({ conversationId, from, piece }) => [`${conversationId} ${from}`, piece])).values()).size;

/** Something kept already, from this project, that this work may have carried on. */
export interface Earlier { id: string; at: number; characterId: string; name: string; line: string; limit: string | null; quote: string; picture: Picture | null; settled: boolean; conversationId: string; from: number; since: { kind: JournalAfter['kind']; name: string; line: string }[] }
/** A note of theirs from other work, which they said this work went by. */
export interface Used { itemId: string; text: string; title: string | null; seq: number; learnedAt: number; conversationId: string }
export interface Evidence {
  assignment: Assignment;
  name: string;
  told: Told[];
  reports: Report[];
  /** Up to and including this report it was read before: what is new has to rest on a later one. */
  readTo: number;
  earlier: Earlier[];
  used: Used[];
  /** Everybody the words mention by session, by name. */
  people: Map<string, string>;
}

export interface ReadMoment { title: string; line: string; short: string; limit: string | null; seq: number; at: number; quote: string; picture: Picture | null; settled: boolean }
export interface ReadAfter { of: string; kind: Exclude<JournalAfter['kind'], 'used-again'>; line: string; short: string; mine: number | null; seq: number; at: number; quote: string; settled: boolean; clears: boolean }
/** `of` is the entry it goes under, or `found` one to write for it. */
export interface ReadUse { itemId: string; of: string | null; found: Pick<ReadMoment, 'title' | 'line' | 'short' | 'limit' | 'picture' | 'quote'> | null; line: string; seq: number; at: number; quote: string }
export interface Reading { moments: ReadMoment[]; after: ReadAfter[]; used: ReadUse[]; refused: string[] }

/** The user reads about their own project, so a line speaks to them. */
const TO_READER = (user: string): string => `- ${user} is who reads this, so in everything but a quote write “you” and “your” for ${user}: “as you asked”, not “as ${user} asked”.`;

/** What the sheet has room for on a 390px phone. */
const MOST = { title: 32, line: 130, short: 68, limit: 130, quote: 260, did: 145 };

export function journalPrompt({ assignment, name, told, reports, readTo, earlier, used, people }: Evidence): { system: string; user: string } {
  const first = name.split(' ')[0], user = userName();
  const system = [
    `${user} works with a cast of agents, each a character with a name. When ${user} opens a character’s sheet, a short journal shows particular things that character did which are worth remembering, and what came of them. You read one assignment and decide what, if anything, goes in it. ${user} reads it on a phone, long after, with no memory of the work and no knowledge of its code words.`,
    '',
    `${user} put it this way: “I want these characters to be discovered, but I don't want to … add artificial distinctiveness where none exists (or implied progression where there is actually no progression).” So an empty answer is a good answer, and most routine work should get one. What is here has to be true, and has to be theirs.`,
    '',
    'Answer with one JSON object and nothing else:',
    '{"moments": [...], "after": [...], "used": [...]}',
    '',
    '## moments',
    'A particular thing they found out, settled or made that somebody would tell another person about: a cause nobody expected, a problem others would have met, a result that changed what was done next, a surprising measurement, a mistake of their own whose cause or repair is worth telling, a decision to leave something alone and why. Usually none or one for an assignment, and two only when they are separate stories.',
    'It isn’t a moment that they finished the task, ran checks that passed, fixed what they were told to fix as they were told, wrote a report, or were careful. Nor is a small thing that nobody did anything about and nothing hung on. If the sentence would fit most agents given this task, leave it out.',
    `It has to show something of ${first}: what they noticed, judged, chose or got wrong. That they built, released, moved or delivered something is not that by itself, and neither is what a story, picture or design they made contains. A piece they made belongs here only for a decision in it that was theirs and that somebody would ask them about, and then the line tells the decision and why, not the plot.`,
    'Don’t write again what the journals below already tell, whoever’s it is, unless this work changed the answer. More of the same finding, or another effect of the same fix, goes under it as what came after.',
    'Prefer what matters to people using the thing over what happened inside the tools.',
    '- "report": the report it rests on, such as "R3".',
    `- "quote": one passage of up to ${MOST.quote} characters copied exactly from that report, in whole sentences where it has them, that by itself shows the line is true. No joining of separate passages. Choose the plainest sentence that does: not code, file names, a table row or a list of figures, when the report says it in words somewhere else, and at least a full sentence when it doesn’t.`,
    `- "title": what the work was about, in one to four ordinary words, such as "Phone answers" or "Slow opens".`,
    `- "line": what ${first} did and what it showed, in one or two short plain sentences, at most ${MOST.line - 10} characters, naming them as ${first}. Past tense. Say it as you would aloud to a friend who doesn’t know the project. No code names, file names, versions or jargon.`,
    `- "short": the same as a row in a list, at most ${MOST.short - 8} characters, starting with the verb and without the name.`,
    '- "limit": a short plain sentence that the reader would believe something false without: people didn’t get it though the line sounds as if they did, or somebody else found it first. At most 100 characters. Usually null. How it was tested, on how many machines, and what is still open are ordinary and don’t belong here, and if a word in the line itself can say it (“in a trial”), put it there.',
    `- "picture": what to draw beside it, only when the moment is plainly about that thing itself, otherwise null. One of: ${Object.entries(PICTURES).map(([id, when]) => `"${id}" (${when})`).join(', ')}.`,
    '- "settled": true when the report says the problem was put right or the question answered, false when it was only found.',
    '',
    '## after',
    'You are given what the journals of this project hold so far, each with an id. Say when this assignment is what came of one of them. That needs words that tie the two together: they were asked to act on that very finding, or their report says they did. Being about the same screen or subject isn’t enough, and neither is having read it, agreed with it, left it as it was or done something else of the same kind. What was done has to be done to the very thing the entry tells of. One event is one line: when it bears on several entries, put it under the one it answers most, and don’t repeat what an entry already has under it.',
    '- "of": its id.',
    `- "kind": "carried-on" when ${first} acted on something another character found or made. "followed-up" when it was ${first}’s own and they took it further. "live" when the thing itself was released to the people it is for, and not merely a trial or a private build. "replaced" only when what the journal says no longer stands: it was undone, dropped for something else or turned out wrong. Putting right a problem somebody found is "carried-on" or "followed-up".`,
    `- "line": what ${first} did with it, in one plain sentence of at most ${MOST.line - 10} characters, starting with the verb and without the name.`,
    `- "short": the same as a row in a list, at most ${MOST.short - 8} characters, starting with the verb.`,
    '- "mine": when one of the moments you wrote above tells this same thing, its place in that list, counting from 1. Otherwise null.',
    '- "report" and "quote": as above, showing what was done to that very thing.',
    '- "tie": {"where": "B2" or "R3", "quote": words copied exactly from there that show it was this finding they worked from}.',
    '- "settled": whether the problem has been put right now.',
    '- "clears": true when the entry has a limit and it no longer holds after this, such as “not released” once it is released.',
    '',
    '## used',
    `Only when you are given notes ${first} kept from other work and marked as used in this one. For each: {"note": "N1", "of": the id of the journal entry that tells the same finding, or null, "found": when there is none, {"title", "line", "short", "limit", "picture", "quote"} as for a moment, telling what the note says they had found, with its passage copied from the note, "did": what they did with it here, as one plain sentence starting with the verb, "report" and "quote": where a report shows that}. Leave a note out when no report shows what they did with it.`,
    '',
    '## Keeping it true',
    `- Credit. The reports often retell what somebody else found, asked for or decided. Only what ${first} did is theirs, and what ${user} or a colleague asked for was their idea. When in doubt about whose it was, leave it out.`,
    `- Tell what they did and leave the reader to judge it. Where a mistake was theirs, say what went wrong and what they then did about it: “${first} stopped the four copies of the program they had left running”, not that they owned up to them, admitted it or were honest. That they said so is no story, so when that is all there is, leave it out. The same goes for calling anything they did brave, careful or thoughtful.`,
    '- Claim no more than the report. If it was a trial, a mock or one run, the line can’t read as if people got it. One thing after another isn’t a cause. Never say or imply that somebody learned, improved, grew or got better at something.',
    '- When a later report takes something back or finds it was wrong, the later one is how it is. Don’t write the earlier one as a moment as though it stood.',
    '- Every number and name has to be in the sources, and be right for what the sentence says.',
    `- Never include anything private about ${user} or other people beyond the work itself: health, money, relationships, opinions about colleagues, addresses, accounts or keys. If the moment can’t be told without it, leave the moment out.`,
    '- Write people as “they” unless the sources say otherwise.',
    TO_READER(user),
  ].join('\n');
  const called = (id: string | null): string => (id && people.get(id)) || 'a colleague';
  const parts = [
    `The character is ${name}. The assignment: ${assignment.title}`,
    ...(people.size > 0 ? ['', 'Who the ids in the text are:', ...[...people].map(([id, who]) => `${id} is ${who}`)] : []),
    ...(earlier.length > 0 ? ['', '# What the journals hold so far', ...earlier.map((each, i) => `M${i + 1} (${each.name}${each.conversationId === assignment.conversationId && each.from === assignment.from ? ', from this same assignment' : ''}): ${each.line}${each.limit ? ` Its limit: ${each.limit}` : ''} In their words: “${each.quote}”${each.since.map(({ kind, name: who, line }) => ` Under it already, ${kind} by ${who}: ${line}`).join('')}`)] : []),
    '', '# What they were asked and told',
    ...told.flatMap(({ by, sender, text }, i) => ['', `<message id="B${i + 1}" from="${by === 'user' ? user : by === 'coordinator' ? 'the coordinator they work for' : called(sender)}">`, text, '</message>']),
    '', '# What they reported',
    ...reports.flatMap(({ seq, text }, i) => ['', `<report id="R${i + 1}"${seq <= readTo ? ' read="already"' : ''}>`, text, '</report>']),
    ...(used.length > 0 ? ['', '# Notes of theirs from other work that they marked as used in this one', ...used.map(({ text, title }, i) => `N${i + 1}${title ? ` (kept on: ${title})` : ''}: ${text}`)] : []),
    ...(readTo > 0 ? ['', 'The reports marked as read already have had their moments written. Everything new has to rest on one that isn’t marked.'] : []),
  ];
  return { system, user: parts.join('\n') };
}

/** Quotation marks, spaces and markdown as anybody might write them. */
const plain = (text: string): string => text.replace(/[‘’]/g, '\'').replace(/[“”]/g, '"').replace(/[*_`]+/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\s+/g, ' ').trim().toLowerCase();
export const isIn = (quote: string, text: string): boolean => plain(quote).length > 0 && plain(text).includes(plain(quote));
/** As it reads on the page, which shows a quotation as plain words. */
const shown = (quote: string): string => quote.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\*\*|__|`/g, '').replace(/^(?:[\s>#-]|\[\d+\]\s)+/, '').replace(/\s+/g, ' ').trim();

/** Words for getting better, which nothing here can show. */
const PROGRESS = /\b(learn(s|ed|t|ing)?|improv(es|ed|ing) (at|as)|gr(ew|own|owing) (as|into|in)|got better|better at|matur(ed|ing)|mastered|levell?ed)\b/i;

export function objectOf(answer: string): Record<string, unknown> | null {
  const start = answer.indexOf('{'), end = answer.lastIndexOf('}');
  if (start < 0 || end < start) return null;
  try { return parseJson(answer.slice(start, end + 1)) as Record<string, unknown>; } catch { return null; }
}
const listIn = (from: Record<string, unknown>, key: string): Record<string, unknown>[] => (Array.isArray(from[key]) ? (from[key] as unknown[]).filter((each): each is Record<string, unknown> => typeof each === 'object' && each !== null) : []);
const words = (value: unknown): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');
const pictureOf = (value: unknown): Picture | null => (typeof value === 'string' && value in PICTURES ? value as Picture : null);
/** Names and numbers that aren't in the sources, a sentence at a time: the capital a sentence starts with doesn't make a name. */
const unsupported = (text: string, source: string): string[] => text.split(/(?<=[.!?:])\s+/).flatMap((sentence) => unsupportedDetails(sentence, source));
const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** What is right in an answer, and what was wrong with the rest. Null when it isn't an answer at all. */
export function readJournal(answer: string, { assignment, name, told, reports, readTo, earlier, used: notes, people }: Evidence): Reading | null {
  const given = objectOf(answer);
  if (!given) return null;
  const refused: string[] = [], source = [name, ...people.values(), userName(), assignment.title, ...told.map(({ text }) => text), ...reports.map(({ text }) => text), ...notes.map(({ text }) => text)].join('\n');
  const reportAt = (id: unknown): Report | undefined => reports[Number(/^R(\d+)$/.exec(words(id))?.[1]) - 1];
  /** The report and passage something rests on, or what is wrong with them. */
  const rests = (each: Record<string, unknown>): { report: Report; quote: string } | string => {
    const report = reportAt(each.report), quote = words(each.quote);
    if (!report) return 'it names no report';
    if (report.seq <= readTo) return 'it rests on a report that was read before';
    if (!isIn(quote, report.text)) return 'its passage isn’t in the report';
    if (/^\||\s\|\s/.test(quote)) return 'its passage is a row of a table';
    return quote.length > MOST.quote ? 'its passage is too long' : { report, quote: shown(quote) };
  };
  const wrong = (text: string, most: number): string | null => (!text ? 'it has no words' : text.length > most ? `“${text}” is too long`
    : PROGRESS.test(text) ? `“${text}” says they got better` : hasSecret(text) || /\bconv-[\w-]{6,}/.test(text) ? 'it has something in it that isn’t for reading'
      : unsupported(text, source).length > 0 ? `${unsupported(text, source).join(', ')} isn’t in the sources` : null);
  const keep = <T>(what: string, each: Record<string, unknown>, texts: [string, number][], make: (on: { report: Report; quote: string }) => T | string): T[] => {
    const on = rests(each), bad = typeof on === 'string' ? on : texts.map(([text, most]) => wrong(text, most)).find((it) => it !== null) ?? (hasSecret(on.quote) ? 'its passage has a secret in it' : null);
    const made = bad ?? make(on as { report: Report; quote: string });
    if (typeof made !== 'string') return [made];
    refused.push(`${what}: ${made}`);
    return [];
  };

  const places = new Map<number, number>();
  const moments = listIn(given, 'moments').flatMap((each, i) => {
    const title = capital(words(each.title)), line = capital(words(each.line)), short = capital(words(each.short)).replace(/\.$/, ''), limit = words(each.limit);
    const kept = keep<ReadMoment>('moment', each, [[title, MOST.title], [line, MOST.line], [short, MOST.short], ...(limit ? [[limit, MOST.limit] as [string, number]] : [])], ({ report, quote }) => ({
      title, line, short, limit: limit ? capital(limit) : null, seq: report.seq, at: report.at, quote, settled: each.settled === true, picture: pictureOf(each.picture),
    }));
    if (kept.length > 0) places.set(i + 1, places.size);
    return kept;
  });
  const after = listIn(given, 'after').flatMap((each) => {
    const line = capital(words(each.line)), short = capital(words(each.short)).replace(/\.$/, ''), of = earlier[Number(/^M(\d+)$/.exec(words(each.of))?.[1]) - 1], kind = words(each.kind) as ReadAfter['kind'];
    return keep<ReadAfter>('after', each, [[line, MOST.line], [short, MOST.short]], ({ report, quote }) => {
      if (!of) return 'it names nothing kept';
      if (report.at <= of.at) return 'it isn’t later than what it is said to come of';
      if (!['carried-on', 'live', 'followed-up', 'replaced'].includes(kind)) return 'it isn’t one of the kinds';
      const tie = (each.tie ?? {}) as Record<string, unknown>, where = words(tie.where), text = reportAt(where)?.text ?? told[Number(/^B(\d+)$/.exec(where)?.[1]) - 1]?.text;
      if (!text || !isIn(words(tie.quote), text)) return 'nothing ties the two together';
      if ((kind === 'live' || kind === 'replaced') && of.since.some((it) => it.kind === kind)) return 'that is there already';
      return { of: of.id, kind: kind === 'live' || kind === 'replaced' ? kind : of.characterId === assignment.characterId ? 'followed-up' : 'carried-on', line, short, mine: places.get(Number(each.mine)) ?? null, seq: report.seq, at: report.at, quote, settled: each.settled === true, clears: each.clears === true };
    });
  });
  const uses = new Set<string>();
  const used = listIn(given, 'used').flatMap((each): ReadUse[] => {
    const note = notes[Number(/^N(\d+)$/.exec(words(each.note))?.[1]) - 1];
    if (!note || uses.has(note.itemId)) return [];
    const of = earlier[Number(/^M(\d+)$/.exec(words(each.of))?.[1]) - 1], told = (each.found ?? {}) as Record<string, unknown>;
    const title = capital(words(told.title)), line = capital(words(told.line)), short = capital(words(told.short)).replace(/\.$/, ''), limit = words(told.limit), quote = words(told.quote);
    const theirs = of && of.characterId === assignment.characterId && of.conversationId !== assignment.conversationId ? of.id : null;
    const bad = theirs ? null : wrong(title, MOST.title) ?? wrong(line, MOST.line) ?? wrong(short, MOST.short) ?? (limit ? wrong(limit, MOST.limit) : null) ?? (isIn(quote, note.text) && quote.length <= MOST.quote ? null : 'its passage isn’t in the note');
    if (bad) { refused.push(`used: ${bad}`); return []; }
    const did = capital(words(each.did)), on = rests(each), unsaid = wrong(did, MOST.line) ?? (typeof on === 'string' ? on : null);
    if (unsaid || typeof on === 'string') { refused.push(`used: ${unsaid}`); return []; }
    uses.add(note.itemId);
    return [{ itemId: note.itemId, of: theirs, found: theirs ? null : { title, line, short, limit: limit ? capital(limit) : null, picture: pictureOf(told.picture), quote: shown(quote) }, line: did, seq: on.report.seq, at: on.report.at, quote: on.quote }];
  });
  return { moments, after, used, refused };
}

// ---------------------------------------------------------------------------
// What keeps happening

/** One of their assignments, with all that was asked and reported on it. */
export interface Worked { assignment: Assignment; told: Told[]; reports: Report[] }
export interface ReadHabit { word: string; mark: HabitMark | null; because: string; on: { did: string; piece: number; conversationId: string; from: number; seq: number; at: number; quote: string }[] }

export function habitsPrompt(name: string, worked: readonly Worked[], now: readonly Pick<ReadHabit, 'word' | 'because'>[], others: readonly Pick<ReadHabit, 'word' | 'mark' | 'because'>[] = []): { system: string; user: string } {
  const first = name.split(' ')[0], user = userName();
  const system = [
    `${user} works with a cast of agents, each a character with a name. A character’s sheet can say what they keep choosing to do, as one word and a sentence, with the times it happened, so that ${user} comes to know them by their choices. You are given everything ${first} was asked and reported on their assignments, oldest first. Decide whether any choice of theirs recurs.`,
    '',
    `${user} doesn’t want distinctiveness made up where there is none. For many people the answer is an empty list, and that is a good answer. Where somebody really has made the same telling choice again, though, it is what ${user} would most like to know about them.`,
    '',
    'What counts:',
    '- The same decision, made again when different work gave them the chance. Somebody should be able to read the decision in one sentence and check each example against it.',
    '- It was made in the work itself, and changed how it was done or what came of it. What a report tells its reader isn’t one, however often it comes back: how to undo a change, what to reload, which part is weakest or to look at first, what is left to do.',
    `- It was ${first}’s to make. If the message sending them to work, or a later one, asked for it, it isn’t a choice, however well they did it. Read what they were asked before you decide.`,
    '- It is concrete enough to picture. Being careful, thorough, honest or clear isn’t a decision, and neither is what nearly any capable agent does on nearly any task: testing the work, checking results, listing what wasn’t covered, following the brief.',
    '- It wasn’t a standing instruction. Agents here are generally told to fix faults they come across, own their mistakes, say what they haven’t checked, back claims with evidence, credit others, recommend one way forward, disagree openly, and say how a release can be undone. Doing one of those is expected of everybody, so only a particular way of doing it that is their own could count. A detail of how something was tested isn’t one.',
    '- It was on at least three pieces of work that are separate. Something looked for hard enough can be found twice in anybody. Rounds of one study, a design and its revision, something built and then released, or one question measured again in several ways are all one piece of work, though they were given out as several assignments.',
    '',
    'Answer with one JSON object and nothing else: {"habits": [{"same", "separate", "word", "mark", "because", "on"}]}. Three at most, the clearest first.',
    '- "same": the decision they made each time, in one sentence. For your own checking; nobody is shown it.',
    '- "separate": in one sentence, why the examples are from separate pieces of work, and that nobody asked for it. Nobody is shown this either. If you can’t write it truthfully, leave the habit out.',
    `- "word": one ordinary adjective of up to 16 letters for it, such as a friend would use of them, that ${user} would understand without the sentence. It names the way they go about things and isn’t praise or a virtue: not honest, fair, conscientious or responsible.`,
    `- "mark": the drawing that means the same, or null when none does. One of: ${Object.entries(HABIT_MARKS).map(([id, means]) => `"${id}" (${means})`).join(', ')}, ${TRAITS.map((each) => `"${each}"`).join(', ')}.`,
    '- "because": what they keep doing, in one plain sentence of up to 90 characters, specific to them, starting with a verb in the present tense and without the name.',
    '- "on": the examples, each {"report": its id, "piece": the number of the separate piece of work it is from, counting from 1 and the same for every example from one piece, "quote": one passage of up to 260 characters copied exactly from that report which shows it, "did": what they did, in one plain sentence of up to 130 characters starting with the verb}. The clearest one or two from each piece of work.',
    '',
    `${user} doesn’t know the project’s code words, so “because” and “did” have to make sense to somebody who has read nothing else. Every number and name has to be in the sources. Say nothing of learning, improving or skill. Leave out anything private about ${user} or other people. Write people as “they”.`,
    TO_READER(user),
    ...(others.length > 0 ? ['', `What is on others’ sheets here: ${others.map(({ word, mark, because }) => `${word}${mark ? `, drawn as "${mark}"` : ''} (${because})`).join('; ')}. That others do it is no reason to give it to ${first}: it is a sign that it is how work is done here, so leave it out unless ${first}’s own examples would have been enough with nobody else’s to go by. If they would, give it the same word and drawing, so that one way of working doesn’t look like two.`] : []),
    ...(now.length > 0 ? ['', `Their sheet says this at the moment: ${now.map(({ word, because }) => `${word} (${because})`).join('; ')}. Give one again in the same words if it still holds by all of the above, with any newer example, and leave it out if it doesn’t.`] : []),
  ].join('\n');
  let n = 0;
  const all = worked.flatMap(({ assignment, told, reports }, i) => ['', `# Assignment ${i + 1}: ${assignment.title}`,
    ...told.flatMap(({ by, text }) => ['', `<message from="${by === 'user' ? user : by === 'coordinator' ? 'the coordinator they work for' : 'a colleague'}">`, text, '</message>']),
    ...reports.flatMap(({ text }) => ['', `<report id="R${++n}">`, text, '</report>'])]);
  return { system, user: [`The character is ${name}.`, ...all].join('\n') };
}

export function readHabits(answer: string, name: string, worked: readonly Worked[]): { habits: ReadHabit[]; refused: string[] } | null {
  const given = objectOf(answer);
  if (!given) return null;
  const reports = worked.flatMap(({ assignment, reports: all }) => all.map((report) => ({ ...report, assignment }))), used = new Set<string>(), refused: string[] = [];
  const source = [name, userName(), ...worked.flatMap(({ assignment, told, reports: all }) => [assignment.title, ...told.map(({ text }) => text), ...all.map(({ text }) => text)])].join('\n');
  const reads = (text: string, most: number): boolean => text.length > 0 && text.length <= most && !PROGRESS.test(text) && !hasSecret(text) && !/\bconv-[\w-]{6,}/.test(text) && unsupported(text, source).length === 0;
  const habits = listIn(given, 'habits').flatMap((each): ReadHabit[] => {
    const word = capital(words(each.word).toLowerCase()), because = capital(words(each.because)).replace(/\.$/, ''), mark = words(each.mark) as HabitMark;
    const on = listIn(each, 'on').flatMap((it): ReadHabit['on'] => {
      const report = reports[Number(/^R(\d+)$/.exec(words(it.report))?.[1]) - 1], quote = words(it.quote), did = capital(words(it.did)), piece = Number(it.piece);
      if (!report || !Number.isInteger(piece) || piece < 1 || !isIn(quote, report.text) || quote.length > MOST.quote || hasSecret(quote) || used.has(plain(quote)) || !reads(did, MOST.did)) { refused.push(`${word}: an example doesn’t hold: ${did}`); return []; }
      return [{ did, piece, conversationId: report.assignment.conversationId, from: report.assignment.from, seq: report.seq, at: report.at, quote: shown(quote) }];
    });
    const why = !/^[\p{L}-]{3,16}$/u.test(word) ? 'its word won’t do' : !reads(because, 110) ? 'its sentence won’t do'
      : piecesIn(on) < RECURS ? 'it is not on enough separate pieces of work' : null;
    if (why) { refused.push(`${word}: ${why}`); return []; }
    for (const { quote } of on) used.add(plain(quote));
    return [{ word, because, on, mark: mark in HABIT_MARKS || (TRAITS as readonly string[]).includes(mark) ? mark : null }];
  });
  return { habits: habits.slice(0, 3), refused };
}
