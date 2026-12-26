/**
 * How somebody works (`TRAITS`), from what their turns really did. Each turn
 * is read once, after it has ended, and leaves only which of the ways were in
 * it. What somebody is like is settled from their last few turns against what
 * others in the same role do, so it moves as their work does, and volume alone
 * says nothing.
 *
 * It is for the user to read. Nothing here is ever put to an agent.
 */
import type Database from 'better-sqlite3';
import { getEvents } from '../../session-history/repository.js';
import type { RawEvent } from '../../session-history/types.js';
import { TRAITS, type CharacterBook, type Trait } from '../../types/character.js';
import { toolKinds } from '../../utils/work-activity.js';
import { DatabaseProvider } from '../infrastructure/database-provider.js';
import { createLogger } from '../infrastructure/logger.js';
import { assignmentTitles } from './assignment-titles.js';
import { ConversationService } from './conversation-service.js';
import { tell } from './knowledge.js';
import { personOf, projectOf } from './people.js';

const logger = createLogger('WaysOfWorking');
const db = (): Database.Database => DatabaseProvider.getInstance().getDb();

/** What they are like lately. Long enough that a day of odd jobs doesn't change it, and short enough that a changed habit shows within a few days of work. */
export const RECENT = 20;
/** Seen this often in those it is a way they work, and not something that happened; on fewer than the second it isn't any more. */
const APPEARS = 3, STAYS = 2;
/** What others do is judged from this many of their latest turns, which is a millisecond's reading, and not from fewer than the second: too few to call usual. */
const OTHERS = 1000, ENOUGH = 30;
/** Of somebody who was here before turns were read: enough for `RECENT`, since about half of a coordinator's turns are work (803 of 1422 measured, 26 December 2026). */
const LOOK_BACK = 80;

// ---------------------------------------------------------------------------
// What was in a turn

const SESSION = /\bconv-[\w-]+/g;
const CHECK = /^\s*(?:\w+=\S*\s+)*(?:timeout\s+\S+\s+)?(?:(?:npx|pnpm|npm|yarn|bunx?|cargo|go|make|uv|python3?)\s+(?:\S+\s+){0,4}?)?(?:vitest|playwright|pytest|jest|tsc|eslint|ruff|mypy|(?:test|typecheck|lint|check)(?::\S+)?)(?=\s|$)/;
const REVIEWER = /review|refut|critic|oracle/i;
const parts = (command: string): string[] => command.split(/[\n;|&]+/);

/**
 * The ways in one turn, or null when it wasn't one of work. `close` are those
 * they work for and those who work for them: writing to them is the job, and
 * so is reading what they did.
 */
