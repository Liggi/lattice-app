/**
 * The journal of each character (types/journal.ts): kept as their assignments
 * finish, a while after and off to the side, and read with their sheet.
 *
 * Each report is read once. What was written from it is not written again, so
 * an entry keeps its id and its words, and what comes later is added under it.
 * How far each assignment has been read is stored with what came of reading
 * it, so a restart goes on from there, and the past is read in the same way as
 * the present: whatever is finished and hasn't been read, one at a time.
 *
 * What the user forgets goes at once, its words are deleted when the time to
 * undo it is up, and a hash of the report it was from stays, so that nothing
 * is written from that report about that person again.
 *
 * It is for the user. Nothing here is put to an agent or decides who gets work.
 */
import type Database from 'better-sqlite3';
import type Anthropic from '@anthropic-ai/sdk';
import { createHash } from 'node:crypto';
import type { HabitMark, Journal, JournalAfter, JournalEntry, JournalHabit, JournalOwner, JournalPerson, JournalUsage, JournalWork, Picture } from '../../types/journal.js';
import type { ItemSource } from '../../types/character.js';
import { workerWaitPhrase } from '../../types/worker-events.js';
import { parseJson } from '../../utils/json.js';
import { backgroundProvenance, backgroundRoute, backgroundTextClient } from '../infrastructure/background-text-client.js';
import { getCostTracker } from '../infrastructure/cost-tracker.js';
import { DatabaseProvider } from '../infrastructure/database-provider.js';
import { allowGeneration, isGenerationEnabled } from '../infrastructure/generation-gates.js';
import { createLogger } from '../infrastructure/logger.js';
import { callFailed, hold, settleCall, spentToday } from './journal-budget.js';
import { type Assignment, assignments, coordinators, reportsOn, reportTexts, toldOn } from './journal-evidence.js';
import { type Earlier, type Evidence, habitsPrompt, isIn, journalPrompt, piecesIn, READING, RECURS, type ReadHabit, readHabits, type Reading, readJournal, type Used, type Worked } from './journal-reading.js';
import { tell, UNDO_MS, type Viewer } from './knowledge.js';
import { passingLook } from './people.js';
import { shownMessages } from './shown-messages.js';
import { workerReportTimes } from './worker-events.js';

const logger = createLogger('Journal');
const db = (): Database.Database => DatabaseProvider.getInstance().getDb();
const hash = (...parts: (string | number)[]): string => createHash('sha256').update(JSON.stringify(parts)).digest('hex');

/** Nine in ten of the reports that follow another on the same assignment come within this (708 of them, December 2026). Before it, more is likely coming. */
const QUIET_MS = 30 * 60_000;
/** How often finished work is looked for. An assignment isn't read until it has been quiet for longer than this, so looking oftener would show nothing sooner. */
const LOOK_MS = 5 * 60_000;
/** An answer that can't be used may be luck. One that can't twice running is not worth paying for again until there is something new to read. */
const TRIES = 2;
/** About 100,000 tokens, which is 40 cents a reading for what they keep doing. The busiest so far has had 250,000 characters. */
const HABIT_CHARACTERS = 400_000;

/**
 * Sonnet for an assignment and Opus for what recurs, by what each got right on
 * the same work (27 December 2026): Sonnet's moments were as good as Opus's
 * for two thirds of the cost, and only Opus found the recurring choices that
 * had been found by hand without adding thin ones.
 */
const MODELS = { moments: 'claude-sonnet-5-6', habits: 'claude-opus-5-5' } as const;
const EFFORT = { moments: 'low', habits: 'medium' } as const;

interface MomentRow { id: string; character_id: string; project_id: string; conversation_id: string; began: number; source_id: string; seq: number; at: number; title: string; line: string; short: string; limits: string | null; quote: string; picture: Picture | null; settled: number; item_id: string | null; from_id: string | null; forgotten_at: number | null }
interface AfterRow { id: string; moment_id: string; kind: JournalAfter['kind']; character_id: string; conversation_id: string; began: number; source_id: string; seq: number; at: number; line: string; short: string; quote: string; settled: number; clears: number; own_id: string | null; item_id: string | null }
interface HabitRow { id: string; character_id: string; project_id: string; word: string; mark: HabitMark | null; because: string; moments: string; forgotten_at: number | null }
type HabitOn = ReadHabit['on'][number] & { source: string };

// ---------------------------------------------------------------------------
// Names, which the user can change

/** Names are stored as who they are, so that the journal says what somebody is called now. */
function nameless(text: string, people: ReadonlyMap<string, string>): string {
  let left = text;
  // Whoever comes first has the first name, when two share one.
  const named = [...people].flatMap(([id, name]) => [[name, `⟦${id}⟧`], [name.split(' ')[0], `⟦${id}|⟧`]] as const).sort((a, b) => b[0].length - a[0].length);
  for (const [name, mark] of named) left = left.replace(new RegExp(`(?<![\\p{L}⟦|-])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}])`, 'gu'), mark);
  return left;
}
const withNames = (text: string, people: ReadonlyMap<string, { name: string }>): string => text.replace(/⟦([^⟧|]+)(\|?)⟧/g, (_, id: string, first: string) => {
  const name = people.get(id)?.name ?? 'somebody';
  return first ? name.split(' ')[0] : name;
});
/** Everybody who works or has worked in a project, by character, with their latest session in it. */
function castOf(project: string): Map<string, JournalPerson> {
  const rows = db().prepare(
    `WITH RECURSIVE here(id) AS (SELECT ? UNION SELECT c.conversation_id FROM conversations c JOIN here ON c.picked_up_from = here.id)
     SELECT p.character_id AS characterId, p.name, p.look, p.figure, s.conversation_id AS conversationId FROM here JOIN character_sittings s ON s.conversation_id = here.id JOIN character_people p ON p.character_id = s.character_id ORDER BY s.began_at`,
  ).all(project) as (Omit<JournalPerson, 'figure'> & { figure: number | null })[];
  return new Map(rows.map(({ figure, ...each }) => [each.characterId, { ...each, ...(figure !== null && { figure }) }]));
}

