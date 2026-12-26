/**
 * Codex sends a reply a few characters at a time, and every fragment is an
 * event of its own. The thread is worked out again for each one that arrives,
 * so its cost is the number of events it reads. Joining the fragments first
 * makes that closer to the number of messages.
 */
import type { SessionEvent } from '@liggi/agent-ui-harness/protocol';

interface Fragment { blocks?: { type?: string; text?: string }[]; messageId?: string; parentToolUseId?: string | null; model?: string }

/** The words of an event that is only words, or null. */
function wordsIn(event: SessionEvent): string | null {
  if (event.type !== 'content') return null;
  const { blocks, messageId } = event.data as Fragment;
  const [block] = blocks ?? [];
  return messageId && blocks?.length === 1 && block.type === 'text' && typeof block.text === 'string' ? block.text : null;
}

function goesOn(from: SessionEvent, event: SessionEvent): boolean {
  if (from.runId !== event.runId) return false;
  const a = from.data as Fragment, b = event.data as Fragment;
  return a.messageId === b.messageId && a.parentToolUseId === b.parentToolUseId && a.model === b.model;
}

/**
 * Gives a function that joins each run of fragments into one event, with the
 * seq of its first and the time of its last, as the thread's message has. It
 * remembers its last answer, so an event added at the end is all it reads.
 */
export function createFragmentJoiner(): (events: SessionEvent[]) => SessionEvent[] {
  let read: SessionEvent[] = [], joined: SessionEvent[] = [];
  return (events) => {
    if (events === read) return joined;
    const kept = read.length;
    const extended = kept > 0 && events.length >= kept && events[0] === read[0] && events[kept - 1] === read[kept - 1];
    const next = extended ? joined.slice() : [];
    for (let i = extended ? kept : 0; i < events.length;) {
      const event = events[i++], words = wordsIn(event);
      if (words === null) { next.push(event); continue; }
      const before = next[next.length - 1];
      const earlier = before && goesOn(before, event) ? wordsIn(before) : null;
      const first = earlier === null ? event : before;
      let text = earlier === null ? words : earlier + words, last = event;
      for (; i < events.length && goesOn(event, events[i]); i++) {
        const more = wordsIn(events[i]);
        if (more === null) break;
        text += more;
        last = events[i];
      }
      if (last === event && earlier === null) { next.push(event); continue; }
      const whole = { ...first, timestamp: last.timestamp, data: { ...(first.data as Fragment), blocks: [{ type: 'text', text }] } } as SessionEvent;
      if (earlier === null) next.push(whole);
      else next[next.length - 1] = whole;
    }
    read = events;
    joined = next;
    return joined;
  };
}