export function waysIn(events: readonly Pick<RawEvent, 'type' | 'data'>[], close: ReadonlySet<string>): Trait[] | null {
  const ways = new Set<Trait>(), checks = new Set<string>();
  let steps = 0, made = false, checked = false, failed = false, mended = false;
  for (const { type, data } of events) {
    const { blocks = [], parentToolUseId } = (data ?? {}) as { blocks?: Record<string, unknown>[]; parentToolUseId?: string };
    if (parentToolUseId || (type !== 'content' && type !== 'result')) continue;
    for (const block of blocks) {
      if (block.type === 'text' && /^\W*question for\b/i.test(String(block.text))) ways.add('inquisitive');
      if (block.type === 'tool_result' && checks.has(String(block.tool_use_id))) {
        const text = typeof block.content === 'string' ? block.content : JSON.stringify(block.content ?? '');
        if (block.is_error || /\b[1-9]\d* failed\b|error TS\d/.test(text)) { failed = true; mended = false; }
        else if (failed && mended) ways.add('persistent');
      }
      if (block.type !== 'tool_use') continue;
      steps += 1;
      const name = String(block.name), input = (block.input ?? {}) as Record<string, unknown>, command = typeof input.command === 'string' ? input.command : '';
      // A note to themselves in a temp folder isn't the work.
      const kinds = toolKinds(name, command ? { command: command.replace(/>\s*\/tmp\/\S+/g, '') } : input), others = (command.match(SESSION) ?? []).filter((id) => !close.has(id));
      if (kinds.includes('make') || /^apply_?patch$/i.test(name)) { made = true; checked = false; mended = failed; }
      if (parts(command).some((part) => CHECK.test(part))) { checked = made; checks.add(String(block.id)); }
      if (made && (kinds[0] === 'picture' || /^view_?image$/i.test(name))) ways.add('observant');
      if (/^(Skill|WebSearch|WebFetch)$/.test(name) || /\bknowledge_base ask\b|\blkb\s+(search|show|session)\b/.test(command) || (others.length > 0 && /\bsession["']*\s+(transcript|recall|event)\b/.test(command))) ways.add('resourceful');
      if (others.length > 0 && /\bsession["']*\s+send\b/.test(command)) ways.add('collaborative');
      if (name === 'AskUserQuestion' || /\blattice["']*\s+ask\b/.test(command)) ways.add('inquisitive');
      if ((/^(Agent|Task)$/.test(name) && REVIEWER.test(String(input.subagent_type ?? ''))) || (name === 'Skill' && REVIEWER.test(String(input.skill ?? ''))) || parts(command).some((part) => /^\s*(codex\s+(exec|review)|oracle)\b/.test(part))) ways.add('self-critical');
    }
  }
  if (made && checked) ways.add('meticulous');
  // A look at one or two things to answer a question is not work to tell anything by.
  return made || steps > 2 ? TRAITS.filter((trait) => ways.has(trait)) : null;
}

/** Reads the turns that have ended since the last time, one at a step, so that a long log never holds anybody up. */
function* read(conversationId: string): Generator<void> {
  const service = ConversationService.getInstance(), conversation = service.getConversation(conversationId);
  const mark = db().prepare('INSERT INTO character_turns_read (conversation_id, read_to) VALUES (?, ?) ON CONFLICT (conversation_id) DO UPDATE SET read_to = excluded.read_to');
  const before = db().prepare('SELECT read_to FROM character_turns_read WHERE conversation_id = ?').pluck().get(conversationId) as number | undefined;
  if (before === undefined) mark.run(conversationId, 0);
  // A session made only to check something says nothing about how anybody works.
  if (!conversation || service.wasCreatedHidden(conversationId)) return;
  const ends = getEvents(conversationId, { fromSeq: (before ?? 0) + 1, types: ['turn:end'] });
  const close = new Set([conversationId, conversation.pickedUpFrom ?? '', ...db().prepare('SELECT conversation_id FROM conversations WHERE picked_up_from = ?').pluck().all(conversationId) as string[]]);
  const role = conversation.pickedUpFrom ? 'worker' : conversation.coordinator ? 'coordinator' : 'solo';
  for (let i = Math.max(0, ends.length - LOOK_BACK); i < ends.length; i++) {
    const turn = getEvents(conversationId, { fromSeq: (ends[i - 1]?.seq ?? before ?? 0) + 1, toSeq: ends[i].seq, types: ['input:sent', 'content', 'result'] }), ways = waysIn(turn, close);
    const shown = (turn.find((event) => event.type === 'input:sent') ?? turn.filter((event) => event.type === 'content').pop())?.seq;
    if (ways && shown !== undefined) db().prepare('INSERT OR REPLACE INTO character_turns (conversation_id, seq, role, ways, at) VALUES (?, ?, ?, ?, ?)').run(conversationId, shown, role, ways.join(' '), ends[i].timestamp);
    mark.run(conversationId, ends[i].seq);
    yield;
  }
  const characterId = ends.length ? personOf(conversationId) : null;
  if (characterId && settle(characterId)) tell({ project: projectOf(conversationId), conversationId });
}

/** All of it at once. For tests. */
export const readNow = (conversationId: string): void => { for (const _ of read(conversationId)); };

const waiting = new Set<string>();
let running = false;
function next(turns?: Generator<void>): void {
  setTimeout(() => {
    let left = turns;
    try {
      if (!left) {
        const [id] = waiting;
        if (id === undefined) { running = false; return; }
        waiting.delete(id);
        left = read(id);
      }
      if (left.next().done) left = undefined;
    } catch (err) {
      left = undefined;
      logger.warn('Could not read how somebody worked', { error: err instanceof Error ? err.message : String(err) });
    }
    next(left);
  }, 0).unref();
}

/** A turn has ended here. */
export function noteWork(conversationId: string): void {
  waiting.add(conversationId);
  if (!running) { running = true; next(); }
}
/** The same for any of these that nobody has read yet: they are from before turns were. */
export function catchUp(conversationIds: readonly string[]): void {
  const done = new Set(db().prepare('SELECT conversation_id FROM character_turns_read WHERE conversation_id IN (SELECT value FROM json_each(?))').pluck().all(JSON.stringify(conversationIds)) as string[]);
  for (const id of conversationIds) if (!done.has(id)) noteWork(id);
}

// ---------------------------------------------------------------------------
// What they are like

interface Turn { conversation_id: string; seq: number; role: string; ways: string; at: number }
interface Kept { character_id: string; trait: Trait; seen: number; of: number; since: number }
const has = (turn: Pick<Turn, 'ways'>, trait: Trait): boolean => turn.ways.split(' ').includes(trait);
const recent = (characterId: string): Turn[] => db().prepare('SELECT t.* FROM character_sittings s JOIN character_turns t ON t.conversation_id = s.conversation_id WHERE s.character_id = ? ORDER BY t.at DESC LIMIT ?').all(characterId, RECENT) as Turn[];

/** Works out what somebody is like now, and whether that is any different. */
export function settle(characterId: string): boolean {
  const turns = recent(characterId), was = db().prepare('SELECT * FROM character_traits WHERE character_id = ? ORDER BY place').all(characterId) as Kept[];
  const dropped = new Set(db().prepare('SELECT id FROM character_dropped WHERE character_id = ?').pluck().all(characterId) as string[]);
  const others = turns.length === 0 ? [] : db().prepare('SELECT ways FROM character_turns WHERE role = ? AND conversation_id NOT IN (SELECT conversation_id FROM character_sittings WHERE character_id = ?) ORDER BY at DESC LIMIT ?').all(turns[0].role, characterId, OTHERS) as Pick<Turn, 'ways'>[];
  const titles = assignmentTitles();
  const now = TRAITS.flatMap((trait) => {
    const seen = turns.filter((turn) => has(turn, trait)), before = was.find((each) => each.trait === trait);
    const usual = others.length < ENOUGH ? null : (others.filter((turn) => has(turn, trait)).length + 1) / (others.length + 2), own = seen.length / turns.length;
    const occasions = (of: (turn: Turn) => string): number => new Set(seen.map(of)).size;
    const again = occasions(({ conversation_id, at }) => `${conversation_id} ${titles(conversation_id, at)}`) > 1 || occasions(({ at }) => new Date(at).toDateString()) > 1;
    // A little slack for one they have already, so that nobody flickers.
    const is = before ? seen.length >= STAYS && (usual === null || own >= usual * 0.75) : seen.length >= APPEARS && again && (usual === null || own >= usual);
    return is && !dropped.has(`t:${trait}`) ? [{ trait, seen: seen.length, since: before?.since ?? Date.now(), apart: (own / (usual ?? 1)) * (before ? 1.25 : 1) }] : [];
  }).sort((a, b) => b.apart - a.apart).slice(0, 3);
  db().transaction(() => {
    db().prepare('DELETE FROM character_traits WHERE character_id = ?').run(characterId);
    now.forEach(({ trait, seen, since }, place) => db().prepare('INSERT INTO character_traits (character_id, trait, place, seen, of, since) VALUES (?, ?, ?, ?, ?, ?)').run(characterId, trait, place, seen, turns.length, since));
  })();
  return now.map(({ trait }) => trait).join() !== was.map(({ trait }) => trait).join();
}

const kept = (characterIds: readonly string[]): Kept[] => db().prepare('SELECT * FROM character_traits WHERE character_id IN (SELECT value FROM json_each(?)) ORDER BY place').all(JSON.stringify(characterIds)) as Kept[];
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
  inquisitive: 'Asked rather than assumed',
  'self-critical': 'Got a second opinion on their own work',
};
/** Each with how often, which says nothing about what the work was, and where to see it if that was in this project. */
export function traitDetails(characterId: string, project: string): CharacterBook['traitDetails'] {
  const turns = recent(characterId).filter((turn) => projectOf(turn.conversation_id) === project);
  return kept([characterId]).map(({ trait, seen, of, since }) => ({
    id: `t:${trait}`, trait, since, because: `${DID[trait]}, ${seen} of the last ${of} times they worked`,
    sources: turns.filter((turn) => has(turn, trait)).slice(0, 3).map(({ conversation_id, seq }) => ({ conversationId: conversation_id, seq, messageId: `h-${seq}`, byUser: false })),
  }));
}