// ---------------------------------------------------------------------------
// What was forgotten

const reportKey = (characterId: string, source: string, seq: number): string => hash('report', characterId, source, seq);
const wordKey = (characterId: string, project: string, word: string): string => hash('word', characterId, project, word.toLowerCase());
const shownKey = (characterId: string, source: string, seq: number): string => hash('shown', characterId, source, seq);
const forgotten = (key: string): boolean => db().prepare('SELECT 1 FROM journal_forgotten WHERE key = ? LIMIT 1').get(key) !== undefined;

/** Deletes the words of what was forgotten too long ago to undo, wherever on the project's sheets they were. */
function sweep(now = Date.now()): void {
  const over = db().prepare('SELECT * FROM journal_moments WHERE forgotten_at IS NOT NULL AND forgotten_at <= ?').all(now - UNDO_MS) as MomentRow[];
  if (over.length > 0) db().transaction(() => {
    for (const { id, character_id, source_id, seq } of over) {
      db().prepare('DELETE FROM journal_after WHERE moment_id = ? OR (character_id = ? AND source_id = ? AND seq = ?)').run(id, character_id, source_id, seq);
      db().prepare('DELETE FROM journal_moments WHERE id = ?').run(id);
    }
  })();
  db().prepare('DELETE FROM journal_habits WHERE forgotten_at IS NOT NULL AND forgotten_at <= ?').run(now - UNDO_MS);
}

export const isJournalId = (id: string): boolean => /^[jh]:/.test(id);

const ownRow = <T>(table: 'journal_moments' | 'journal_habits', id: string, characterId: string, { project, hidden }: Viewer): T | undefined =>
  (hidden ? undefined : db().prepare(`SELECT * FROM ${table} WHERE id = ? AND character_id = ? AND project_id = ?`).get(id, characterId, project) as T | undefined);

/** Takes an entry or a habit off somebody for good. False when there is none by that id that may be read from here. */
export function forgetEntry(characterId: string, id: string, viewer: Viewer): boolean {
  sweep();
  const moment = ownRow<MomentRow>('journal_moments', id, characterId, viewer), habit = moment ? undefined : ownRow<HabitRow>('journal_habits', id, characterId, viewer);
  if (!moment && !habit) return false;
  const keys = moment ? [reportKey(characterId, moment.source_id, moment.seq)]
    : [wordKey(characterId, viewer.project, habit!.word), ...(parseJson(habit!.moments) as HabitOn[]).map(({ source, seq }) => shownKey(characterId, source, seq))];
  db().transaction(() => {
    for (const key of keys) db().prepare('INSERT OR IGNORE INTO journal_forgotten (key, id) VALUES (?, ?)').run(key, id);
    db().prepare(`UPDATE ${moment ? 'journal_moments' : 'journal_habits'} SET forgotten_at = ? WHERE id = ?`).run(Date.now(), id);
  })();
  setTimeout(() => { try { sweep(); } catch (err) { logger.warn('Could not delete what was forgotten', { error: err instanceof Error ? err.message : String(err) }); } }, UNDO_MS + 1_000).unref();
  tell(viewer);
  return true;
}

/** Undoes `forgetEntry`, for as long as the words are still there. */
export function restoreEntry(characterId: string, id: string, viewer: Viewer): boolean {
  sweep();
  const table = id.startsWith('j:') ? 'journal_moments' : 'journal_habits', row = ownRow<{ forgotten_at: number | null }>(table, id, characterId, viewer);
  if (!row?.forgotten_at) return false;
  db().transaction(() => {
    db().prepare('DELETE FROM journal_forgotten WHERE id = ?').run(id);
    db().prepare(`UPDATE ${table} SET forgotten_at = NULL WHERE id = ?`).run(id);
  })();
  tell(viewer);
  return true;
}

// ---------------------------------------------------------------------------
// Reading it

/** The words of the notes some of it rests on, for as long as they are kept and say the same. */
function notesHeld(ids: readonly string[]): Map<string, { text: string; kept: string }> {
  return new Map((db().prepare('SELECT item_id AS id, text, learned_in AS kept FROM character_items WHERE item_id IN (SELECT value FROM json_each(?)) AND forgotten_at IS NULL AND retired_at IS NULL').all(JSON.stringify(ids)) as { id: string; text: string; kept: string }[]).map(({ id, ...note }) => [id, note]));
}
const stands = (row: Pick<MomentRow, 'item_id' | 'quote' | 'source_id'>, notes: ReturnType<typeof notesHeld>): boolean => {
  const note = row.item_id === null ? null : notes.get(row.item_id);
  return note === null || (note !== undefined && (row.source_id !== note.kept || isIn(row.quote, note.text)));
};

