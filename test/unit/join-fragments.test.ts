/** Joining a reply's fragments must leave the thread exactly as it was, however the events came in. */
import { describe, expect, it } from 'vitest';
import type { SessionEvent } from '@liggi/agent-ui-harness/protocol';
import { eventsToMessages, eventsToRenderItems, placeWaitingMessages } from '../../src/web/chat/hooks/useHarnessSession.js';
import { historyOf } from '../../src/web/chat/components/Visualiser/Since/history.js';
import { createFragmentJoiner } from '../../src/web/chat/utils/join-fragments.js';
import { foldInbox } from '../../src/types/inbox.js';

let seq = 0;
const event = (type: string, data: unknown, runId = 'run-1'): SessionEvent => ({ sessionId: 'conv-test', runId, seq: ++seq, timestamp: 1_700_000_000_000 + seq * 100, type, data }) as SessionEvent;
const words = (messageId: string, text: string, more: object = {}, runId?: string) => event('content', { messageId, parentToolUseId: null, model: 'm', blocks: [{ type: 'text', text }], ...more }, runId);
const reply = (id: string, text: string, more?: object, runId?: string) => (text.match(/\s?\S+/g) ?? []).map((part) => words(id, part, more, runId));

const EVENTS = [
  event('run:start', { config: { extra: { provider: 'codex' } } }),
  event('input:sent', { text: 'Which route is shorter?' }),
  ...reply('a', 'The coast road is shorter than the ridge.'),
  event('content', { messageId: 'a', parentToolUseId: null, model: 'm', blocks: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'measure' } }] }),
  event('result', { blocks: [{ type: 'tool_result', tool_use_id: 't1', content: '12' }], parentToolUseId: null }),
  ...reply('a', ' It is twelve miles.'),
  event('input:sent', { text: 'And by ferry?' }),
  ...reply('b', 'The ferry takes'),
  event('codex:rateLimits', { rateLimits: {} }),
  // Two agents' words, one between the other's.
  ...reply('b', ' an hour'), ...reply('c', 'Checking the timetable', { parentToolUseId: 't2' }), ...reply('b', ' and a half.'),
  event('content', { messageId: 'd', parentToolUseId: null, model: 'm', blocks: [{ type: 'thinking', thinking: 'one' }] }),
  event('content', { messageId: 'd', parentToolUseId: null, model: 'm', blocks: [{ type: 'thinking', thinking: 'two' }] }),
  event('turn:end', { usage: {} }),
  event('run:start', { config: { extra: { provider: 'codex' } } }, 'run-2'),
  // A new process can give its messages the last one's ids.
  ...reply('b', 'Starting again.', {}, 'run-2'),
  event('turn:end', { usage: {} }, 'run-2'),
];

function thread(events: SessionEvent[]) {
  const inbox = foldInbox(events), { pending, consumed } = placeWaitingMessages(events, inbox);
  return { ...eventsToRenderItems(events, true, new Map(), pending, consumed, inbox.hiddenInputSeqs), messages: eventsToMessages(events, new Map()), history: historyOf(events) };
}

describe('joining the fragments of a reply', () => {
  it('leaves the thread as it was at every step of a live reply', () => {
    const join = createFragmentJoiner();
    for (let n = 1; n <= EVENTS.length; n++) {
      const events = EVENTS.slice(0, n);
      expect(thread(join(events))).toEqual(thread(events));
    }
    expect(join(EVENTS).length).toBe(18);
  });

  it('starts over when events are added in front, dropped or put between', () => {
    const join = createFragmentJoiner();
    for (const events of [EVENTS.slice(5, 20), EVENTS.slice(0, 20), EVENTS.slice(3, 21), [...EVENTS.slice(3, 9), ...EVENTS.slice(10, 21)], EVENTS.slice(3, 21), []]) {
      expect(join(events)).toEqual(createFragmentJoiner()(events));
      expect(thread(join(events))).toEqual(thread(events));
    }
  });

  it('never changes the events it was given', () => {
    const before = structuredClone(EVENTS);
    const join = createFragmentJoiner();
    thread(join(EVENTS.slice(0, 12)));
    thread(join(EVENTS));
    expect(EVENTS).toEqual(before);
  });
});
