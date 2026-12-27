/**
 * A coordinator's hint (`lattice session hint`) goes on the reply its turn ends
 * on, and what it says stays out of the steps the log keeps.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionEvent } from '@liggi/agent-ui-harness/protocol';
import { foldHints, HINT_NOTE_MAX, readHint, withoutHintWords, type StudyHint } from '../../src/types/study-hint.js';

let log: { seq: number; type: string; data: unknown }[] = [];
let status = 'streaming', coordinator = true;
const add = (type: string, data: unknown = {}): { seq: number; type: string; data: unknown } => {
  const event = { seq: log.length + 1, type, data };
  log.push(event);
  return event;
};

vi.mock('../../src/harness/setup.js', () => ({ getHarnessSessionManager: () => ({ inspect: () => ({ status }) }) }));
vi.mock('../../src/harness/harness-custom-events.js', () => ({ appendCustomHarnessEvent: (_manager: unknown, _id: string, type: string, data: unknown) => add(type, data) }));
vi.mock('../../src/services/sessions/conversation-service.js', () => ({ ConversationService: { getInstance: () => ({ getConversation: () => ({ coordinator }) }) } }));
vi.mock('../../src/session-history/repository.js', () => ({
  getEvents: (_id: string, { fromSeq, toSeq, types }: { fromSeq: number; toSeq: number; types: string[] }) => log.filter(({ seq, type }) => seq >= fromSeq && seq <= toSeq && types.includes(type)),
  iterateEventsNewestFirst: (_id: string, types: string[]) => log.filter(({ type }) => types.includes(type)).reverse(),
}));
const { offerHint, placeHint } = await import('../../src/services/sessions/study-hints.js');

const tides: StudyHint = { title: 'Remember the tide tables?', note: 'They were an hour out. **Which clock is this one on?**', picture: 'clock' };
const frost: StudyHint = { title: 'Like the first frost', note: 'It came early in the valley.', picture: 'seedling' };
const say = (text: string, messageId?: string, more = {}): unknown => add('content', { messageId, blocks: [{ type: 'text', text }], ...more });
const end = (data: unknown = {}): Map<string, StudyHint> => {
  placeHint({ sessionId: 'conv-map', ...add('turn:end', data) } as SessionEvent);
  return foldHints(log);
};

beforeEach(() => { log = []; status = 'streaming'; coordinator = true; });

describe('the reply a hint goes on', () => {
  it('is the last thing said in the turn, whether the hint came before or after it', () => {
    say('I’ll look.', 'a');
    expect(offerHint('conv-map', tides)).toBeNull();
    say('The ferry leaves at four.', 'b');
    expect([...end()]).toEqual([['h-b', tides]]);
    say('The café opens at nine.', 'c');
    offerHint('conv-map', frost);
    expect([...end()]).toEqual([['h-b', tides], ['h-c', frost]]);
    say('Nothing else.', 'd');
    expect(end().size).toBe(2);
  });

  it('has only the last hint of a turn', () => {
    offerHint('conv-map', tides);
    offerHint('conv-map', frost);
    say('The ferry leaves at four.');
    expect([...end()]).toEqual([['h-3', frost]]);
  });

  it('is never a quiet marker, however it is split up, or what a subagent said', () => {
    say('The ferry leaves at four.', 'a');
    offerHint('conv-map', tides);
    say('NO_', 'b');
    say('REPLY', 'b');
    say('Found it.', 'c', { parentToolUseId: 'toolu_1' });
    expect([...end().keys()]).toEqual(['h-a']);
  });

  it.each([['failed', { error: 'overloaded' }, false], ['was stopped', {}, true]])('is none when the turn %s, nor the next turn’s', (_how, data, stopped) => {
    offerHint('conv-map', tides);
    say('The ferry', 'a');
    if (stopped) add('stop:requested');
    expect(end(data).size).toBe(0);
    say('The café opens at nine.', 'b');
    expect(end().size).toBe(0);
  });

  it('is there on the first turn after the idle process was stopped, and after a server restart in the middle of that turn', () => {
    say('I’ll look.', 'a');
    end();
    add('stop:requested', { reason: 'idle_timeout' });
    add('run:end', { reason: 'idle_timeout' });
    add('run:start');
    add('run:end', { reason: 'server_restart' });
    add('run:start');
    offerHint('conv-map', tides);
    say('The ferry leaves at four.', 'b');
    expect([...end()]).toEqual([['h-b', tides]]);
  });

  it('is there on the turn after one that was stopped and never ended, and never on what the stopped one said', () => {
    offerHint('conv-map', tides);
    say('The ferry', 'a');
    add('stop:requested');
    add('run:end', { reason: 'interrupted' });
    offerHint('conv-map', frost);
    say('NO_REPLY', 'b');
    expect(end().size).toBe(0);
    offerHint('conv-map', frost);
    say('The café opens at nine.', 'c');
    expect([...end()]).toEqual([['h-c', frost]]);
  });

  it('is none when nothing was said', () => {
    offerHint('conv-map', tides);
    expect(end().size).toBe(0);
  });

  it('is found past a compaction in the middle of the turn', () => {
    offerHint('conv-map', tides);
    expect(end({ compact: true }).size).toBe(0);
    say('The ferry leaves at four.', 'a');
    expect([...end().keys()]).toEqual(['h-a']);
  });
});

describe('leaving a hint', () => {
  it('is for a coordinator, while its turn runs', () => {
    status = 'idle';
    expect(offerHint('conv-map', tides)).toMatch(/no turn is running/);
    status = 'streaming';
    coordinator = false;
    expect(offerHint('conv-map', tides)).toMatch(/only a coordinator/);
    expect(log).toEqual([]);
  });

  it('says what is wrong with one without repeating it', () => {
    expect(readHint({ ...tides, title: ` ${tides.title} ` })).toEqual({ hint: tides });
    for (const wrong of [{ title: 'x'.repeat(33) }, { title: '' }, { note: 'secret '.repeat(HINT_NOTE_MAX) }, { picture: 'toString' }, { picture: undefined }]) {
      const read = readHint({ ...tides, ...wrong });
      expect(read).toHaveProperty('error');
      expect(JSON.stringify(read)).not.toMatch(/secret|tide/);
    }
  });
});

describe('what the log keeps of the step that writes one', () => {
  const step = (input: object): unknown => ({ blocks: [{ type: 'tool_use', id: 't', name: 'Bash', input }] });
  const words = '--title "Remember the tide tables?" --picture clock "They were an hour out."';

  it.each([
    [`/opt/lattice/bin/lattice session hint conv-map ${words}`, '/opt/lattice/bin/lattice session hint conv-map'],
    [`"/opt/lattice/bin/lattice" session hint conv-map \\\n  ${words}`, '"/opt/lattice/bin/lattice" session hint conv-map'],
    [`/bin/zsh -lc "/opt/lattice/bin/lattice session hint conv-map ${words.replaceAll('"', '\\"')}"`, '/bin/zsh -lc "/opt/lattice/bin/lattice session hint conv-map"'],
  ])('is that it wrote one', (command, kept) => {
    expect(withoutHintWords('content', step({ command, description: 'Hint at the tide tables' }))).toEqual(step({ command: kept, description: 'Leave a study hint' }));
  });

  it('is everything, for any other step', () => {
    for (const command of ['lattice session hint --help', 'lattice session learn conv-map finding "a session hint is quiet"', 'ls']) {
      const data = step({ command });
      expect(withoutHintWords('content', data)).toBe(data);
    }
    const reply = { blocks: [{ type: 'text', text: `lattice session hint conv-map ${words}` }] };
    expect(withoutHintWords('content', reply)).toBe(reply);
  });
});
