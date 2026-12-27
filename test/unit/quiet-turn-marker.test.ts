/**
 * A coordinator ends a quiet turn with NO_REPLY, which must not reach the user.
 * Claude also wrote it after a real reply, and the scenes, which read the
 * messages before the thread's own filter, showed it even on its own.
 */
import { describe, expect, it } from 'vitest';
import type { SessionEvent } from '@liggi/agent-ui-harness/protocol';
import { withoutQuietTurnMarker } from '../../src/constants/quiet-turn.js';
import { linesOf, textOf } from '../../src/web/chat/project/said.js';
import { keptQuiet } from '../../src/web/chat/components/Visualiser/Talk/exchange.js';
import { eventsToMessages, eventsToRenderItems } from '../../src/web/chat/hooks/useHarnessSession.js';
import { foldCoordinatorMachinery } from '../../src/web/chat/utils/coordinator-thread.js';

describe('withoutQuietTurnMarker', () => {
  it.each([
    ['The test is carrying on.\n\nNO_REPLY', 'The test is carrying on.'],
    ['The test is carrying on.\nNO_REPLY\n\nNO_REPLYCP\n', 'The test is carrying on.'],
    ['\n`NO_REPLY`\n', ''],
    ['NO_REPLY\n\nNO_REPLY', ''],
  ])('takes it out of %j', (text, shown) => {
    expect(withoutQuietTurnMarker(text)).toBe(shown);
  });

  it.each([
    'The worker wrote NO_REPLY by mistake; here is what it found.',
    'It ends a quiet turn with NO_REPLY',
    'A quiet turn ends with:\n\nNO_REPLY',
    'A quiet turn ends like this.\n\n```\nNO_REPLY\n```',
    'NO_REPLY\n\nis what it writes.',
    'Nothing to add.\n',
  ])('leaves %j alone', (text) => {
    expect(withoutQuietTurnMarker(text)).toBe(text);
  });
});

describe('a conversation with quiet turns', () => {
  const content = (messageId: string, ...blocks: object[]) => ['content', { messageId, blocks }] as const;
  const text = (words: string) => ({ type: 'text', text: words });
  const bash = (id: string) => ({ type: 'tool_use', id, name: 'Bash', input: { command: 'ls' } });
  const events = [
    ['input:sent', { text: 'Say this back.\n\nNO_REPLY' }] as const,
    content('a1', text('The test is carrying on.\n\nNO_REPLY')),
    content('a2', bash('t1')),
    // Codex writes it in two pieces.
    content('a3', text('NO')),
    content('a3', text('_REPLY')),
    content('a4', bash('t2'), text('NO_REPLY')),
    content('a5', text('\u200B')),
    content('a6', text('The worker wrote NO_REPLY by mistake.')),
  ].map(([type, data], i) => ({ sessionId: 'conv-test', runId: 'run-1', seq: i + 1, timestamp: i + 1, type, data }) as SessionEvent);
  const { renderItems } = eventsToRenderItems(events, false, new Map());

  it('has only the words in the thread, with one fold for the steps between', () => {
    expect(foldCoordinatorMachinery(renderItems, false).map((item) => (item.kind === 'message' ? textOf(item.message) : item.kind === 'folded' ? item.summary : item.kind)))
      .toEqual(['Say this back.\n\nNO_REPLY', 'The test is carrying on.', 'Ran 2 commands', 'The worker wrote NO_REPLY by mistake.']);
  });

  it('has only the words in a scene', () => {
    expect(linesOf(renderItems, []).map(({ message }) => textOf(message)))
      .toEqual(['Say this back.\n\nNO_REPLY', 'The test is carrying on.', 'The worker wrote NO_REPLY by mistake.']);
  });

  it('has the same words in the plain message list', () => {
    const ids = eventsToMessages(events, new Map()).map(({ messageId }) => messageId);
    expect(ids).toEqual(['h-1', 'h-a1', 'h-a2', 'h-a4', 'h-a5', 'h-a6']);
  });
});

describe('keptQuiet', () => {
  const say = (text: string, messageId = 'm1', more: object = {}) => ['content', { messageId, blocks: [{ type: 'text', text }], ...more }] as const;
  const end = (data: object = {}) => ['turn:end', data] as const;
  const kept = (...after: (readonly [string, object])[]) => {
    const events = ([['input:sent', { text: 'Carry on.' }], ...after] as const)
      .map(([type, data], i) => ({ sessionId: 'conv-test', runId: 'run-1', seq: i + 1, timestamp: i + 1, type, data }) as SessionEvent);
    return keptQuiet(events, linesOf(eventsToRenderItems(events, false, new Map()).renderItems, []));
  };
  const step = ['content', { messageId: 'm0', blocks: [{ type: 'tool_use', id: 't1', name: 'Bash', input: {} }] }] as const;

  it('is so when the turn ended on the marker, and stays so once the idle agent is put away', () => {
    expect(kept(say('NO_REPLY'), end())).toBe(true);
    expect(kept(step, say('NO'), say('_REPLY'), end(), ['stop:requested', { reason: 'idle_timeout' }], ['run:end', { reason: 'stopped' }])).toBe(true);
  });

  it.each([
    ['nothing was said', [step, end()]],
    ['the turn ended on an error', [say('NO_REPLY'), end({ error: { message: 'Usage limit' } })]],
    ['the agent stopped partway', [step, ['run:error', { message: 'It exited' }]]],
    ['the user stopped it', [step, ['stop:requested', {}], say('NO_REPLY'), end()]],
    ['the marker’s turn never ended', [say('NO_REPLY')]],
    ['a later turn failed', [say('NO_REPLY'), end(), step, end({ error: { message: 'Usage limit' } })]],
    ['only a subagent wrote it', [say('NO_REPLY', 'm1', { parentToolUseId: 't1' }), end()]],
    ['there was a real reply', [say('It is done.\n\nNO_REPLY'), end()]],
  ] as [string, (readonly [string, object])[]][])('is not when %s', (_, after) => {
    expect(kept(...after)).toBe(false);
  });
});
