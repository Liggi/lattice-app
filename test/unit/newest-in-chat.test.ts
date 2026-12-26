/**
 * What counts as something new in a conversation. A coordinator's chat goes
 * back to the place it was left only while there is nothing newer, and its
 * balloon in a scene is for a reply that hasn't been read to its end.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { SessionEvent } from '@liggi/agent-ui-harness/protocol';
import { eventsToRenderItems } from '../../src/web/chat/hooks/useHarnessSession';
import { newestIn, newestSaid } from '../../src/web/chat/utils/newest';

let log: SessionEvent[] = [];
const add = (type: string, data: unknown): number => {
  const at = 1000 * (log.length + 1);
  log.push({ sessionId: 'conv-1', runId: 'run-1', seq: log.length + 1, timestamp: at, type, data } as SessionEvent);
  return at;
};
const say = (messageId: string, text: string) => add('content', { messageId, blocks: [{ type: 'text', text }] });
const items = (events = log) => eventsToRenderItems(events, false, new Map()).renderItems;

beforeEach(() => { log = []; });

describe('the newest thing in a conversation', () => {
  it('is the last thing said, sent or reported, and not a step or the end of a turn', () => {
    expect([newestIn([]), newestSaid([])]).toEqual([0, 0]);
    add('input:sent', { text: 'Draw the map' });
    const said = say('m1', 'It is drawn.');
    add('content', { messageId: 'm2', blocks: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls' } }] });
    add('result', { blocks: [{ type: 'tool_result', tool_use_id: 't1', content: 'map.svg' }] });
    add('turn:end', {});
    add('run:end', { reason: 'idle' });
    expect([newestIn(items()), newestSaid(items())]).toEqual([said, said]);

    const reported = add('worker:reported', { worker: 'conv-2', text: 'The ferries are in.' });
    expect([newestIn(items()), newestSaid(items())]).toEqual([reported, said]);
    // A repeated wait isn't shown.
    add('worker:reported', { worker: 'conv-2', text: 'Waiting on: the tide', quietRepeat: true });
    expect(newestIn(items())).toBe(reported);
    const sent = add('input:sent', { text: 'Thanks' });
    expect(newestIn(items())).toBe(sent);
  });

  it('moves on with each piece of a reply, and is the same when only the end of the reply is loaded', () => {
    say('m1', 'It is');
    const before = newestSaid(items());
    const end = say('m1', ' drawn.');
    expect(end).toBeGreaterThan(before);
    expect(newestSaid(items())).toBe(end);
    expect(newestSaid(items(log.slice(1)))).toBe(end);
  });
});
