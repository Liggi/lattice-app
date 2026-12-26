/**
 * Who a session or a project is with, and what they earned in it
 * (types/character.ts). Who they are as a person is in `people.ts`.
 *
 * The keepsake is settled once. It is from the first exchange that settled or made something,
 * read from the conversation's own log, so a conversation from before this has
 * one from what really happened in it.
 */
import type Database from 'better-sqlite3';
import type { Character, Habit, Keepsake } from '../../types/character.js';
import { DECISION_ANSWERED_EVENT } from '../../types/decisions.js';
import { INPUT_DELIVERED_EVENT } from '../../types/immediate-delivery.js';
import { INBOX_QUEUED_EVENT, INBOX_READ_EVENT, INBOX_WITHDRAWN_EVENT } from '../../types/inbox.js';
import { PROJECT_NOTED_EVENT, type ProjectNotedData } from '../../types/project-state.js';
import type { SessionEvent } from '@liggi/agent-ui-harness/protocol';
import { getEvents, getEventsVersion } from '../../session-history/repository.js';
import type { RawEvent } from '../../session-history/types.js';
import { DatabaseProvider } from '../infrastructure/database-provider.js';
import { createLogger } from '../infrastructure/logger.js';
import { ConversationService } from './conversation-service.js';
import { peopleIn } from './people.js';
import { usersMessages } from './message-reactions.js';
import { SessionInfoService } from './session-info-service.js';

const logger = createLogger('Characters');
const db = (): Database.Database => DatabaseProvider.getInstance().getDb();

const TALK = ['input:sent', 'input:resent', INBOX_QUEUED_EVENT, INBOX_READ_EVENT, INPUT_DELIVERED_EVENT, INBOX_WITHDRAWN_EVENT, DECISION_ANSWERED_EVENT, PROJECT_NOTED_EVENT];
const WORK = ['content', 'result', 'input:sent', 'turn:end', 'run:end', 'run:error', 'stop:requested'];
/** Events read at a time, so that a long log isn't all in memory at once. */
const PAGE = 2_000;
const EDITS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'ApplyPatch']);

interface Row { kept_because: Keepsake['because'] | null; kept_seq: number | null; kept_at: number | null; read_to: number }

function rowOf(id: string, habit: Habit): Row {
  const read = (): Row | undefined => db().prepare('SELECT kept_because, kept_seq, kept_at, read_to FROM characters WHERE conversation_id = ?').get(id) as Row | undefined;
  const had = read();
  if (had) return had;
  db().prepare('INSERT OR IGNORE INTO characters (conversation_id, habit, read_to) VALUES (?, ?, 0)').run(id, habit);
  return read()!;
}

type Found = { keepsake: Keepsake; when: number };
type Block = { type: string; id?: string; name?: string; tool_use_id?: string; is_error?: boolean };

/**
 * Only the tools that do nothing but change a file. What a shell command did
 * can't be told from its text: `git log --grep='first commit'` reads, and a
 * keepsake is never put right afterwards.
 */
const changesFiles = ({ type, name }: Block): boolean => type === 'tool_use' && EDITS.has(name ?? '');

