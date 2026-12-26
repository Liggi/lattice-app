import type { SessionEvent } from '@liggi/agent-ui-harness/protocol';

// A single long answer can span thousands of one-word events. Bound both
// the work per request and the extra JSON before HTTP compression.
const MAX_EXTRA_EVENTS = 8192;
const MAX_EXTRA_BYTES = 4 * 1024 * 1024;

function textMessageId(event: SessionEvent): string | undefined {
  if (event.type !== 'content') return;
  const data = event.data as { messageId?: string; blocks?: { type: string }[] } | null;
  if (data?.blocks?.length === 1 && data.blocks[0]?.type === 'text') return data.messageId;
}

/**
 * A backward page includes one surplus event at the front. If it belongs
 * to the text being cut in two, keep reading up to the start of that text.
 * Preserve every sequence number for deduplication with live replay.
 */
export function completeHistoryText(
  events: SessionEvent[],
  readBefore: (beforeSeq: number, limit: number) => SessionEvent[],
): { events: SessionEvent[]; hasMore: boolean } {
  const first = events[1];
  const messageId = textMessageId(first);
  const extra: SessionEvent[] = [];
  let remaining = MAX_EXTRA_BYTES;
  let batch = [events[0]];
  const finish = (hasMore: boolean) => ({ events: extra.reverse().concat(events.slice(1)), hasMore });
  while (batch.length) {
    for (let i = batch.length - 1; i >= 0; i--) {
      const event = batch[i];
      if (!messageId || event.runId !== first.runId || textMessageId(event) !== messageId) {
        return finish(true);
      }
      remaining -= Buffer.byteLength(JSON.stringify(event));
      if (remaining < 0 || extra.length === MAX_EXTRA_EVENTS) {
        return finish(true);
      }
      extra.push(event);
    }
    batch = readBefore(batch[0].seq, 200);
  }
  return finish(false);
}
