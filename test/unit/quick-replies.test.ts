/** What an agent is told a quick reply means, and which ones are turned away. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import type { SessionManager } from '@liggi/agent-ui-harness/server';
import { DatabaseProvider } from '../../src/services/infrastructure/database-provider.js';
import { ConversationService } from '../../src/services/sessions/conversation-service.js';
import { SessionInfoService } from '../../src/services/sessions/session-info-service.js';
import { createHarnessRoutes } from '../../src/harness/routes.js';
import { stripContextRestore } from '../../src/types/worker-events.js';
import { QUICK_REPLIES } from '../../src/types/quick-replies.js';

let ID = '';
let seq = 0;
const log = (type: string, data: unknown): void => {
  DatabaseProvider.getInstance().getDb().prepare('INSERT INTO harness_events (session_id, seq, run_id, timestamp, type, data) VALUES (?, ?, ?, ?, ?, ?)')
    .run(ID, ++seq, 'run-1', Date.now(), type, JSON.stringify(data));
};
const say = (messageId: string, text: string): void => { log('content', { messageId, parentToolUseId: null, blocks: [{ type: 'text', text }] }); };

function build() {
  const send = vi.fn(async (_id: string, text: string) => { log('input:sent', { text }); });
  const manager = { send, getLog: () => null, recoverFromStorage: () => null, countInStorage: () => 0, inspect: () => null, readFromStorage: () => [] } as unknown as SessionManager;
  const app = express();
  app.use(express.json());
  app.use('/api/harness', createHarnessRoutes(manager, { resolveResumeSessionId: (id) => id, resolveProvider: () => 'claude', resolveWorkingDirectory: () => '/tmp' }));
  const reply = (input: string, quickReplyTo: string) => request(app).post(`/api/harness/${ID}/send`).send({ input, quickReplyTo });
  return { send, reply };
}

beforeEach(async () => {
  seq = 0;
  ConversationService.resetInstance();
  DatabaseProvider.resetInstance();
  await new SessionInfoService(':memory:').initialize();
  ({ conversationId: ID } = ConversationService.getInstance().createConversation({ provider: 'claude', providerSessionId: 'session-1', workingDirectory: '/tmp', coordinator: true }));
  say('msg_1', 'The high tide cuts off the beach.\n\nI can move the walk to the morning.');
});
afterEach(() => { ConversationService.resetInstance(); DatabaseProvider.resetInstance(); });

describe('quick replies', () => {
  it('reach the agent with what they mean, which the thread does not show, and only Go ahead gives permission', async () => {
    for (const text of QUICK_REPLIES) {
      const { send, reply } = build();
      say(`msg_for_${seq}`, 'I can move the walk to the morning.');
      expect((await reply(text, `h-msg_for_${seq - 1}`)).status).toBe(200);
      const sent = send.mock.calls[0][1];
      expect(sent).toContain('under your message that ends:\nI can move the walk to the morning.');
      expect(sent.includes('confirmed it as permission')).toBe(text === 'Go ahead');
      expect(/gives no permission/.test(sent)).toBe(text !== 'Go ahead');
      expect(stripContextRestore(sent)).toBe(text);
    }
  });

  it('answer a message written in pieces, past a turn that ended quietly', async () => {
    const { send, reply } = build();
    say('codex-2', 'I can book ');
    say('codex-2', 'the café.');
    log('input:queued', { id: 'in-1', source: 'worker-report', text: 'The café opens at nine.' });
    log('input:sent', { text: 'The café opens at nine.' });
    log('input:read', { ids: ['in-1'] });
    say('codex-3', 'NO');
    say('codex-3', '_REPLY');
    expect((await reply('Go ahead', 'h-codex-2#2')).status).toBe(200);
    expect(send.mock.calls[0][1]).toContain('ends:\nI can book the café.\n');
  });

  it('are not sent to an older message, or twice', async () => {
    const { send, reply } = build();
    say('msg_2', 'The café will close early, so I would cancel it.');
    const late = await reply('Go ahead', 'h-msg_1');
    expect(late.status).toBe(409);
    expect(late.body.error).toBe('“Go ahead” wasn’t sent, because there is a newer message than the one it answers.');
    const both = await Promise.all([reply('Go ahead', 'h-msg_2'), reply('Go ahead', 'h-msg_2')]);
    expect(both.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('work in a session that is no project’s coordinator', async () => {
    ({ conversationId: ID } = ConversationService.getInstance().createConversation({ provider: 'claude', providerSessionId: 'session-2', workingDirectory: '/tmp' }));
    say('msg_1', 'I can take the later ferry.');
    const { send, reply } = build();
    expect((await reply('Go ahead', 'h-msg_1')).status).toBe(200);
    expect(send.mock.calls[0][1]).toContain('ends:\nI can take the later ferry.\n');
  });

  it('are only ever the five', async () => {
    const { send, reply } = build();
    expect((await reply('Ship everything', 'h-msg_1')).status).toBe(400);
    expect(send).not.toHaveBeenCalled();
  });
});