/** The habits of some people that still stand on enough separate pieces of work, by person. */
function habitsIn(project: string, characterIds: readonly string[]): Map<string, { row: HabitRow; on: HabitOn[] }[]> {
  const rows = db().prepare('SELECT * FROM journal_habits WHERE project_id = ? AND character_id IN (SELECT value FROM json_each(?)) AND forgotten_at IS NULL ORDER BY place').all(project, JSON.stringify(characterIds)) as HabitRow[];
  const found = new Map<string, { row: HabitRow; on: HabitOn[] }[]>();
  for (const row of rows) {
    const on = (parseJson(row.moments) as HabitOn[]).filter(({ source, seq }) => !forgotten(reportKey(row.character_id, source, seq)));
    if (piecesIn(on) >= RECURS) found.set(row.character_id, [...(found.get(row.character_id) ?? []), { row, on }]);
  }
  return found;
}

/** What each of these people keeps doing here, for their cards. Nobody is in it whose work hasn't been read. */
export function habitsOf(characterIds: readonly string[], { project, hidden }: Viewer): Map<string, Pick<JournalHabit, 'word' | 'mark'>[]> {
  if (hidden) return new Map();
  const read = db().prepare('SELECT DISTINCT character_id FROM journal_read WHERE project_id = ? AND read_to > 0 AND character_id IN (SELECT value FROM json_each(?))').pluck().all(project, JSON.stringify(characterIds)) as string[];
  const habits = habitsIn(project, read);
  return new Map(read.map((id) => [id, (habits.get(id) ?? []).map(({ row: { word, mark } }) => ({ word, mark }))]));
}

/** What came later of these, oldest first. */
const laterOn = (moments: readonly MomentRow[]): AfterRow[] =>
  db().prepare(`SELECT a.* FROM journal_after a LEFT JOIN journal_moments o ON o.id = a.own_id WHERE a.moment_id IN (SELECT value FROM json_each(?)) AND o.forgotten_at IS NULL ORDER BY a.at, a.rowid`).all(JSON.stringify(moments.map(({ id }) => id))) as AfterRow[];
const isShown = (after: AfterRow, notes: ReturnType<typeof notesHeld>): boolean => stands(after, notes) && !forgotten(reportKey(after.character_id, after.source_id, after.seq));

/** Everybody with something in their journal in this project, whether or not they are still about, whoever has the latest first. It reads and changes nothing else. */
export function journalOwners({ project, hidden }: Viewer): JournalOwner[] {
  if (hidden) return [];
  sweep();
  const cast = castOf(project), all = db().prepare('SELECT * FROM journal_moments WHERE project_id = ? AND forgotten_at IS NULL').all(project) as MomentRow[], later = laterOn(all);
  const notes = notesHeld([...all, ...later].flatMap(({ item_id }) => item_id ?? [])), latest = new Map<string, number>(), theirs = new Map<string, MomentRow[]>();
  for (const each of later) if (cast.has(each.character_id) && isShown(each, notes)) latest.set(each.moment_id, Math.max(each.at, latest.get(each.moment_id) ?? 0));
  const last = ({ id, at }: MomentRow): number => Math.max(at, latest.get(id) ?? 0);
  for (const row of all) if (cast.has(row.character_id) && stands(row, notes)) theirs.set(row.character_id, [...(theirs.get(row.character_id) ?? []), row]);
  return [...theirs].map(([id, rows]): JournalOwner => {
    const sorted = rows.sort((a, b) => last(b) - last(a) || b.at - a.at), who = cast.get(id)!;
    return { who: { ...who, look: who.look ?? passingLook(id) }, at: last(sorted[0]), entries: sorted.map((row) => ({ id: row.id, title: withNames(row.title, cast), short: withNames(row.short || row.line, cast) })) };
  }).sort((a, b) => b.at - a.at);
}