/** What the log holds from `from` on. `readTo` is how far it needn't be read again. */
function look(id: string, from: number): { found: Found | null; readTo: number } {
  const end = getEventsVersion(id, [...TALK, ...WORK]).maxSeq;
  if (end <= from) return { found: null, readTo: from };
  const talk = getEvents(id, { types: TALK });
  const at = new Map(talk.map((event) => [event.seq, event]));
  const messages = usersMessages(talk as unknown as SessionEvent[])
    .flatMap(({ messageId, readAt }) => (readAt === null ? [] : [{ seq: Number(messageId.slice(2)), readAt }]))
    .sort((a, b) => a.readAt - b.readAt);
  const keep = (because: Keepsake['because'], message: { seq: number }, when: number): Found => (
    { when, keepsake: { because, messageId: `h-${message.seq}`, seq: message.seq, at: at.get(message.seq)!.timestamp } });
  const before = (seq: number): { seq: number; readAt: number } | undefined => messages.filter(({ readAt }) => readAt < seq).at(-1);

  const decisions = [
    ...messages.filter(({ seq }) => at.get(seq)?.type === (DECISION_ANSWERED_EVENT as string)).map((message) => keep('decided', message, message.seq)),
    ...talk.flatMap((event) => {
      const note = event.data as ProjectNotedData;
      const message = event.type === (PROJECT_NOTED_EVENT as string) && note.kind === 'decision' && note.by === 'user' && before(event.seq);
      // What they opened with is where the work starts, not something it came to.
      return message && message !== messages[0] ? [keep('decided', message, event.seq)] : [];
    }),
  ].sort((a, b) => a.when - b.when);
  const decided = decisions[0] ?? null;

  // The first turn that changed files, ended by itself, and was answered.
  const until = decided?.when ?? end;
  let changed: number | null = null, stopped = false;
  const asked = new Set<string>();
  const settle = (): void => { changed = null; stopped = false; asked.clear(); };
  // A turn may be under way where the last look ended, so it goes back to where that one began.
  let turn = from + 1;
  for (let start = from + 1; start <= until; start += PAGE) {
    for (const event of getEvents(id, { fromSeq: start, toSeq: Math.min(start + PAGE - 1, until), types: WORK }) as RawEvent[]) {
      if (event.type === 'content' || event.type === 'result') {
        const { blocks, parentToolUseId } = event.data as { blocks?: Block[]; parentToolUseId?: string | null };
        if (parentToolUseId) continue;
        for (const block of blocks ?? []) {
          if (changesFiles(block) && block.id) asked.add(block.id);
          else if (block.type === 'tool_result' && !block.is_error && asked.has(block.tool_use_id ?? '')) changed ??= event.seq;
        }
      } else if (event.type === 'stop:requested') stopped = true;
      else if (event.type !== 'input:sent') {
        const made = event.type === 'turn:end' && !(event.data as { error?: unknown } | null)?.error && !stopped ? changed : null;
        const message = made !== null && before(made);
        if (message) {
          // They have not written back yet: the next look starts from this turn again.
          if (!messages.some(({ readAt }) => readAt > event.seq)) return { found: decided, readTo: turn - 1 };
          return { found: keep('made', message, made!), readTo: end };
        }
        settle();
        turn = event.seq + 1;
      }
    }
  }
  return { found: decided, readTo: turn - 1 };
}

function keepsakeOf(id: string, row: Row): Keepsake | null {
  if (row.kept_seq !== null) return { because: row.kept_because!, messageId: `h-${row.kept_seq}`, seq: row.kept_seq, at: row.kept_at! };
  const { found, readTo } = look(id, row.read_to);
  if (found) {
    const { because, seq, at } = found.keepsake;
    db().prepare('UPDATE characters SET kept_because = ?, kept_seq = ?, kept_at = ? WHERE conversation_id = ? AND kept_seq IS NULL').run(because, seq, at, id);
    return found.keepsake;
  }
  if (readTo > row.read_to) db().prepare('UPDATE characters SET read_to = ? WHERE conversation_id = ?').run(readTo, id);
  return null;
}

/** Why a conversation can't be made a project, or null when it can. */
export function promotionRefusal(id: string): { code: 'not-found' | 'works-for-another' | 'read-only'; reason: string } | null {
  const conversation = ConversationService.getInstance().getConversation(id);
  if (!conversation) return { code: 'not-found', reason: 'This session could not be found.' };
  if (conversation.pickedUpFrom) return { code: 'works-for-another', reason: 'This session works for another one, so it can’t be made a project of its own.' };
  if (SessionInfoService.getInstance().getSessionInfoSync(id)?.imported_at) return { code: 'read-only', reason: 'This session was imported and can only be read.' };
  return null;
}

/**
 * Who this conversation is with. Null for somebody who works for another
 * session, and when it can't be read: the scenes do without it, and the log
 * says why.
 */
export function characterOf(id: string): Character | null {
  try {
    const service = ConversationService.getInstance(), conversation = service.getConversation(id);
    if (!conversation || conversation.pickedUpFrom) return null;
    const promotedAt = service.getPromotedAt(id), person = peopleIn([id]).get(id)!, row = rowOf(id, person.habit);
    return {
      characterId: person.characterId,
      conversationId: id,
      role: conversation.coordinator ? 'coordinator' : 'solo',
      origin: conversation.coordinator && promotedAt === null ? 'founded' : 'camp',
      startedAt: Date.parse(conversation.createdAt),
      promotedAt,
      habit: person.habit,
      keepsake: keepsakeOf(id, row),
      canPromote: !conversation.coordinator && promotionRefusal(id) === null,
    };
  } catch (err) {
    logger.warn('Could not work out who this conversation is with', { id, error: err instanceof Error ? err.message : String(err) });
    return null;
  }
}
