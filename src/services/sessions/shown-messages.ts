/**
 * Which message of a chat to open for something that happened in it. What a
 * session is sent goes through its inbox, and the chat draws each message
 * where it was queued and hides the delivery that carried it (types/inbox.ts),
 * so a link to the delivery would open on nothing. Only links are put right
 * here: what is stored still names what the session read.
 */
import type { SessionEvent } from '@liggi/agent-ui-harness/protocol';
import { seqsOfTypes } from '../../session-history/repository.js';
import type { ItemSource } from '../../types/character.js';
import { foldInbox, INBOX_QUEUED_EVENT, INBOX_READ_EVENT, INBOX_WITHDRAWN_EVENT, type InboxItem } from '../../types/inbox.js';
import { INPUT_DELIVERED_EVENT } from '../../types/immediate-delivery.js';
import { parseJson } from '../../utils/json.js';
import { DatabaseProvider } from '../infrastructure/database-provider.js';

const SENT = ['input:sent', 'input:resent', INBOX_QUEUED_EVENT, INBOX_READ_EVENT, INBOX_WITHDRAWN_EVENT, INPUT_DELIVERED_EVENT];

/** What the inbox is folded from. Without the messages themselves: with their pictures those of one real chat came to 151MB, and held the server for 0.6 seconds. */
function deliveriesIn(conversationId: string): SessionEvent[] {
  const rows = DatabaseProvider.getInstance().getDb().prepare(
    `SELECT seq, type, timestamp, json_extract(data, '$.id', '$.source', '$.sender', '$.sourceSeq', '$.ids', '$.sentSeq', '$.status') AS said FROM harness_events WHERE session_id = ? AND seq IN (${seqsOfTypes('session_id = ?', SENT)}) ORDER BY seq`,
  ).all(conversationId, conversationId, ...SENT) as { seq: number; type: string; timestamp: number; said: string }[];
  return rows.map(({ said, ...event }) => {
    const [id, source, sender, sourceSeq, ids, sentSeq, status] = parseJson(said) as unknown[];
    return { ...event, data: { id, source, sender, sourceSeq, ids, sentSeq, status } } as unknown as SessionEvent;
  });
}

/** A worker's report or question is drawn by its own event. What the server wrote for the session alone isn't drawn. */
const drawnAt = ({ source, event, sourceSeq }: InboxItem): number | null =>
  source === 'user' || source === 'agent' ? event.seq : source === 'worker-report' || source === 'worker-question' ? sourceSeq : null;

export interface ShownMessages {
  /** The first message a delivery carried, or `seq` itself when it isn't one or carried nothing the chat draws. */
  at: (conversationId: string, seq: number) => number;
  /** The message from `sender` that gave a session the work it was put on at `when`. */
  bringing: (conversationId: string, sender: string, when: number) => number | null;
}

/** Reads each conversation once, so make one for each answer. */
export function shownMessages(): ShownMessages {
  const kept = new Map<string, { sent: SessionEvent[]; items: InboxItem[]; hidden: ReadonlySet<number> }>();
  const read = (id: string) => {
    const had = kept.get(id);
    if (had) return had;
    const events = deliveriesIn(id), { items, hiddenInputSeqs } = foldInbox(events);
    const all = { sent: events.filter(({ type }) => type === 'input:sent'), items, hidden: hiddenInputSeqs };
    kept.set(id, all);
    return all;
  };
  const at = (id: string, seq: number): number => {
    const { items, hidden } = read(id);
    if (!hidden.has(seq)) return seq;
    const drawn = items.flatMap((item) => (item.readBySeq === seq ? drawnAt(item) ?? [] : []));
    return drawn.length > 0 ? Math.min(...drawn) : seq;
  };
  return {
    at,
    bringing: (id, sender, when) => {
      const { sent, items } = read(id), first = sent.find(({ timestamp }) => timestamp >= when);
      // It is queued as the work is given, so of those not yet read by then it is the nearest. It may be delivered along with others, or after them.
      const [brought] = items
        .filter((item) => item.sender === sender && !item.legacy && (first === undefined || (item.event.seq < first.seq && (item.readBySeq === null || item.readBySeq >= first.seq))))
        .sort((a, b) => Math.abs(a.event.timestamp - when) - Math.abs(b.event.timestamp - when));
      return brought ? brought.event.seq : first ? at(id, first.seq) : null;
    },
  };
}

/** The same sources, each opening on something the chat draws. The user's own words were found among what it draws. */
export const drawn = (sources: readonly ItemSource[], shown: ShownMessages): ItemSource[] => sources.map((source) => {
  if (source.byUser) return source;
  const seq = shown.at(source.conversationId, source.seq);
  return { ...source, seq, messageId: `h-${seq}` };
});