/** Somebody's journal in the project it is read from. Null until some of their work there has been read. */
export function journalOf(characterId: string, viewer: Viewer): Journal | null {
  const { project } = viewer;
  sweep();
  const habits = habitsOf([characterId], viewer).has(characterId) ? habitsIn(project, [characterId]).get(characterId) ?? [] : null;
  if (!habits) return null;
  const cast = castOf(project), me = cast.get(characterId);
  if (!me) return null;
  const mine = db().prepare('SELECT * FROM journal_moments WHERE project_id = ? AND character_id = ? AND forgotten_at IS NULL').all(project, characterId) as MomentRow[];
  const later = laterOn(mine), notes = notesHeld([...mine, ...later].flatMap(({ item_id }) => item_id ?? []));
  const shown = shownMessages(), given = new Map<string, Assignment[]>(), begins = new Map<string, JournalWork & { to: number | null }>();
  const quoted = (text: string, by: JournalPerson, at: number, source: string, seq: number): JournalEntry['quote'] => {
    const drawn = shown.at(source, seq), from: ItemSource = { conversationId: source, seq: drawn, messageId: `h-${drawn}`, byUser: false };
    return { text, by: by.name, at, source: from };
  };
  /** The assignment, by its title and where the chat shows it began. */
  const span = (conversationId: string, from: number): JournalWork & { to: number | null } => {
    const key = `${conversationId} ${from}`, had = begins.get(key);
    if (had) return had;
    const above = db().prepare('SELECT picked_up_from FROM conversations WHERE conversation_id = ?').pluck().get(conversationId) as string | null;
    if (above && !given.has(above)) given.set(above, assignments(above));
    const all = (above ? given.get(above)! : []).filter((each) => each.conversationId === conversationId), i = all.findIndex((each) => each.from === from), brought = i > 0 ? shown.bringing(conversationId, above!, from) : null;
    const it = { conversationId, messageId: brought === null ? null : `h-${brought}`, title: all[i]?.title ?? null, to: all[i]?.to ?? null };
    begins.set(key, it);
    return it;
  };
  const work = (conversationId: string, from: number): JournalWork => { const { to: _, ...it } = span(conversationId, from); return it; };
  const kept = db().prepare('SELECT item_id AS id, learned_in AS conversationId, learned_at AS at FROM character_items WHERE character_id = ? AND project_id = ? AND hidden = 0 AND forgotten_at IS NULL AND retired_at IS NULL ORDER BY learned_at').all(characterId, project) as { id: string; conversationId: string; at: number }[];
  const clearing = new Set(later.flatMap(({ id, clears }) => (clears ? [id] : [])));
  const origin = db().prepare('SELECT * FROM journal_moments WHERE id = ? AND project_id = ? AND forgotten_at IS NULL');

  const entries = mine.filter((row) => stands(row, notes)).map((row): JournalEntry => {
    const after = later.filter((each) => each.moment_id === row.id && isShown(each, notes)).flatMap((each): JournalAfter[] => {
      const who = cast.get(each.character_id);
      return who ? [{ id: each.id, kind: each.kind, at: each.at, who, entryId: each.own_id, line: withNames(each.line, cast), quote: quoted(each.quote, who, each.at, each.source_id, each.seq), work: work(each.conversation_id, each.began) }] : [];
    });
    const end = span(row.conversation_id, row.began).to ?? Number.MAX_SAFE_INTEGER;
    const from = row.from_id === null ? undefined : origin.get(row.from_id, project) as MomentRow | undefined, whose = from && cast.get(from.character_id);
    const settled = later.filter((each) => each.moment_id === row.id && each.kind !== 'used-again').pop()?.settled ?? row.settled;
    return {
      id: row.id, at: row.at, title: withNames(row.title, cast), line: withNames(row.line, cast), short: withNames(row.short, cast), limit: after.some(({ id }) => clearing.has(id)) ? null : row.limits && withNames(row.limits, cast),
      quote: quoted(row.quote, me, row.at, row.source_id, row.seq), picture: row.picture, settled: settled === 1, work: work(row.conversation_id, row.began), after,
      from: from && whose ? [{ who: whose, entryId: from.id, line: withNames(from.line, cast) }] : [],
      notes: kept.filter((note) => note.conversationId === row.conversation_id && note.at >= row.began && note.at < end).map(({ id }) => id),
    };
  });
  const latest = ({ at, after }: JournalEntry): number => Math.max(at, ...after.map((each) => each.at));
  return {
    entries: entries.sort((a, b) => latest(b) - latest(a) || b.at - a.at),
    habits: habits.map(({ row, on }) => ({
      id: row.id, word: row.word, mark: row.mark, because: withNames(row.because, cast),
      moments: [...on].sort((a, b) => b.at - a.at).map(({ did, at, quote, source, seq, conversationId, from }) => ({ did: withNames(did, cast), at, quote: quoted(quote, me, at, source, seq), work: work(conversationId, from) })),
    })),
  };
}

// ---------------------------------------------------------------------------
// Writing it

/** Why nothing more is asked for now, if that is so. */
let paused: JournalUsage['paused'] = null;
let waiting: number | null = null;
function pauseFor(reason: 'limit' | 'error', detail: string): void {
  const same = paused?.reason === reason && (reason === 'error' || isToday(paused.since)) ? paused : null;
  if (!same) logger.info('Writing journals waits', { reason, detail });
  paused = { reason, detail, since: same?.since ?? Date.now() };
}
const isToday = (at: number, now = Date.now()): boolean => new Date(at).toDateString() === new Date(now).toDateString();

/** What today's writing has cost, and what it is waiting for. */
export function journalUsage(now = Date.now()): JournalUsage {
  const enabled = isGenerationEnabled('journal'), spent = spentToday(now);
  // Yesterday's limit is no longer what it waits for.
  const still = enabled && paused && (paused.reason === 'error' || isToday(paused.since, now)) ? paused : null;
  return { enabled, ...spent, paused: still, waiting: enabled ? waiting : null, checkedAt: now };
}

const MOST_TOKENS = 8_000;
/**
 * What characters did is private to their project, and leaves only for Claude
 * on the Anthropic API, which is what turning this on agrees to. Any other
 * route or model a setting gives gets none.
 */
async function ask(what: keyof typeof MODELS, session: string, { system, user }: { system: string; user: string }): Promise<string | null> {
  const route = backgroundRoute('journal'), model = MODELS[what];
  // Another model would cost something the day's limit wasn't worked out for.
  const client = route.provider === 'anthropic-api' && (route.model ?? model) === model ? backgroundTextClient.getClient('journal') : null;
  if (!client) { logger.info('No journals are written: they are written only by their own Claude models on the Anthropic API', { provider: route.provider, model: route.model }); return null; }
  // Thinking can't be turned off on these models, so there is room for it over the answer's few hundred tokens.
  const request = {
    model, max_tokens: MOST_TOKENS, thinking: { type: 'adaptive' }, output_config: { effort: EFFORT[what] },
    system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }], messages: [{ role: 'user', content: user }],
  } as Anthropic.MessageCreateParamsNonStreaming;
  const held = hold(what, request);
  if (held === null) { pauseFor('limit', 'The next call could go over today’s limit. The rest is read tomorrow.'); return null; }
  const started = Date.now();
  // One that is sent again by itself could be charged for twice and put down once.
  const response = await client.messages.create(request, { maxRetries: 0 }).catch((err: unknown) => { callFailed(held, err); throw err; });
  settleCall(held, model, response.usage);
  paused = null;
  getCostTracker().log({
    sessionId: session, operation: what === 'moments' ? 'JOURNAL' : 'JOURNAL_HABITS', ...backgroundProvenance(response, model), durationMs: Date.now() - started,
    inputTokens: response.usage?.input_tokens ?? 0, outputTokens: response.usage?.output_tokens ?? 0,
    cacheCreationInputTokens: response.usage?.cache_creation_input_tokens ?? 0, cacheReadInputTokens: response.usage?.cache_read_input_tokens ?? 0,
  });
  return response.content.map((block) => (block.type === 'text' ? block.text : '')).join('\n');
}

