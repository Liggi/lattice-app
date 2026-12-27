/**
 * What a project's scene says has happened since the user last wrote, and
 * talking about an open question there without answering it. The page has only
 * the newest hundred events, so the history comes from the log; a message that
 * is not the answer must not close the card, or reach the agent as a "yes".
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import type { SessionManager } from '@liggi/agent-ui-harness/server';
import type { SessionEvent } from '@liggi/agent-ui-harness/protocol';

let log: SessionEvent[] = [];
let storage: InstanceType<typeof SqliteEventStorageAdapter>;
let id: string;
const add = (type: string, data: unknown): number => {
  const event = { sessionId: id, runId: 'run-1', seq: log.length + 1, timestamp: 1000 * (log.length + 1), type, data } as SessionEvent;
  log.push(event);
  storage.write(event);
  return event.seq;
};
vi.mock('../../src/harness/harness-custom-events.js', () => ({ appendCustomHarnessEvent: (_manager: unknown, _session: string, type: string, data: unknown) => ({ seq: add(type, data) }) }));

vi.mock('../../src/harness/setup.js', () => ({ getHarnessSessionManager: () => ({ getStatus: () => 'idle' }) }));

const { createHarnessRoutes } = await import('../../src/harness/routes.js');
const { SqliteEventStorageAdapter } = await import('../../src/harness/sqlite-event-storage.js');
const { DatabaseProvider } = await import('../../src/services/infrastructure/database-provider.js');
const { ConversationService } = await import('../../src/services/sessions/conversation-service.js');
const { askAgentDecision, withdrawDecision } = await import('../../src/services/sessions/decisions.js');
const { openDecisionEvents } = await import('../../src/services/sessions/open-decision.js');
const { readMessageStretch } = await import('../../src/services/sessions/message-stretches.js');
const { SessionInfoService } = await import('../../src/services/sessions/session-info-service.js');
const { stripContextRestore } = await import('../../src/types/worker-events.js');
const { formatSavedImageNote } = await import('../../src/constants/saved-image-note.js');
const { typedText } = await import('../../src/web/chat/utils/typed-text.js');
const { historyOf, isNews, lineKey } = await import('../../src/web/chat/project/history.js');
const { replyKey } = await import('../../src/web/chat/project/seen.js');

const OPTIONS = [{ label: 'Show it', consequence: 'Adds the summer line' }, { label: 'Leave it off', consequence: 'Keeps the path alone' }];
const say = (messageId: string, text: string) => add('content', { messageId, blocks: [{ type: 'text', text }] });
const typed = (text: string) => { const sent = add('user:sent', {}); add('input:sent', { text }); return sent; };
const linesOf = () => historyOf(log).lines.map(({ kind, text }) => `${kind}: ${text}`);

beforeEach(async () => {
  ConversationService.resetInstance();
  DatabaseProvider.resetInstance();
  await new SessionInfoService(':memory:').initialize();
  storage = new SqliteEventStorageAdapter(DatabaseProvider.getInstance().getDb());
  log = [];
  id = ConversationService.getInstance().createConversation({ workingDirectory: '/tmp', provider: 'claude', providerSessionId: 'claude-1', coordinator: true }).conversationId;
});

describe('a message about an open question', () => {
  const send = vi.fn(async (_id: string, _input: string) => {});
  const post = (body: object) => {
    const app = express();
    app.use(express.json());
    app.use('/api/harness', createHarnessRoutes({ send, getLog: () => null, inspect: () => null, countInStorage: () => 0, readFromStorage: () => [] } as unknown as SessionManager, {
      resolveResumeSessionId: (session) => session, resolveProvider: () => 'claude', resolveWorkingDirectory: () => '/tmp',
    }));
    return request(app).post(`/api/harness/${id}/send`).send(body).expect(200);
  };
  const settled = () => log.some(({ type }) => (type as string) === 'decision:settled');
  beforeEach(() => {
    send.mockClear();
    add('decision:asked', { id: 'ferry', question: 'Show the ferry?', options: OPTIONS });
    add('turn:end', {});
  });

  it('leaves the card open and tells the agent it is not the answer', async () => {
    await post({ input: 'yes, but does it run in October?', discusses: 'ferry' });
    expect(settled()).toBe(false);
    const [, input] = send.mock.calls[0];
    expect(input).toContain('"Show the ferry?", which is still open. This message is not the answer');
    expect(stripContextRestore(input)).toBe('yes, but does it run in October?');
  });

  it('leaves it to the agent whether the message makes the options out of date, and says what to do either way', async () => {
    await post({ input: 'show me some other styles first', discusses: 'ferry' });
    expect(log.map(({ type }) => type as string).filter((type) => type.startsWith('decision:'))).toEqual(['decision:asked']);
    const [, input] = send.mock.calls[0];
    expect(input).toContain('You judge whether it changes the options.');
    expect(input).toMatch(/out of date.*`lattice ask --recheck.*--revises/);
    expect(input).toMatch(/clarification or is about something else, leave the card up/);
  });

  it('can be read by a page whose newest events start after it, until it closes', async () => {
    for (let i = 0; i < 150; i++) say(`m${i}`, 'Working.');
    expect(openDecisionEvents(id).map(({ type, seq }) => [type, seq])).toEqual([['decision:asked', 1], ['turn:end', 2]]);
    withdrawDecision(id);
    expect(openDecisionEvents(id)).toEqual([]);
  });

  it('is an ordinary message, answering nothing, once that question has closed', async () => {
    await post({ input: 'does it run in October?', discusses: 'an-earlier-one' });
    expect(settled()).toBe(false);
    expect(send.mock.calls[0][1]).not.toContain('still open');
  });

  it('leaves a project’s choice open in Chat too, and has the agent read whether it is the answer', async () => {
    await post({ input: 'does it run in October?' });
    expect(settled()).toBe(false);
    const [, input] = send.mock.calls[0];
    expect(input).toMatch(/"Show the ferry\?" \(ferry\) is still open.*plainly answers one, act on it.*--withdraw.*out of date.*--recheck.*--revises.*clarification or is about something else, leave the card up/);
    expect(stripContextRestore(input)).toBe('does it run in October?');
    // What the agent does with one that is.
    withdrawDecision(id, { reason: 'Show it' });
    expect(openDecisionEvents(id)).toEqual([]);
  });

  it('leaves it open for a command, which is passed on as it is', async () => {
    await post({ input: '/compact' });
    expect(settled()).toBe(false);
    expect(send.mock.calls[0][1]).toBe('/compact');
  });

  it.each([
    ['has nothing to choose', { options: [] }],
    ['holds the turn', { options: OPTIONS, holdsTurn: true }],
  ])('answers a question that %s', async (_name, asked) => {
    add('decision:asked', { id: 'open', question: 'What should the ferry line say?', ...asked });
    add('turn:end', {});
    await post({ input: 'Summer only' });
    expect(settled()).toBe(true);
    expect(send.mock.calls[0][1]).toBe('Summer only');
  });

  it('answers the card in a session that is not a project', async () => {
    id = ConversationService.getInstance().createConversation({ workingDirectory: '/tmp', provider: 'claude', providerSessionId: 'claude-3' }).conversationId;
    add('decision:asked', { id: 'plain', question: 'Show the ferry?', options: OPTIONS });
    add('turn:end', {});
    await post({ input: 'show it' });
    expect(settled()).toBe(true);
    expect(send.mock.calls[0][1]).toBe('show it');
  });
});

describe('putting a card up', () => {
  const meta = { requestKind: 'decision' as const, context: ['The ferry only runs in summer, so the map may not need it.'] };
  const judge = (works = true) => ({ record: () => {}, judge: async () => { if (!works) throw new Error('No key'); return { pass: true, items: {}, evidence: {}, knowledgeNeeded: { what: '', level: 'low' } } as never; } });

  it('goes up, and tells a project, but not an ordinary session, how to list it as waiting on the user', async () => {
    const asked = await askAgentDecision(id, 'Show the ferry?', OPTIONS, undefined, meta, judge());
    expect(asked.notes).toEqual([expect.stringContaining('names no project thread')]);
    const thread = add('project:noted', { kind: 'open', text: 'the ferry' });
    expect((await askAgentDecision(id, 'Show the ferry in winter too?', OPTIONS, thread, meta, judge())).notes).toEqual([]);
    id = ConversationService.getInstance().createConversation({ workingDirectory: '/tmp', provider: 'claude', providerSessionId: 'claude-2' }).conversationId;
    expect((await askAgentDecision(id, 'Show the ferry?', OPTIONS, undefined, meta, judge())).notes).toEqual([]);
  });

  it('keeps every captioned image of a comparison, in order', async () => {
    const images = ['A', 'B', 'C'].flatMap((option) => ['desktop', 'phone'].map((size) => ({ src: `/api/images?path=/tmp/${option}-${size}.png`, caption: `${option}, ${size}` })));
    await askAgentDecision(id, 'Show the ferry?', OPTIONS, undefined, { ...meta, artifact: { kind: 'image', label: 'Screenshots', images } }, judge());
    expect(openDecisionEvents(id)[0].data).toMatchObject({ artifact: { images } });
  });

  it('says so when nothing could check the card', async () => {
    const thread = add('project:noted', { kind: 'open', text: 'the ferry' });
    expect((await askAgentDecision(id, 'Show the ferry?', OPTIONS, thread, meta, judge(false))).notes).toEqual([expect.stringContaining('could not run')]);
  });
});

describe('readMessageStretch', () => {
  it('goes back to the last message, then to the one before, with only what was said', () => {
    typed('draw the path');
    say('m1', 'Drawing it.');
    add('turn:end', {});
    const second = typed('and the ferry');
    say('m2', 'The ferry ');
    say('m2', 'is in.');
    add('content', { messageId: 'm2', blocks: [{ type: 'tool_use', id: 't', name: 'Read', input: {} }] });
    say('m2', 'And checked.');
    say('m3', 'Mine alone.');
    add('content', { messageId: 'm4', parentToolUseId: 't', blocks: [{ type: 'text', text: 'A subagent’s own words' }] });
    add('result', { blocks: [] });
    add('input:queued', { id: 'in-1', source: 'worker', text: '[Report from worker a] Done' });
    const batch = add('input:sent', { text: '[From the server: 1 unread]\n[End of server note]\n[Report from worker a] Done' });
    add('input:read', { ids: ['in-1'], sentSeq: batch });

    const last = readMessageStretch(id);
    expect(last).toMatchObject({ upTo: log.length, before: second });
    const words = last.events.filter(({ type }) => type === 'content').map(({ data }) => (data as { blocks: { text: string }[] }).blocks.map(({ text }) => text));
    expect(words).toEqual([['The ferry is in.', 'And checked.'], ['Mine alone.']]);
    expect((last.events.find(({ seq }) => seq === batch)?.data as { text: string }).text).toBe('');

    const first = readMessageStretch(id, second);
    expect(first.before).toBeNull();
    expect(historyOf([...first.events, ...last.events]).entries.filter((entry) => entry.typed)).toHaveLength(2);
  });
});

describe('historyOf', () => {
  it('has a line for each report, closing message and answer, and none for waits, repeats or progress', () => {
    typed('draw the path');
    say('m1', 'Looking at the sheet first.');
    say('m2', '## **The path** is drawn. It follows `sheet-2`.\n\nMore below.');
    add('decision:asked', { id: 'ferry', question: 'Show the ferry?', options: OPTIONS });
    add('turn:end', {});
    const report = add('worker:reported', { worker: 'conv-a', model: null, text: 'Finished the names.\n\nAll of them.' });
    add('worker:report-summary', { reportSeq: report, title: 'Cove names match the signs', text: '- one' });
    add('worker:reported', { worker: 'conv-a', model: null, text: 'Waiting on: the print shop' });
    add('worker:reported', { worker: 'conv-a', model: null, text: 'Finished the names.', quietRepeat: true });
    add('decision:answered', { id: 'ferry', answer: 'Show it', inboxId: 'in-1' });
    say('m3', 'NO_REPLY');
    add('turn:end', {});
    say('m5', 'The sheet is carrying on.\n\nNO_REPLY');
    add('turn:end', {});
    add('decision:answered', { id: 'ferry', answer: 'Leave it off', inboxId: 'in-2' });
    say('m4', 'Still being written');

    expect(linesOf()).toEqual([
      'you: You wrote “draw the path”',
      'coordinator: The path is drawn.',
      'worker: Cove names match the signs',
      'answer: You chose “Show it”',
      'coordinator: The sheet is carrying on.',
      'answer: You changed your answer to “Leave it off”',
    ]);
    expect(historyOf(log).entries.map(({ message }) => message.messageId)).toContain('h-m4');
    expect(JSON.stringify(historyOf(log).entries)).not.toContain('NO_REPLY');
  });

  it('puts a message where it was sent, though it was read later, and says when a question was taken back', () => {
    add('decision:asked', { id: 'ferry', question: 'Show the ferry?', options: OPTIONS });
    add('turn:end', {});
    add('input:queued', { id: 'in-1', source: 'user', text: 'what about winter?' });
    say('m1', 'Halfway.');
    const batch = add('input:sent', { text: 'what about winter?' });
    add('input:read', { ids: ['in-1'], sentSeq: batch });
    add('decision:withdrawn', { id: 'ferry' });

    const { entries } = historyOf(log);
    expect(entries.map(({ message: { type } }) => type)).toEqual(['system', 'user', 'assistant']);
    expect(linesOf()).toEqual(['you: You wrote “what about winter?”', 'closed: The question was taken back']);
  });

  it('leaves what the server tells an agent about a job to the agent, and keeps the message', () => {
    const failed = 'A job in Running failed: "Check the tide tables" ended: Exited with code 1. It was started by conv-a (Draw the path). Its worker is still running and has the exit code.';
    add('input:queued', { id: 'in-1', source: 'agent', sender: 'the server', text: failed });
    add('input:queued', { id: 'in-2', source: 'agent', sender: 'the server', text: '"Print the map", which you started in the background, ended: Exited with code 1.' });
    add('input:queued', { id: 'in-3', source: 'agent', sender: 'conv-b', text: failed });
    add('input:queued', { id: 'in-4', source: 'agent', sender: 'the server', text: 'The Lattice server restarted (up again at 11:25).' });

    const { lines, entries } = historyOf(log);
    expect(lines.map(({ sender, text }) => [sender, text])).toEqual([
      ['conv-b', 'A job in Running failed: "Check the tide tables" ended: Exited with code 1.'],
      ['the server', 'The Lattice server restarted (up again at 11:25).'],
    ]);
    expect(entries).toHaveLength(4);
    expect(entries[0].message.content).toBe(failed);
  });

  it('counts as new what others did, until that line has been seen or the reply read', () => {
    typed('draw the path');
    say('m1', 'The path is drawn.');
    add('decision:asked', { id: 'ferry', question: 'Show the ferry?', options: OPTIONS });
    add('turn:end', {});
    add('worker:reported', { worker: 'conv-a', model: null, text: 'Finished the names.' });
    add('decision:dismissed', { id: 'ferry' });
    add('decision:asked', { id: 'cove', question: 'Show the cove?', options: OPTIONS });
    add('turn:end', {});
    add('decision:withdrawn', { id: 'cove' });
    const { lines } = historyOf(log), [newest] = lines.slice(-1), reply = lines.find(({ kind }) => kind === 'coordinator')!;
    const after = (upTo: number, ...keys: string[]) => lines.filter((line) => isNews(line, { upTo, lines: Object.fromEntries(keys.map((key) => [key, 1])) })).map(({ text }) => text);

    expect(lines.map(({ text }) => text)).toContain('You dismissed the question');
    expect(after(0)).toEqual(['The path is drawn.', 'Finished the names.', 'The question was taken back']);
    // The newest is at the top of the list, so seeing it leaves the older ones new.
    expect(after(0, lineKey(newest))).toEqual(['The path is drawn.', 'Finished the names.']);
    expect(after(0, replyKey(reply.at))).toEqual(['Finished the names.', 'The question was taken back']);
    expect(after(newest.at)).toEqual([]);
  });

  it('has only the user’s own words of a message with images or files, and not the note saying where they were saved', () => {
    const image = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: '' } };
    const note = (...paths: string[]) => ({ type: 'text', text: formatSavedImageNote(paths) });
    const send = (text: string, ...blocks: object[]) => { add('user:sent', {}); add('input:sent', { text, blocks }); };
    const quoted = note('/tmp/quoted.png').text;
    send('is this the cove', image, note('/tmp/a.png'));
    send('compare these', image, image, note('/tmp/a.png', '/tmp/b.png'));
    send('', image, note('/tmp/a.png'));
    send('look in /tmp/a.png', image, note('/tmp/a.png'), { type: 'text', text: '[File: tides.txt]\nHigh at noon' });
    send(quoted, image, note('/tmp/a.png'));
    send(quoted, image, note('/tmp/a.png'), { type: 'text', text: '[File: tides.txt]\nHigh at noon' });
    send('both of these', image, note('/tmp/a.png'), image, note('/tmp/b.png'));
    typed(quoted);

    expect(linesOf()).toEqual([
      'you: You wrote “is this the cove”',
      'you: You wrote “compare these”',
      'you: You sent an attachment',
      'you: You wrote “look in /tmp/a.png”',
      `you: You wrote “${quoted}”`,
      `you: You wrote “${quoted}”`,
      'you: You wrote “both of these”',
      `you: You wrote “${quoted}”`,
    ]);
    expect(historyOf(log).entries.map(({ message }) => typedText(message.content))).toEqual(['is this the cove', 'compare these', '', 'look in /tmp/a.png', quoted, quoted, 'both of these', quoted]);
  });
});
