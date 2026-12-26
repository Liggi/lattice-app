/**
 * What was said and decided in a project between two of the user's messages.
 *
 * The page loads a conversation's newest hundred events, and a coordinator
 * writes its words a few at a time among its tool calls, so that is often only
 * the last minute. This reads the log itself, back to when the user last
 * wrote, and leaves out everything that is not part of the conversation.
 */

import type { SessionEvent } from '@liggi/agent-ui-harness/protocol';
import { getEvents } from '../../session-history/repository.js';
import { DatabaseProvider } from '../infrastructure/database-provider.js';
import { externalizeEventImages } from '../../harness/event-images.js';
import { DECISION_ACTION_RAN_EVENT, DECISION_ANSWERED_EVENT, DECISION_ASKED_EVENT, DECISION_DISMISSED_EVENT, DECISION_SETTLED_EVENT, DECISION_WITHDRAWN_EVENT } from '../../types/decisions.js';
import { EXPLAIN_ASKED_EVENT, EXPLAIN_CHECKED_EVENT, EXPLAIN_DISPUTED_EVENT, EXPLAIN_FINISHED_EVENT, EXPLAIN_HINT_EVENT } from '../../types/explain.js';
import { FEEDBACK_PROPOSED_EVENT } from '../../types/feedback.js';
import { REPLY_HELD_EVENT, REPLY_SENT_EVENT, REPLY_UNDONE_EVENT } from '../../types/held-replies.js';
import { INPUT_DELIVERED_EVENT } from '../../types/immediate-delivery.js';
import { foldInbox, INBOX_QUEUED_EVENT, INBOX_READ_EVENT, INBOX_WITHDRAWN_EVENT } from '../../types/inbox.js';
import type { MessageStretch } from '../../types/message-stretch.js';
import { PROJECT_NOTED_EVENT, USER_SENT_EVENT } from '../../types/project-state.js';
import { isWorkerInput, stripContextRestore, stripPreamble, WORKER_EVENT_TYPES, WORKER_REPORT_SUMMARY_EVENT } from '../../types/worker-events.js';

const TYPES = [
  'content', 'turn:end', 'run:start', 'run:end', 'run:error',
  'input:sent', 'input:resent', INBOX_QUEUED_EVENT, INBOX_READ_EVENT, INBOX_WITHDRAWN_EVENT, INPUT_DELIVERED_EVENT,
  ...WORKER_EVENT_TYPES, WORKER_REPORT_SUMMARY_EVENT,
  DECISION_ASKED_EVENT, DECISION_ANSWERED_EVENT, DECISION_SETTLED_EVENT, DECISION_DISMISSED_EVENT, DECISION_WITHDRAWN_EVENT, DECISION_ACTION_RAN_EVENT,
  REPLY_HELD_EVENT, REPLY_UNDONE_EVENT, REPLY_SENT_EVENT,
  EXPLAIN_ASKED_EVENT, EXPLAIN_CHECKED_EVENT, EXPLAIN_HINT_EVENT, EXPLAIN_DISPUTED_EVENT, EXPLAIN_FINISHED_EVENT,
  FEEDBACK_PROPOSED_EVENT, PROJECT_NOTED_EVENT,
];

/**
 * The most events read at once. Projects from before `user:sent` was recorded
 * have up to 45,000 with no message marked among them, which would hold up the
 * server. The longest marked stretch in the eight busiest was 2,863
 * (25 Dec 2026), so these still come in one piece.
 */
const MOST = 3000;

interface TextBlock { type: string; text?: string }

/** A message's words, joined from the pieces they were written in; null for a piece with none. */
function words(event: SessionEvent): TextBlock[] | null {
  const data = event.data as { blocks?: TextBlock[]; parentToolUseId?: string | null };
  if (data.parentToolUseId) return null;
  const text = data.blocks?.filter((block) => block.type === 'text' && block.text) ?? [];
  return text.length > 0 ? text : null;
}

function conversationOf(raw: readonly SessionEvent[]): SessionEvent[] {
  const { hiddenInputSeqs } = foldInbox(raw);
  const kept: SessionEvent[] = [];
  let writing: { id: string; blocks: TextBlock[]; broken: boolean; event: SessionEvent } | null = null;
  for (const event of raw) {
    switch (event.type as string) {
      case 'content': {
        const id = (event.data as { messageId?: string }).messageId;
        const blocks = words(event);
        if (!blocks) {
          // The words after a step the agent took start a paragraph of their own.
          if (writing && writing.id === id) writing.broken = true;
          break;
        }
        if (writing && id !== undefined && writing.id === id) {
          const last = writing.blocks.at(-1)!;
          const [first, ...rest] = blocks;
          if (writing.broken) writing.blocks.push({ ...first });
          else last.text = `${last.text}${first.text}`;
          writing.blocks.push(...rest);
          writing.broken = false;
          writing.event.timestamp = event.timestamp;
          break;
        }
        const copy = { ...event, data: { ...(id === undefined ? {} : { messageId: id }), blocks: blocks.map((block) => ({ ...block })) } };
        kept.push(copy);
        writing = id === undefined ? null : { id, blocks: copy.data.blocks, broken: false, event: copy };
        break;
      }
      case 'input:sent': {
        // What was handed over repeats the messages it carried, behind everything the server restored for the agent.
        const data = event.data as { text?: string; source?: string };
        const text = stripPreamble(stripContextRestore(data.text ?? ''));
        kept.push({ ...event, data: hiddenInputSeqs.has(event.seq) || isWorkerInput(text) ? { source: data.source, text: '' } : { ...data, text } });
        break;
      }
      case 'run:start': {
        const provider = (event.data as { config?: { extra?: { provider?: unknown } } }).config?.extra?.provider;
        kept.push({ ...event, data: { config: { extra: { provider } } } });
        writing = null;
        break;
      }
      case PROJECT_NOTED_EVENT:
        if ((event.data as { by?: string }).by === 'user') kept.push(event);
        break;
      default:
        kept.push(event);
    }
  }
  return kept;
}

/** From the user's last message, or the one before event `before`, up to there. */
export function readMessageStretch(conversationId: string, before?: number): MessageStretch {
  const db = DatabaseProvider.getInstance().getDb();
  const { first, last } = db.prepare('SELECT MIN(seq) AS first, MAX(seq) AS last FROM harness_events WHERE session_id = ?')
    .get(conversationId) as { first: number | null; last: number | null };
  if (first === null || last === null) return { events: [], upTo: 0, before: null };
  const end = before === undefined ? last : Math.min(before - 1, last);
  const { sent } = db.prepare('SELECT MAX(seq) AS sent FROM harness_events WHERE session_id = ? AND type = ? AND seq <= ?')
    .get(conversationId, USER_SENT_EVENT, end) as { sent: number | null };
  const from = Math.max(sent ?? first, end - MOST + 1, first);
  const raw = getEvents(conversationId, { fromSeq: from, toSeq: end, types: TYPES })
    .map(({ seq, runId, timestamp, type, data }): SessionEvent => ({ sessionId: conversationId, seq, runId, timestamp, type: type as SessionEvent['type'], data }));
  return {
    events: conversationOf(raw).map((event) => externalizeEventImages(conversationId, event)),
    upTo: end,
    before: from > first ? from : null,
  };
}