interface Due { assignment: Assignment; first: boolean; seqs: number[]; readTo: number; last: number }
interface ReadRow { read_to: number; tried_to: number; tries: number; reading: number }

/** What this coordinator's cast has finished and nobody has read, the first finished first. */
export function dueUnder(coordinator: string, now = Date.now()): Due[] {
  const all = assignments(coordinator), times = workerReportTimes(coordinator), row = db().prepare('SELECT read_to, tried_to, tries, reading FROM journal_read WHERE conversation_id = ? AND began = ? AND source_id = ?'), met = new Set<string>();
  return all.flatMap((assignment): Due[] => {
    const { conversationId, from, to, archived } = assignment, first = !met.has(conversationId), reports = reportsOn(assignment, times), last = reports.at(-1);
    met.add(conversationId);
    if (!last) return [];
    const read = row.get(conversationId, from, coordinator) as ReadRow | undefined, readTo = read?.read_to ?? 0;
    if (last.seq <= readTo || (read && read.tries >= TRIES && last.seq <= read.tried_to)) return [];
    const over = to !== null || archived;
    if (!over && (now - last.at < QUIET_MS || workerWaitPhrase(reportTexts(coordinator, [last.seq])[0]?.text ?? '') !== null)) return [];
    return [{ assignment, first, seqs: reports.map(({ seq }) => seq), readTo, last: last.at }];
  }).sort((a, b) => a.last - b.last);
}

const nameOf = (characterId: string): string => db().prepare('SELECT name FROM character_people WHERE character_id = ?').pluck().get(characterId) as string;

/** All that somebody's entry for an assignment may be written from. */
export function evidenceFor({ assignment, first, seqs, readTo }: Due): Evidence {
  const { conversationId, coordinator, characterId, project, from, to } = assignment, cast = castOf(project);
  const told = toldOn(assignment, first), reports = reportTexts(coordinator, seqs), last = reports.at(-1)?.at ?? 0;
  const mentioned = new Set([...told, ...reports].flatMap(({ text }) => text.match(/\bconv-[\w-]{12}/g) ?? []));
  for (const { sender } of told) if (sender) mentioned.add(sender);
  const people = new Map((db().prepare('SELECT s.conversation_id AS id, p.name FROM character_sittings s JOIN character_people p ON p.character_id = s.character_id WHERE s.conversation_id IN (SELECT value FROM json_each(?))').all(JSON.stringify([...mentioned])) as { id: string; name: string }[])
    .filter(({ id }) => id !== conversationId && id !== coordinator).map(({ id, name }) => [id, name]));
  const since = db().prepare('SELECT * FROM journal_after WHERE moment_id = ? ORDER BY at, rowid');
  const earlier = (db().prepare('SELECT * FROM journal_moments WHERE project_id = ? AND at < ? AND forgotten_at IS NULL ORDER BY at').all(project, last) as MomentRow[])
    .map((row): Earlier => ({ id: row.id, at: row.at, characterId: row.character_id, name: cast.get(row.character_id)?.name ?? nameOf(row.character_id), line: withNames(row.line, cast), limit: row.limits && withNames(row.limits, cast), quote: row.quote, picture: row.picture, settled: row.settled === 1, conversationId: row.conversation_id, from: row.began,
      since: (since.all(row.id) as AfterRow[]).map((each) => ({ kind: each.kind, name: cast.get(each.character_id)?.name ?? nameOf(each.character_id), line: withNames(each.line, cast) })) }));
  // Their own word that this work went by something they had kept from other work.
  const used = (db().prepare(
    `SELECT i.item_id AS itemId, i.text, i.learned_seq AS seq, i.learned_at AS learnedAt, i.learned_in AS conversationId FROM character_item_uses u JOIN character_items i ON i.item_id = u.item_id
      WHERE u.conversation_id = ? AND u.how = 'applied' AND u.at >= ? AND u.at < ? AND i.character_id = ? AND i.project_id = ? AND i.hidden = 0 AND i.kind IN ('finding', 'ruled-out') AND i.forgotten_at IS NULL AND i.retired_at IS NULL
        AND (i.learned_in != u.conversation_id OR i.learned_at < ?) AND NOT EXISTS (SELECT 1 FROM journal_after a WHERE a.item_id = i.item_id AND a.conversation_id = u.conversation_id AND a.began = ?)`,
  ).all(conversationId, from, to ?? Number.MAX_SAFE_INTEGER, characterId, project, from, from) as Omit<Used, 'title'>[]).map((note) => ({ ...note, title: learnedOn(note)?.title ?? null }));
  return { assignment, name: nameOf(characterId), told, reports, readTo, earlier: nearest(earlier, assignment, [...told, ...reports].map(({ text }) => text).join('\n')), used, people };
}
/**
 * A long project's journals cost more to read through than the work itself:
 * six cents an assignment at 180 entries, against two at the start. All 42
 * follow-ups found with the whole list to choose from, 31 to 176 entries long,
 * were of the 40 nearest in words (27 December 2026).
 */
