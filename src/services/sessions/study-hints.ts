/**
 * Hints a coordinator leaves under its replies (`lattice session hint`, see
 * types/study-hint.ts). One is written during the turn, before there is a reply
 * to put it on, and goes on the reply the turn ends on. Both are in the log, so
 * a server restart in between loses nothing.
 */
import type { SessionEvent, TurnEndData } from '@liggi/agent-ui-harness/protocol';
import { withoutQuietTurnMarker } from '../../constants/quiet-turn.js';
import { appendCustomHarnessEvent } from '../../harness/harness-custom-events.js';
import { getHarnessSessionManager } from '../../harness/setup.js';
import { getEvents, iterateEventsNewestFirst } from '../../session-history/repository.js';
import { HINT_OFFERED_EVENT, HINT_PLACED_EVENT, type HintOfferedData, type HintPlacedData, type StudyHint } from '../../types/study-hint.js';
import { ConversationService } from './conversation-service.js';

/** Keeps a hint for the reply being written, in place of any before it. Returns why not, when it can't. */
export function offerHint(conversationId: string, hint: StudyHint): string | null {
  const manager = getHarnessSessionManager();
  if (!manager) throw new Error('No harness session manager');
  if (!ConversationService.getInstance().getConversation(conversationId)?.coordinator) return 'only a coordinator leaves hints, under its own replies';
  if (manager.inspect(conversationId)?.status !== 'streaming') return 'a hint goes on the reply you are writing, and no turn is running';
  appendCustomHarnessEvent(manager, conversationId, HINT_OFFERED_EVENT, { hint } satisfies HintOfferedData);
  return null;
}

const isCompaction = ({ data }: { data: unknown }): boolean => (data as TurnEndData | null)?.compact === true;

/** The page's id for the last thing said to the user in these events: the reply, whatever steps come after it. */
function lastSaid(events: readonly { type: string; seq: number; data: unknown }[]): string | null {
  // Codex logs a message a few letters at a time, the quiet marker included, so each is put together first.
  const said = new Map<string, string>();
  for (const { type, seq, data } of events) {
    if (type !== 'content') continue;
    const { messageId, blocks, parentToolUseId } = data as { messageId?: string; blocks?: { type: string; text?: string }[]; parentToolUseId?: string | null };
    if (parentToolUseId) continue;
    const id = `h-${messageId ?? seq}`;
    said.set(id, (said.get(id) ?? '') + (blocks ?? []).map((block) => (block.type === 'text' ? block.text ?? '' : '')).join(''));
  }
  return [...said].reverse().find(([, words]) => withoutQuietTurnMarker(words).trim())?.[0] ?? null;
}

/**
 * Called as every turn ends. A turn that failed, was stopped or said nothing has
 * no reply for a hint to be on. What belongs to the turn is what came after the
 * last end or stop. A stop is not always of a turn: an idle conversation's
 * process is stopped too, and its next turn is a turn like any other.
 */
export function placeHint({ sessionId, seq, data }: SessionEvent): void {
  if (isCompaction({ data }) || (data as TurnEndData | null)?.error) return;
  let hint: StudyHint | undefined, start = 0;
  for (const event of iterateEventsNewestFirst(sessionId, [HINT_OFFERED_EVENT, 'turn:end', 'stop:requested'])) {
    if (event.seq >= seq || (event.type === 'turn:end' && isCompaction(event))) continue;
    if ((event.type as string) === HINT_OFFERED_EVENT) { hint ??= (event.data as HintOfferedData).hint; continue; }
    start = event.seq;
    break;
  }
  if (!hint) return;
  const messageId = lastSaid(getEvents(sessionId, { fromSeq: start + 1, toSeq: seq, types: ['content'] })), manager = getHarnessSessionManager();
  if (messageId && manager) appendCustomHarnessEvent(manager, sessionId, HINT_PLACED_EVENT, { messageId, hint } satisfies HintPlacedData);
}
