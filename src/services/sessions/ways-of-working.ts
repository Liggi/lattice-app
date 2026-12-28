/**
 * What keeps happening in somebody's work (`TRAITS`), from what their turns
 * really did. Each turn is read once, after it has ended, and leaves only which
 * of the ways were in it. A trait is settled from their last few turns against
 * what others do in the same role on the same model, so it moves as their work
 * does, and volume alone says nothing.
 *
 * It is for the user to read. Nothing here is ever put to an agent.
 */
import type Database from 'better-sqlite3';
import { getEvents, seqsOfTypes } from '../../session-history/repository.js';
import type { RawEvent } from '../../session-history/types.js';
import { LEADERS, LEADS_BY, TRAITS, type LeadsBy, type Trait, type TraitDetail } from '../../types/character.js';
import type { JournalEntry } from '../../types/journal.js';
import { parseJson } from '../../utils/json.js';
import { pastOptions, programOf, shellCommands, type ShellCommand } from '../../utils/shell-commands.js';
import { toolKinds } from '../../utils/work-activity.js';
import { DatabaseProvider } from '../infrastructure/database-provider.js';
import { createLogger } from '../infrastructure/logger.js';
import { assignmentTitles } from './assignment-titles.js';
import { ConversationService } from './conversation-service.js';
import { isIn } from './journal-reading.js';
import { tell } from './knowledge.js';
import { personOf, projectOf } from './people.js';
import { readAssignments } from './sender-identity.js';
import { chancesIn, TEAM_EVENTS, type Team } from './ways-of-leading.js';

const logger = createLogger('WaysOfWorking');
const db = (): Database.Database => DatabaseProvider.getInstance().getDb();

/** What their work has been like lately. Long enough that a day of odd jobs doesn't change it, and short enough that a change shows within a few days of work. */
export const RECENT = 20;
/** Seen this often in those it keeps happening, and isn't something that happened; on fewer than the second it doesn't any more. */
const APPEARS = 3, STAYS = 2;
/**
 * How unlikely it has to be that somebody who does it as often as the others
 * would have done it this often. At merely as often as the others, turns dealt
 * out to workers at random earned 802 traits where the real ones earned 961.
 * At this they earned 73 where the real ones earned 683 (25,534 turns replayed,
 * 26 December 2026).
 */
const UNLIKELY = 0.01;
/** What others do is judged from this many of their latest turns, no more than `RECENT` of any one conversation's, and not from fewer than the second: too few to call usual. */
const OTHERS = 1000, ENOUGH = 30;
/** What everybody in the role does counts as this many turns beside what those on the same model do, so that a model with little work yet is judged mostly by the role and one with plenty by its own. */
const ROLE_COUNTS = 30;
/** Of a conversation nobody has read yet: enough for `RECENT`, since about half of a coordinator's turns are work (803 of 1422 measured, 26 December 2026). */
const LOOK_BACK = 80;
/** Raised for a role when something is found in its turns that wasn't before, and has every one of them that matters read again. */
const READING = { worker: 1, solo: 1, coordinator: 2 } as const;
const READ_AS = `CASE t.role WHEN 'coordinator' THEN ${READING.coordinator} ELSE ${READING.worker} END`;

// ---------------------------------------------------------------------------
// What was in a turn