const NEAREST = 40;
const rootsIn = (text: string): Set<string> => new Set((text.toLowerCase().match(/\p{L}[\p{L}'-]{3,}/gu) ?? []).map((word) => word.replace(/(ing|ed|es|s)$/, '')));
/** The entries this work most likely came of: the rarer the words they share the nearer, and nearer still when it is their own or its session is named. */
function nearest(earlier: Earlier[], { characterId }: Assignment, text: string): Earlier[] {
  if (earlier.length <= NEAREST) return earlier;
  const here = rootsIn(text), roots = earlier.map(({ line, quote }) => rootsIn(`${line} ${quote}`)), had = new Map<string, number>();
  for (const each of roots) for (const root of each) had.set(root, (had.get(root) ?? 0) + 1);
  const near = roots.map((each, i) => {
    let shared = 0, all = 0;
    for (const root of each) { const rare = Math.log(1 + earlier.length / had.get(root)!); all += rare; if (here.has(root)) shared += rare; }
    return shared / Math.sqrt(all || 1) + (earlier[i].characterId === characterId ? 2 : 0) + (text.includes(earlier[i].conversationId) ? 2 : 0);
  });
  const last = [...near].sort((a, b) => b - a)[NEAREST - 1];
  return earlier.filter((_, i) => near[i] >= last);
}
/** The assignment a note was kept in. */
function learnedOn({ conversationId, learnedAt }: Pick<Used, 'conversationId' | 'learnedAt'>): Assignment | undefined {
  const above = db().prepare('SELECT picked_up_from FROM conversations WHERE conversation_id = ?').pluck().get(conversationId) as string | null | undefined;
  return above ? assignments(above).filter((each) => each.conversationId === conversationId && each.from <= learnedAt).pop() : undefined;
}

const charactersIn = (conversationIds: readonly string[]): [string, string][] => (db().prepare('SELECT p.character_id AS id, p.name FROM character_sittings s JOIN character_people p ON p.character_id = s.character_id WHERE s.conversation_id IN (SELECT value FROM json_each(?))').all(JSON.stringify(conversationIds)) as { id: string; name: string }[]).map(({ id, name }) => [id, name]);

/** Keeps what was read, but for what the user has had forgotten. */
export function keep(evidence: Evidence, read: Reading): void {
  const { assignment: { conversationId, coordinator, characterId, project, from }, earlier, used, name } = evidence;
  const named = new Map([[characterId, name], ...earlier.map((each) => [each.characterId, each.name] as const), ...charactersIn([...evidence.people.keys()])]), stored = (text: string): string => nameless(text, named);
  const addMoment = db().prepare(
    `INSERT OR IGNORE INTO journal_moments (id, character_id, project_id, conversation_id, began, source_id, seq, at, title, line, short, limits, quote, picture, settled, item_id, from_id)
     VALUES (@id, @characterId, @project, @conversationId, @from, @source, @seq, @at, @title, @line, @short, @limit, @quote, @picture, @settled, @item, @origin)`,
  );
  const addAfter = db().prepare(
    `INSERT OR IGNORE INTO journal_after (id, moment_id, kind, character_id, conversation_id, began, source_id, seq, at, line, short, quote, settled, clears, own_id, item_id)
     VALUES (@id, @of, @kind, @characterId, @conversationId, @from, @source, @seq, @at, @line, @short, @quote, @settled, @clears, @own, @item)`,
  );
  const here = { characterId, project, conversationId, from, source: coordinator }, allowed = (seq: number, source = coordinator): boolean => !forgotten(reportKey(characterId, source, seq));
  db().transaction(() => {
    const written = read.moments.map((each, i) => {
      // What they did next about something of their own is told under it, and once.
      if (!allowed(each.seq) || read.after.some(({ kind, mine }) => kind === 'followed-up' && mine === i)) return null;
      const id = `j:${hash(characterId, coordinator, each.seq, each.quote).slice(0, 24)}`;
      addMoment.run({ ...here, ...each, id, title: stored(each.title), line: stored(each.line), short: stored(each.short), limit: each.limit && stored(each.limit), settled: each.settled ? 1 : 0, item: null, origin: null });
      return id;
    });
    for (const each of read.after) {
      const of = earlier.find(({ id }) => id === each.of)!;
      // It may have been forgotten while this was being read.
      if (!allowed(each.seq) || db().prepare('SELECT 1 FROM journal_moments WHERE id = ? AND forgotten_at IS NULL').get(each.of) === undefined) continue;
      const own = each.mine === null ? null : written[each.mine] ?? null;
      // When how they answered it is a story of its own, each has the other's beside it.
      if (own && each.kind === 'carried-on') db().prepare('UPDATE journal_moments SET from_id = COALESCE(from_id, ?) WHERE id = ?').run(of.id, own);
      addAfter.run({ ...here, ...each, id: `after-${hash(of.id, each.kind, characterId, coordinator, each.seq).slice(0, 24)}`, line: stored(each.line), short: stored(each.short), settled: each.settled ? 1 : 0, clears: each.clears ? 1 : 0, own, item: null });
    }
    for (const each of read.used) {
      const note = used.find(({ itemId }) => itemId === each.itemId)!, on = learnedOn(note);
      if (!on || !notesHeld([note.itemId]).has(note.itemId)) continue;
      let of = each.of;
      if (each.found) {
        of = `j:${hash(characterId, note.itemId).slice(0, 24)}`;
        if (!allowed(note.seq, note.conversationId)) continue;
        const { title, line, short, limit, picture, quote } = each.found;
        addMoment.run({ ...here, conversationId: note.conversationId, from: on.from, source: note.conversationId, id: of, seq: note.seq, at: note.learnedAt, title: stored(title), line: stored(line), short: stored(short), limit: limit && stored(limit), picture, quote, settled: 1, item: note.itemId, origin: null });
      }
      if (!allowed(each.seq) || db().prepare('SELECT 1 FROM journal_after WHERE moment_id = ? AND source_id = ? AND seq = ?').get(of, coordinator, each.seq)) continue;
      addAfter.run({ ...here, id: `after-${hash(of!, 'used-again', conversationId, from).slice(0, 24)}`, of, kind: 'used-again', seq: each.seq, at: each.at, line: stored(each.line), short: 'Used again in later work', quote: each.quote, settled: 1, clears: 0, own: null, item: note.itemId });
    }
    mark(evidence, true);
  }).immediate();
}

function mark({ assignment: { conversationId, coordinator, characterId, project, from }, reports, readTo }: Evidence, usable: boolean): void {
  const last = reports.at(-1)?.seq ?? readTo;
  db().prepare(
    `INSERT INTO journal_read (conversation_id, began, source_id, character_id, project_id, read_to, tried_to, tries, reading) VALUES (@conversationId, @from, @coordinator, @characterId, @project, @to, @last, @tries, @reading)
     ON CONFLICT (conversation_id, began, source_id) DO UPDATE SET read_to = excluded.read_to, tries = CASE WHEN excluded.tries = 0 THEN 0 WHEN tried_to = excluded.tried_to THEN tries + 1 ELSE 1 END, tried_to = excluded.tried_to, reading = excluded.reading`,
  ).run({ conversationId, from, coordinator, characterId, project, to: usable ? last : readTo, last, tries: usable ? 0 : 1, reading: READING });
}

/** Somebody's finished assignments here, the latest that fit, oldest first. Null until there are enough for one to recur, and as many again since they were last looked at together. */
export function workedOn(characterId: string, project: string): { worked: Worked[]; works: number } | null {
  const rows = db().prepare('SELECT DISTINCT source_id FROM journal_read WHERE character_id = ? AND project_id = ? AND read_to > 0').pluck().all(characterId, project) as string[];
  const all = rows.flatMap((source) => {
    const times = workerReportTimes(source), given = assignments(source), read = db().prepare('SELECT read_to FROM journal_read WHERE conversation_id = ? AND began = ? AND source_id = ?').pluck();
    return given.filter((each) => each.characterId === characterId).flatMap((assignment) => {
      const to = (read.get(assignment.conversationId, assignment.from, source) as number | undefined) ?? 0, seqs = reportsOn(assignment, times).flatMap(({ seq }) => (seq <= to ? [seq] : []));
      return seqs.length > 0 ? [{ assignment, seqs, first: given.find(({ conversationId }) => conversationId === assignment.conversationId) === assignment }] : [];
    });
  }).sort((a, b) => a.assignment.from - b.assignment.from);
  // Looking again costs as much as the first time, so it waits for as many new ones as a habit takes.
  const looked = Number(db().prepare('SELECT works FROM journal_habits_read WHERE character_id = ? AND project_id = ?').pluck().get(characterId, project) ?? 0);
  if (all.length < looked + RECURS) return null;
  const worked: Worked[] = [];
  let left = HABIT_CHARACTERS;
  for (const { assignment, seqs, first } of all.reverse()) {
    const each = { assignment, told: toldOn(assignment, first), reports: reportTexts(assignment.coordinator, seqs) };
    left -= [...each.told, ...each.reports].reduce((sum, { text }) => sum + text.length, 0);
    if (left < 0 && worked.length >= RECURS) break;
    worked.unshift(each);
  }
  return { worked, works: all.length };
}

export function keepHabits(characterId: string, project: string, works: number, worked: readonly Worked[], habits: readonly ReadHabit[]): void {
  const named = new Map([[characterId, nameOf(characterId)]]), above = new Map(worked.map(({ assignment }) => [assignment.conversationId, assignment.coordinator]));
  const good = habits.map((each) => ({ ...each, on: each.on.map((it): HabitOn => ({ ...it, did: nameless(it.did, named), source: above.get(it.conversationId)! })) }))
    // Under another word it is still what they had taken off, when it is mostly the same examples.
    .filter(({ word, on }) => !forgotten(wordKey(characterId, project, word)) && on.filter(({ source, seq }) => forgotten(shownKey(characterId, source, seq))).length * 2 < on.length);
  db().transaction(() => {
    db().prepare('DELETE FROM journal_habits WHERE character_id = ? AND project_id = ? AND forgotten_at IS NULL').run(characterId, project);
    good.forEach(({ word, mark: drawing, because, on }, place) => db().prepare('INSERT OR REPLACE INTO journal_habits (id, character_id, project_id, place, word, mark, because, moments) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(`h:${hash(characterId, project, word.toLowerCase()).slice(0, 24)}`, characterId, project, place, word, drawing, nameless(because, named), JSON.stringify(on)));
    db().prepare('INSERT OR REPLACE INTO journal_habits_read (character_id, project_id, works) VALUES (?, ?, ?)').run(characterId, project, works);
  }).immediate();
}

/** A server or network that is busy or away, or an account with nothing left to spend. The rest waits for the next look, and it doesn't count as a try. */
const away = (err: unknown): boolean => { const status = (err as { status?: number } | null)?.status; return status === undefined || (status === 400 && /credit balance|spend limit|usage limit/i.test(said(err))) || status === 401 || status === 403 || status === 429 || status >= 500; };
const said = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** Reads one finished assignment, and what it adds to what they keep doing. False when nothing more can be asked for now. */
async function readOne(due: Due): Promise<boolean> {
  const evidence = evidenceFor(due), { conversationId, characterId, project } = due.assignment;
  let read: Reading | null = null;
  try {
    const answer = await ask('moments', conversationId, journalPrompt(evidence));
    if (answer === null) return false;
    read = readJournal(answer, evidence);
  } catch (err) {
    logger.warn('Could not read an assignment for a journal', { conversationId, error: said(err) });
    if (away(err)) { pauseFor('error', 'The service that writes them couldn’t be reached, or is busy. It is tried again every five minutes.'); return false; }
  }
  // It has been paid for, so one that can't be kept counts as a try, as one that can't be read does.
  try { if (read) keep(evidence, read); } catch (err) { logger.warn('Could not keep what was read', { conversationId, error: said(err) }); read = null; }
  if (!read) { mark(evidence, false); return true; }
  logger.info('Read an assignment for a journal', { conversationId, moments: read.moments.length, after: read.after.length, used: read.used.length, refused: read.refused });
  tell({ project, conversationId });
  unsettled.add(JSON.stringify([characterId, project]));
  return true;
}

/** People whose work may have come to something they keep doing, and hasn't been looked at together since. */
const unsettled = new Set<string>();
/** Looks at somebody's assignments together. False when nothing more can be asked for now. */
async function settleOne(characterId: string, project: string): Promise<boolean> {
  const looked = workedOn(characterId, project);
  if (!looked) return true;
  const { conversationId } = looked.worked.at(-1)!.assignment, name = nameOf(characterId), cast = castOf(project);
  const now = db().prepare('SELECT word, because FROM journal_habits WHERE character_id = ? AND project_id = ? AND forgotten_at IS NULL ORDER BY place').all(characterId, project) as { word: string; because: string }[];
  const others = db().prepare('SELECT word, mark, because FROM journal_habits WHERE project_id = ? AND character_id != ? AND forgotten_at IS NULL ORDER BY rowid').all(project, characterId) as Pick<HabitRow, 'word' | 'mark' | 'because'>[];
  let found: ReturnType<typeof readHabits> = null;
  try {
    const answer = await ask('habits', conversationId, habitsPrompt(name, looked.worked, now.map(({ word, because }) => ({ word, because: withNames(because, cast) })), others.map(({ word, mark: drawing, because }) => ({ word, mark: drawing, because: withNames(because, cast) }))));
    if (answer === null) return false;
    found = readHabits(answer, name, looked.worked);
  } catch (err) {
    logger.warn('Could not read what somebody keeps doing', { conversationId, error: said(err) });
    if (away(err)) { pauseFor('error', 'The service that writes them couldn’t be reached, or is busy. It is tried again every five minutes.'); return false; }
  }
  try { if (found) keepHabits(characterId, project, looked.works, looked.worked, found.habits); } catch (err) { logger.warn('Could not keep what somebody keeps doing', { conversationId, error: said(err) }); found = null; }
  if (found) {
    logger.info('Read what somebody keeps doing', { conversationId, habits: found.habits.length, refused: found.refused });
    tell({ project, conversationId });
  } else db().prepare('INSERT OR REPLACE INTO journal_habits_read (character_id, project_id, works) VALUES (?, ?, ?)').run(characterId, project, looked.works);
  return true;
}

/** Lets whoever is waiting on the server go first. */
const pause = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 0); });

let running: Promise<void> | null = null;
async function readAll(): Promise<void> {
  const tried = new Set<string>();
  let left = 0;
  for (const coordinator of coordinators()) { await pause(); left += dueUnder(coordinator).length; }
  waiting = left;
  for (const coordinator of coordinators()) {
    for (;;) {
      await pause();
      if (!allowGeneration('journal')) return;
      const due = dueUnder(coordinator).find(({ assignment, seqs }) => !tried.has(`${assignment.conversationId} ${assignment.from} ${seqs.at(-1)}`));
      if (!due) break;
      tried.add(`${due.assignment.conversationId} ${due.assignment.from} ${due.seqs.at(-1)}`);
      if (!await readOne(due)) return;
      waiting = Math.max(0, waiting - 1);
    }
    if (!await settleAll()) return;
  }
}
async function settleAll(): Promise<boolean> {
  for (const each of unsettled) {
    await pause();
    // Off by itself, the entries go on being written.
    if (!isGenerationEnabled('journalHabits')) return true;
    const [characterId, project] = parseJson(each) as [string, string];
    if (!allowGeneration('journal') || !await settleOne(characterId, project)) return false;
    unsettled.delete(each);
  }
  return true;
}
/** Reads whatever is finished and unread, one assignment at a time. Never rejects. */
export function readJournals(): Promise<void> {
  running ??= readAll().catch((err: unknown) => { logger.warn('Could not look for work to read', { error: said(err) }); }).finally(() => { running = null; });
  return running;
}

let looking: NodeJS.Timeout | null = null;
/** From the start of the server on. Turning it on in the settings is noticed at the next look. */
export function startJournals(): void {
  if (looking) return;
  looking = setInterval(() => { if (allowGeneration('journal')) void readJournals(); }, LOOK_MS);
  looking.unref();
  // Any the last run of the server didn't come to.
  for (const { who, project } of db().prepare('SELECT character_id AS who, project_id AS project FROM journal_read WHERE read_to > 0 GROUP BY 1, 2 HAVING COUNT(*) >= ?').all(RECURS) as { who: string; project: string }[]) unsettled.add(JSON.stringify([who, project]));
  if (allowGeneration('journal')) void readJournals();
}
export function stopJournals(): void { if (looking) clearInterval(looking); looking = null; }