const CHECK = /^(?:(?:npx|pnpm|npm|yarn|bunx?|cargo|go|make|uv|python3?)\s+(?:\S+\s+){0,4}?)?(?:vitest|playwright(?!\s+install)|pytest|jest|tsc|eslint|ruff|mypy|(?:test|typecheck|lint|check)(?::\S+)?)(?=\s|$)/;
const REVIEWER = /review|refut|critic|oracle/i;
const TEMP = /^(?:\/private)?\/tmp\//, CODE = /\.(?:[cm]?[jt]sx?|py|sh|rb|go|rs|sql|swift)$/, STYLE = /\.(?:css|html|vue|svelte)$/, FILE = /^[\w.@~/-]+\.\w{1,5}$/;
const TEST = /(?:^|\/)(?:tests?|__tests__|spec)\/|[._-](?:test|spec|check)\.\w+$|(?:^|\/)test_\w+\.py$/;
/** What they are told to go by, which everybody reads. */
const GUIDANCE = /CLAUDE|AGENTS|SKILL|MEMORY|\/memory\/|\/kb\/|\/tmp\//;
const INTERPRETER = /^(?:node|tsx|bun|deno|python[\d.]*|(?:ba|z)?sh|sqlite3)$/, RUNNER = /^(?:npx|pnpm|bunx|uv)$/, DATABASE = /^(?:psql|sqlite3|bq|duckdb|mysql)$/;
/** A script that drives a browser, and one that writes a file. */
const BROWSES = /\b(?:from|import|require)\b[^\n]*\bplaywright\b/, WRITES = /(?<!std(?:out|err))\.write(?:_text|_bytes)?\(|\bwriteFile/;
const nameOf = (path: string): string => path.split('/').pop()!;

/** One command as its name and the words after it. Any with a space in it was quoted, and is only text. */
const lineOf = (command: ShellCommand): string => [programOf(command), ...command.words.slice(1).map((word) => (/\s/.test(word) ? '…' : word))].join(' ');
const gitVerb = ({ words }: ShellCommand): string => words.slice(pastOptions(words, 1, '-C -c --git-dir --work-tree')).slice(0, 2).join(' ');
/** What `lattice session <verb>` and the like are given, or null for any other command. */
const latticeWords = (command: ShellCommand): string[] | null => (/lattice|^\$/.test(programOf(command)) ? command.words.slice(1) : null);
/** What an interpreter is given to run on the spot. */
const scriptOf = (command: ShellCommand): string => (INTERPRETER.test(programOf(command)) || RUNNER.test(programOf(command)) ? command.input ?? command.words[command.words.findIndex((word) => /^(?:-c|-e|--eval)$/.test(word)) + 1 || Infinity] ?? '' : '');

/** The files a step wrote, as far as it says. */
function written(name: string, input: Record<string, unknown>, runs: readonly ShellCommand[]): string[] {
  if (Array.isArray(input.changes)) return (input.changes as { path?: unknown }[]).map(({ path }) => String(path ?? ''));
  if (typeof input.file_path === 'string') return /^(?:Write|Edit|MultiEdit|NotebookEdit)$/.test(name) ? [input.file_path] : [];
  return runs.flatMap((command) => [...command.writes, ...(/^(?:sed|perl)$/.test(programOf(command)) && command.words.some((word) => /^(?:-[a-zA-Z]*i|--in-place)/.test(word)) ? command.words.slice(2) : [])]).filter((path) => FILE.test(path));
}

type Role = 'worker' | 'coordinator' | 'solo';
const ONLY_LEADERS: ReadonlySet<Trait> = new Set(['illustrative', 'hands-on', ...LEADS_BY]);
/** Whether somebody in the role can earn it. `LEADS_BY` are never told by a turn. */
const isOf = (role: string, trait: Trait): boolean => (role === 'coordinator' ? LEADERS.includes(trait) : !ONLY_LEADERS.has(trait));
const isLeadsBy = (trait: Trait): trait is LeadsBy => (LEADS_BY as readonly Trait[]).includes(trait);

/**
 * The ways in one turn, or null when it wasn't one of work. `close` are those
 * they work for and those who work for them: writing to them is the job, and
 * so is reading what they did.
 */
export function waysIn(events: readonly Pick<RawEvent, 'type' | 'data'>[], close: ReadonlySet<string>, role: Role): Trait[] | null {
  const ways = new Set<Trait>(), checks = new Map<string, boolean>(), files = new Set<string>(), created = new Set<string>(), scripts = new Map<string, string>();
  let steps = 0, message: string | undefined, said = '', sinceStep = '', all = '', told = 0, rounds = 0, made = false, checked = false, failed = false, mended = false;
  let changed = false, unchecked = false, tried = false, studied = false, cut = false;
  for (const { type, data } of events) {
    const { blocks = [], parentToolUseId, messageId } = (data ?? {}) as { blocks?: Record<string, unknown>[]; parentToolUseId?: string; messageId?: string };
    if (type === 'stop:requested' || (type === 'turn:end' && (data as { error?: unknown } | null)?.error)) cut = true;
    if (parentToolUseId || (type !== 'content' && type !== 'result')) continue;
    for (const block of blocks) {
      if (block.type === 'text') {
        // Codex logs a message a few letters at a time.
        said = messageId !== undefined && messageId === message ? said + String(block.text) : String(block.text);
        message = messageId;
        sinceStep += String(block.text);
        all += String(block.text);
        if (/^\W*question for\b/i.test(said)) ways.add('inquisitive');
      }
      if (block.type === 'tool_result' && checks.has(String(block.tool_use_id))) {
        const text = typeof block.content === 'string' ? block.content : JSON.stringify(block.content ?? '');
        if (block.is_error || /\b[1-9]\d* failed\b|error TS\d|^\W*Exit code:? [1-9]/i.test(text)) { failed = true; mended = false; }
        else {
          if (failed && mended) ways.add('persistent');
          if (checks.get(String(block.tool_use_id)) && (rounds += 1) >= 3) ways.add('methodical');
        }
      }
      if (block.type !== 'tool_use') continue;
      steps += 1;
      if (sinceStep.trim()) told += 1;
      sinceStep = '';
      const name = String(block.name), input = (block.input ?? {}) as Record<string, unknown>, command = typeof input.command === 'string' ? input.command : '', runs = command ? shellCommands(command) : [];
      // A note to themselves in a temp folder isn't the work.
      const kinds = toolKinds(name, command ? { command: command.replace(/>\s*(["']?)(?:\/private)?\/tmp\/[^\s<>"'`;|&)]+\1/g, '') } : input), wrote = written(name, input, runs), checking = runs.some((each) => CHECK.test(lineOf(each)));
      const makes = kinds.includes('make') || /^apply_?patch$/i.test(name), works = runs.map(scriptOf).filter((script) => WRITES.test(script) && [...script.matchAll(/['"`]([\w.@~/-]+\.\w{1,5})['"`]/g)].some(([, path]) => !TEMP.test(path)));
      if (!changed && (kinds[0] === 'look' || kinds[0] === 'search') && [String(input.file_path ?? ''), ...runs.flatMap(({ words }) => words.slice(1))].some((path) => FILE.test(path) && /\.mdx?$/.test(path) && !GUIDANCE.test(path))) studied = true;
      for (const path of wrote) if (TEMP.test(path) && CODE.test(path)) scripts.set(path, String(input.content ?? runs.find(({ writes }) => writes.includes(path))?.input ?? ''));
      if (makes && (works.length > 0 || wrote.some((path) => !TEMP.test(path)))) {
        for (const path of wrote) { if (!TEMP.test(path)) files.add(path); if (name === 'Write' || command) created.add(path); }
        changed = true; unchecked = true; tried = false;
      }
      if (makes) { made = true; checked = false; mended = failed; }
      if (checking) { checked = made; checks.set(String(block.id), unchecked); unchecked = false; }
      if (made && (kinds[0] === 'picture' || /^view_?image$/i.test(name))) ways.add('observant');
      if (changed && /^mcp__(?:chrome|playwright)/.test(name)) tried = true;
      if (/^(Skill|WebSearch|WebFetch)$/.test(name)) ways.add('resourceful');
      if (name === 'AskUserQuestion') ways.add('inquisitive');
      if ((/^(Agent|Task)$/.test(name) && REVIEWER.test(String(input.subagent_type ?? ''))) || (name === 'Skill' && REVIEWER.test(String(input.skill ?? '')))) ways.add('self-critical');
      for (const each of runs) {
        const program = programOf(each), { words } = each, script = [...scripts.keys()].find((path) => words[0] === path || ((INTERPRETER.test(program) || RUNNER.test(program)) && words.includes(path)));
        if (script !== undefined) ways.add('experimental');
        if (changed && ((program === 'curl' && words.some((word) => /^(?:https?:\/\/)?(?:localhost|127\.0\.0\.1)\b/.test(word))) || /(?:^|\s)(?:check:browser|playwright)(?=\s(?!install)|$)/.test(lineOf(each)) || BROWSES.test(scriptOf(each)) || BROWSES.test(scripts.get(script ?? '') ?? ''))) tried = true;
        if (program === 'trash' || (program === 'git' && gitVerb(each) === 'worktree remove') || (program === 'rm' && [...created, ...scripts.keys()].some((path) => words.some((word) => nameOf(word) === nameOf(path))))) ways.add('tidy');
        if ((!/^(?:git log|git grep|rg|e?grep|echo|printf)\b/.test(program === 'git' ? `git ${gitVerb(each)}` : program) && words.some((word) => /^--(?:dry-run|check-only|noop)(?:=|$)/.test(word))) || (/^(?:cp|mv|sed|perl)$/.test(program) && words.some((word) => /\.bak$/.test(word))) || (DATABASE.test(program) && /^\s*EXPLAIN\b|\bROLLBACK\b/im.test([...words.slice(1), each.input ?? ''].join('\n')))) ways.add('cautious');
        if (program === 'oracle' || (program === 'codex' && /^(?:exec|review)$/.test(words[1] ?? ''))) ways.add('self-critical');
        const [topic, verb, ...given] = latticeWords(each) ?? [], who = given.find((word) => /^conv-[\w-]+$/.test(word));
        if (topic === 'ask') ways.add('inquisitive');
        if (topic === 'session' && who !== undefined && !close.has(who)) { if (verb === 'send') ways.add('collaborative'); else if (/^(?:transcript|recall|event)$/.test(verb)) ways.add('resourceful'); }
      }
    }
  }
  if (made && checked) ways.add('meticulous');
  if (changed && studied) ways.add('studious');
  if (tried) ways.add('practical');
  if (/!\[[^\]]*\]\(\/[^)]+\)|```lattice-gallery/.test(all)) ways.add('illustrative');
  if ([...files].some((path) => TEST.test(path)) && [...files].some((path) => CODE.test(path) && !TEST.test(path))) ways.add('protective');
  if ([...files].some((path) => CODE.test(path) || STYLE.test(path))) ways.add('hands-on');
  if (steps > 2 && told * 3 >= steps) ways.add('talkative');
  // Only of a change to the work itself, and not a question, a wait or a turn that was stopped.
  const last = sinceStep.trim();
  if (changed && last && !cut && !/^\W*(?:question for|waiting on)\b/i.test(last) && !/\?\W*$/.test(last) && last.split(/\s+/).length <= 80) ways.add('concise');
  // A look at one or two things to answer a question is not work to tell anything by.
  return made || steps > 2 ? TRAITS.filter((trait) => ways.has(trait) && isOf(role, trait)) : null;
}

/** Who worked for them just before an event, and whose report had been left at that. */
function teamBefore(conversationId: string, seq: number): Team {
  const team: Team = new Map();
  // Without what was written, which comes to several megabytes for a long project.
  const rows = db().prepare(`SELECT seq, type, json_object('worker', json_extract(data, '$.worker'), 'thread', json_extract(data, '$.thread'), 'quietRepeat', json_extract(data, '$.quietRepeat'), 'task', json_extract(data, '$.task'), 'previousTask', json_extract(data, '$.previousTask')) AS data FROM harness_events WHERE session_id = ? AND seq IN (${seqsOfTypes('session_id = ? AND seq < ?', TEAM_EVENTS)}) ORDER BY seq`).all(conversationId, conversationId, seq, ...TEAM_EVENTS) as { seq: number; type: RawEvent['type']; data: string }[];
  chancesIn(rows.map((row) => ({ ...row, data: parseJson(row.data) as RawEvent['data'] })), team);
  return team;
}

/** Reads the turns that have ended since the last time, one at a step, so that a long log never holds anybody up. Somebody is met only when a turn of theirs has just ended. */
function* read(conversationId: string, met: boolean): Generator<void> {
  const service = ConversationService.getInstance(), conversation = service.getConversation(conversationId);
  const mark = db().prepare('INSERT INTO character_turns_read (conversation_id, read_to) VALUES (?, ?) ON CONFLICT (conversation_id) DO UPDATE SET read_to = excluded.read_to');
  const old = db().prepare(`SELECT 1 FROM character_turns t WHERE conversation_id = ? AND read_as < ${READ_AS} LIMIT 1`).get(conversationId) !== undefined;
  const last = db().prepare('SELECT read_to FROM character_turns_read WHERE conversation_id = ?').pluck().get(conversationId) as number | undefined, before = old ? 0 : last ?? 0;
  if (last === undefined) mark.run(conversationId, 0);
  // A session made only to check something says nothing about how anybody works.
  if (!conversation || service.wasCreatedHidden(conversationId)) return;
  const ends = getEvents(conversationId, { fromSeq: before + 1, types: ['turn:end'] });
  const close = new Set([conversationId, conversation.pickedUpFrom ?? '', ...db().prepare('SELECT conversation_id FROM conversations WHERE picked_up_from = ?').pluck().all(conversationId) as string[]]);
  const role = conversation.pickedUpFrom ? 'worker' : conversation.coordinator ? 'coordinator' : 'solo', promoted = role === 'coordinator' ? service.getPromotedAt(conversationId) ?? 0 : 0;
  let team: Team | null = null;
  for (let i = Math.max(0, ends.length - LOOK_BACK); i < ends.length; i++) {
    // Nearly all of a turn is wanted, and reading it in one run is several times quicker than looking up each event of a type.
    const turn = getEvents(conversationId, { fromSeq: (ends[i - 1]?.seq ?? before) + 1, toSeq: ends[i].seq }), then = ends[i].timestamp < promoted ? 'solo' : role, ways = waysIn(turn, close, then);
    const shown = (turn.find((event) => event.type === 'input:sent') ?? turn.filter((event) => event.type === 'content').pop())?.seq;
    const model = turn.map(({ type, data }) => (type === 'content' ? (data as { model?: unknown }).model : undefined)).find((each) => typeof each === 'string' && !each.startsWith('<')) ?? '';
    if (ways && shown !== undefined) db().prepare('INSERT OR REPLACE INTO character_turns (conversation_id, seq, role, ways, at, model, read_as) VALUES (?, ?, ?, ?, ?, ?, ?)').run(conversationId, shown, then, ways.join(' '), ends[i].timestamp, model, READING[then]);
    if (then === 'coordinator') for (const { trait, did, seq, about } of chancesIn(turn, team ??= teamBefore(conversationId, turn[0].seq))) db().prepare('INSERT OR REPLACE INTO character_chances (conversation_id, seq, trait, did, about, at, model) VALUES (?, ?, ?, ?, ?, ?, ?)').run(conversationId, seq, trait, Number(did), about, ends[i].timestamp, model);
    mark.run(conversationId, ends[i].seq);
    yield;
  }
  // Any from too long ago to have been read again.
  if (old) db().prepare(`DELETE FROM character_turns AS t WHERE conversation_id = ? AND read_as < ${READ_AS}`).run(conversationId);
  const characterId = ends.length === 0 ? null : met ? personOf(conversationId) : db().prepare('SELECT character_id FROM character_sittings WHERE conversation_id = ?').pluck().get(conversationId) as string | undefined;
  if (!characterId || !isCaughtUp()) return;
  yield* readAssignments();
  if (settle(characterId)) tell({ project: projectOf(conversationId), conversationId });
}

/** The database whose past work is all read, as far as it is needed. Nobody new gets a trait before that: what is usual isn't known yet. */
let caughtUp: Database.Database | null = null;
const unreadable = new Set<string>();
const UNREAD = `(NOT EXISTS (SELECT 1 FROM character_turns_read r WHERE r.conversation_id = c.conversation_id) OR EXISTS (SELECT 1 FROM character_turns t WHERE t.conversation_id = c.conversation_id AND t.read_as < ${READ_AS})) AND c.conversation_id NOT IN (SELECT value FROM json_each(?))`;
/**
 * The next conversation from before turns were read, or were read like this.
 * Everybody who has been met comes first. After them it is the newest in each
 * role, only until there are `OTHERS` turns to say what is usual, and those
 * introduce nobody. What is left to do is always worked out from what is
 * stored, so a restart goes on from there.
 */
function behind(): string | null {
  const skip = JSON.stringify([...unreadable]);
  const theirs = db().prepare(`SELECT c.conversation_id FROM character_sittings s JOIN conversations c ON c.conversation_id = s.conversation_id WHERE ${UNREAD} LIMIT 1`).pluck().get(skip) as string | undefined;
  if (theirs) return theirs;
  for (const [role, which] of [['worker', 'c.picked_up_from IS NOT NULL'], ['coordinator', 'c.picked_up_from IS NULL AND c.coordinator = 1'], ['solo', 'c.picked_up_from IS NULL AND c.coordinator = 0']]) {
    const turns = db().prepare(`SELECT COALESCE(SUM(MIN(n, ?)), 0) FROM (SELECT COUNT(*) AS n FROM character_turns t WHERE role = ? AND read_as >= ${READ_AS} GROUP BY conversation_id)`).pluck().get(RECENT, role) as number;
    const found = turns >= OTHERS ? undefined : db().prepare(`SELECT c.conversation_id FROM conversations c WHERE ${which} AND ${UNREAD} ORDER BY c.created_at DESC LIMIT 1`).pluck().get(skip) as string | undefined;
    if (found) return found;
  }
  return null;
}
function isCaughtUp(): boolean {
  if (caughtUp !== db() && behind() === null) caughtUp = db();
  return caughtUp === db();
}
/** Everybody who has worked, now that what is usual is known. */
function* settleAll(): Generator<void> {
  yield* readAssignments();
  for (const { who, id } of db().prepare('SELECT s.character_id AS who, t.conversation_id AS id, MAX(t.at) FROM character_sittings s JOIN character_turns t ON t.conversation_id = s.conversation_id GROUP BY s.character_id').all() as { who: string; id: string }[]) {
    if (settle(who)) tell({ project: projectOf(id), conversationId: id });
    yield;
  }
}

/** All of it at once, with the past. For tests. */
export function readNow(conversationId: string): void {
  for (const _ of read(conversationId, true));
  if (caughtUp === db()) return;
  for (let id = behind(); id !== null; id = behind()) for (const _ of read(id, false));
  for (const _ of settleAll());
}

const waiting = new Set<string>();
let running = false;
function next(turns?: Generator<void>, of?: string): void {
  setTimeout(() => {
    let left = turns, id = of;
    try {
      if (!left) {
        [id] = waiting;
        if (id !== undefined) { waiting.delete(id); left = read(id, true); }
        else if (caughtUp !== db()) {
          id = behind() ?? undefined;
          if (id === undefined) { caughtUp = db(); left = settleAll(); } else left = read(id, false);
        } else { running = false; return; }
      }
      if (left.next().done) left = undefined;
    } catch (err) {
      left = undefined;
      // Once is enough to try it, or it would be next for ever.
      if (id !== undefined) unreadable.add(id);
      logger.warn('Could not read how somebody worked', { error: err instanceof Error ? err.message : String(err) });
    }
    next(left, id);
  }, 0).unref();
}
function start(): void { if (!running) { running = true; next(); } }

/** A turn has ended here. */
export function noteWork(conversationId: string): void {
  waiting.add(conversationId);
  start();
}
/** The same for any of these that nobody has read yet: they are from before turns were. The rest of the past follows, once in each run of the server. */
export function catchUp(conversationIds: readonly string[]): void {
  const done = new Set(db().prepare('SELECT conversation_id FROM character_turns_read WHERE conversation_id IN (SELECT value FROM json_each(?))').pluck().all(JSON.stringify(conversationIds)) as string[]);
  for (const id of conversationIds) if (!done.has(id)) waiting.add(id);
  if (waiting.size > 0 || caughtUp !== db()) start();
}

// ---------------------------------------------------------------------------
// What keeps happening

interface Turn { conversation_id: string; seq: number; role: string; ways: string; at: number; model: string | null }
interface Chanced { conversation_id: string; seq: number; did: number; about: string; at: number; model: string | null }
type Seen = Turn | Chanced;
interface Kept { character_id: string; trait: Trait; place: number; seen: number; of: number; assignments: number; days: number; since: number }
const has = (each: Seen, trait: Trait): boolean => ('ways' in each ? each.ways.split(' ').includes(trait) : each.did === 1);
const recent = (characterId: string): Turn[] => db().prepare('SELECT t.* FROM character_sittings s JOIN character_turns t ON t.conversation_id = s.conversation_id WHERE s.character_id = ? ORDER BY t.at DESC LIMIT ?').all(characterId, RECENT) as Turn[];

/** The latest of everybody else's in the role, or of one chance leading gives. Read newest first only until there are enough. */
function othersIn(what: { role: string } | { trait: LeadsBy }, characterId: string): Seen[] {
  const found: Seen[] = [], from = new Map<string, number>(), [table, column, value] = 'role' in what ? ['character_turns', 'role', what.role] : ['character_chances', 'trait', what.trait];
  for (const each of db().prepare(`SELECT * FROM ${table} WHERE ${column} = ? AND conversation_id NOT IN (SELECT conversation_id FROM character_sittings WHERE character_id = ?) ORDER BY at DESC`).iterate(value, characterId) as IterableIterator<Seen>) {
    const n = (from.get(each.conversation_id) ?? 0) + 1;
    if (n > RECENT) continue;
    from.set(each.conversation_id, n);
    if (found.push(each) === OTHERS) break;
  }
  return found;
}
/** The latest chances somebody had, over all they have led. */
const chances = (characterId: string, trait: LeadsBy): Chanced[] => db().prepare('SELECT k.* FROM character_sittings s JOIN character_chances k ON k.conversation_id = s.conversation_id WHERE s.character_id = ? AND k.trait = ? ORDER BY k.at DESC, k.seq DESC LIMIT ?').all(characterId, trait, RECENT) as Chanced[];
/** How likely it is to be seen at least `seen` times in `of`, when it usually is in `usual` of them. */
function chance(seen: number, of: number, usual: number): number {
  let one = (1 - usual) ** of, below = 0;
  for (let k = 0; k < seen; k++) { below += one; one *= ((of - k) / (k + 1)) * (usual / (1 - usual)); }
  return 1 - below;
}

/** Works out what keeps happening in somebody's work now, and whether that is any different. */
export function settle(characterId: string): boolean {
  if (!isCaughtUp()) return false;
  const turns = recent(characterId), was = db().prepare('SELECT * FROM character_known_for WHERE character_id = ? ORDER BY place').all(characterId) as Kept[];
  const dropped = new Set(db().prepare('SELECT id FROM character_dropped WHERE character_id = ?').pluck().all(characterId) as string[]);
  // Handing out work and writing to people can take a turn too short to say how they work.
  const led = db().prepare('SELECT MAX(k.at) FROM character_sittings s JOIN character_chances k ON k.conversation_id = s.conversation_id WHERE s.character_id = ?').pluck().get(characterId) as number | null;
  const role = led !== null && led >= (turns[0]?.at ?? 0) ? 'coordinator' : turns[0]?.role, leading = led !== null && led >= (turns.at(-1)?.at ?? 0);
  const titles = assignmentTitles(), inRole = new Map<string, Seen[]>();
  const like = (of: string): Seen[] => { if (!inRole.has(of)) inRole.set(of, othersIn({ role: of }, characterId)); return inRole.get(of)!; };
  const now = TRAITS.flatMap((trait) => {
    const before = was.find((each) => each.trait === trait), leads = isLeadsBy(trait);
    // What they earned in another role stays for as long as it is among their last few turns, and nothing more is earned for it.
    if (role === undefined || (!before && !isOf(role, trait)) || (leads && !leading)) return [];
    const all: Seen[] = leads ? chances(characterId, trait) : turns, seen = all.filter((each) => has(each, trait)), own = seen.length / all.length;
    if (seen.length < (before ? STAYS : APPEARS)) return [];
    const others = leads ? othersIn({ trait }, characterId) : like(isOf(role, trait) ? role : (seen[0] as Turn).role), usually = (others.filter((each) => has(each, trait)).length + 1) / (others.length + 2);
    const onModel = new Map([...new Set(all.map(({ model }) => model))].map((model) => { const same = others.filter((each) => each.model === model); return [model, (same.filter((each) => has(each, trait)).length + ROLE_COUNTS * usually) / (same.length + ROLE_COUNTS)]; }));
    const usual = others.length < ENOUGH ? null : all.reduce((sum, { model }) => sum + onModel.get(model)!, 0) / all.length;
    const occasions = (of: (each: Seen) => string): number => new Set(seen.map(of)).size;
    const assignments = occasions((each) => `${each.conversation_id} ${'about' in each ? each.about : titles(each.conversation_id, each.at)}`), days = occasions(({ at }) => new Date(at).toDateString());
    // A little slack for one they have already, so that nobody flickers.
    const is = before ? usual === null || own >= usual * 0.75 : (assignments > 1 || (!leads && days > 1)) && (usual === null || chance(seen.length, all.length, usual) <= UNLIKELY);
    return is ? [{ trait, seen: seen.length, of: all.length, assignments, days, last: seen[0].at, since: before?.since ?? Date.now(), had: before !== undefined, apart: (own / (usual ?? 1)) * (before ? 1.25 : 1) }] : [];
  }).sort((a, b) => b.apart - a.apart || b.last - a.last);
  const off = (trait: Trait): boolean => dropped.has(`t:${trait}`), shown = now.filter(({ trait }) => !off(trait)).slice(0, 3);
  db().transaction(() => {
    db().prepare('DELETE FROM character_known_for WHERE character_id = ?').run(characterId);
    // One the user took off is still theirs underneath, so that undoing it doesn't mean earning it again.
    [...shown, ...now.filter(({ trait, had }) => had && off(trait))].forEach(({ trait, seen, of, assignments, days, since }, place) => db().prepare('INSERT INTO character_known_for (character_id, trait, place, seen, of, assignments, days, since) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(characterId, trait, place, seen, of, assignments, days, since));
  })();
  return shown.map(({ trait }) => trait).join() !== was.filter(({ trait }) => !off(trait)).map(({ trait }) => trait).join();
}

const kept = (characterIds: readonly string[]): Kept[] => (db().prepare(`SELECT * FROM character_known_for k WHERE character_id IN (SELECT value FROM json_each(?)) AND NOT EXISTS (SELECT 1 FROM character_dropped d WHERE d.character_id = k.character_id AND d.id = 't:' || k.trait) ORDER BY place`).all(JSON.stringify(characterIds)) as Kept[]).filter(({ trait }) => TRAITS.includes(trait));
export function traitsOf(characterIds: readonly string[]): Map<string, Trait[]> {
  const found = new Map<string, Trait[]>();
  for (const { character_id, trait } of kept(characterIds)) found.set(character_id, [...(found.get(character_id) ?? []), trait]);
  return found;
}

const DID: Readonly<Record<Trait, string>> = {
  meticulous: 'Checked the work again after the last change',
  observant: 'Looked at a picture of the result',
  persistent: 'Kept at it when a check failed, until it passed',
  resourceful: 'Went to a skill, the web or earlier work for help',
  collaborative: 'Wrote to a colleague about the work',
  inquisitive: 'Put a question to whoever they work for',
  'self-critical': 'Got a second opinion on their own work',
  methodical: 'Made a change, saw it pass a check, and did that three times or more in one go',
  practical: 'Tried the running thing after the last change',
  experimental: 'Wrote a throwaway script to find something out',
  tidy: 'Cleared up what they had left behind',
  studious: 'Read the project’s own documents before changing anything',
  protective: 'Changed a test along with the code',
  cautious: 'Tried it without effect first, or kept a way back',
  concise: 'Reported on a change in 80 words or fewer',
  talkative: 'Kept saying what they were doing as they went',
  illustrative: 'Showed a picture in their reply',
  'hands-on': 'Changed the code themselves',
  discerning: 'Opened a file or commit that a worker’s report named',
  connecting: 'Named another of the workers when writing to one',
  steady: 'Gave new work to somebody already working for them',
};
const TIMES: Readonly<Record<LeadsBy, string>> = { discerning: 'reports that named any', connecting: 'messages to workers', steady: 'times they handed out work' };
/**
 * How a journal entry says it, as something they did themselves. That the
 * entry was reported in a turn that counts is not enough: of 263 such pairs,
 * read by hand, most were about something else (28 December 2026). Each of
 * these is only as wide as the entries it was read to be right on, so a trait
 * with none, and any entry that says it another way, goes without. `They` is
 * whoever the entry is about, and `quote` is in their own words.
 */
const VISIBLE = /\b(?:look(?:s|ed)? (?:wrong|alike|like|much|burnt)|lit|lights? up|hid(?:e|den|ing)?|behind|overlap\w*|r[au]n(?:ning)? into|cut off|lost against|colou?rs?|painted|screenshots?)\b/;
const UNDONE = /\b(?:couldn[’']t|could not|didn[’']t get to|failed to|never|without)\b/;
const SHOWS: Readonly<Partial<Record<Trait, (line: string, quote: string) => boolean>>> = {
  observant: (line) => /^They (?:saw|spotted|noticed)\b(?! (?:from|live|no|nothing)\b)/.test(line) && VISIBLE.test(line),
  practical: (line) => /^They (?:tried the .* and (?:found|saw)|saw live)\b/.test(line),
  experimental: (line) => /^(?:In (?:a (?:rough )?simulation|small trials)|Replaying [^,]+), They (?:saw|found)\b|^They (?:tried having|found that simulating)\b|(?:^|[,.] )They simulated\b/.test(line),
  resourceful: (line) => /^They (?:looked up|read the research|saw from a study)\b/.test(line),
  'self-critical': (line) => /^They .*(?<!\b(?:no|another’s) )\b(?:a reviewer (?:wasn[’']t sure|disagreed|found)|against a reviewer)\b/.test(line),
  collaborative: (_, quote) => /^(?:[^"“”]*[.,] )?I (?:pointed out (?!to )[^."“”]*\btheir|reported [^."“”]*\bthe \w+ owner|[^."“”]*\btold its \w+)\b/.test(quote) && !/\b(?:not|nothing|n[’']t) (?:reported|told|pointed)|\breported nothing\b/.test(quote),
};
/** A report is logged as its turn ends: 484 of 505 within a second of it (28 December 2026). It only says which turn to look in. */
const NEAR_MS = 1_000;
/** Whether they wrote these words themselves in the turn that starts here. What a subagent of theirs wrote isn't theirs. */
function wroteIn({ conversation_id, seq, at }: Seen, quote: string): boolean {
  const end = getEvents(conversation_id, { fromSeq: seq, types: ['turn:end'] })[0];
  if (end?.timestamp !== at) return false;
  let said = '';
  for (const { type, data } of getEvents(conversation_id, { fromSeq: seq, toSeq: end.seq })) {
    const { blocks = [], parentToolUseId } = (data ?? {}) as { blocks?: { type?: string; text?: unknown }[]; parentToolUseId?: string };
    if (type === 'content' && !parentToolUseId) for (const block of blocks) if (block.type === 'text') said += String(block.text);
  }
  return isIn(quote, said);
}
/** The latest entry of one of these times that shows the trait and still holds. */
function exampleOf(trait: Trait, happened: readonly Seen[], entries: readonly JournalEntry[]): string | undefined {
  const shows = SHOWS[trait];
  return shows && entries.find(({ at, line, quote, work, after }) => {
    const they = line.replaceAll(quote.by, 'They').replaceAll(quote.by.split(' ')[0], 'They');
    return shows(they, quote.text) && !UNDONE.test(they) && !after.some(({ kind }) => kind === 'replaced')
      && happened.some((each) => each.conversation_id === work.conversationId && Math.abs(each.at - at) <= NEAR_MS && wroteIn(each, quote.text));
  })?.id;
}
/** Each with how often and over how much, which says nothing about what the work was, and where to see it if that was in this project. `entries` are those of their journal there that may be read. */
export function traitDetails(characterId: string, project: string, entries: readonly JournalEntry[] = []): TraitDetail[] {
  const turns = recent(characterId);
  return kept([characterId]).map(({ trait, seen, of, assignments, days, since }) => {
    const leads = isLeadsBy(trait), happened = (leads ? chances(characterId, trait) : turns).filter((each) => has(each, trait) && projectOf(each.conversation_id) === project), example = exampleOf(trait, happened, entries);
    return {
      id: `t:${trait}`, trait, since,
      because: `${DID[trait]}, ${seen} of the last ${of} ${leads ? TIMES[trait] : 'times they worked'}${assignments > 1 ? `, across ${assignments} ${leads ? 'pieces of work' : 'assignments'}` : days > 1 ? `, on ${days} different days` : ''}`,
      sources: happened.slice(0, 3).map(({ conversation_id, seq }) => ({ conversationId: conversation_id, seq, messageId: `h-${seq}`, byUser: false })),
      ...(example && { example }),
    };
  });
}
