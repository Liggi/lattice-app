/**
 * Answering a question in chat left the sidebar's Inbox count and the Inbox
 * list stale until the next 20s poll (12 Dec 2026: an item seemed to vanish
 * only later, after switching projects). Each change to what waits on the
 * user now pushes `inbox-changed`, and only those changes do.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { onInboxChanged } from '../../src/services/sessions/session-status-changes.js';

const log: Array<{ session: string; type: string; data: unknown; seq: number; timestamp: number }> = [];
const eventsOf = (session: string, opts: { types?: readonly string[]; fromSeq?: number } = {}) =>
  log.filter((event) => event.session === session
    && (!opts.types || opts.types.includes(event.type))
    && (opts.fromSeq === undefined || event.seq >= opts.fromSeq));

vi.mock('../../src/session-history/repository.js', async (original) => ({
  ...(await original<object>()),
  getEvents: (session: string, opts: { types?: string[]; fromSeq?: number } = {}) => eventsOf(session, opts),
}));
vi.mock('../../src/harness/setup.js', () => ({ getHarnessSessionManager: () => ({ getStatus: () => 'idle' }) }));
vi.mock('../../src/harness/harness-custom-events.js', () => ({
  appendCustomHarnessEvent: (_manager: unknown, session: string, type: string, data: unknown) => {
    log.push({ session, type, data, seq: log.length + 1, timestamp: Date.now() });
    return true;
  },
}));
vi.mock('../../src/services/sessions/fold-cache.js', () => ({
  cachedFold: (_name: string, session: string, types: readonly string[], fold: (events: unknown[]) => unknown) => fold(eventsOf(session, { types })),
}));
vi.mock('../../src/services/sessions/session-inbox.js', () => ({ enqueueInboxItem: () => 'inbox-1', withdrawInboxItem: () => false }));
vi.mock('../../src/services/sessions/immediate-delivery.js', () => ({ handOverNow: async () => {} }));
vi.mock('../../src/services/sessions/conversation-service.js', () => ({ ConversationService: { getInstance: () => ({ getConversation: () => null }) } }));
vi.mock('../../src/services/sessions/project-needs-you.js', () => ({ noteUserSent: () => {} }));

const { answerDecision, dismissDecision, noteUserMessage } = await import('../../src/services/sessions/decisions.js');

const SESSION = 'conv-photos';
const manager = {} as never;

function askAndShow(id = 'card'): void {
  log.push({ session: SESSION, type: 'decision:asked', seq: log.length + 1, timestamp: Date.now(), data: { id, question: 'Remove the old exports?', options: [{ label: 'Remove them', consequence: 'Frees 38 GB' }, { label: 'Keep them', consequence: 'Nothing is deleted' }] } });
  log.push({ session: SESSION, type: 'turn:end', seq: log.length + 1, timestamp: Date.now(), data: {} });
}

describe('inbox-changed pushes from a question in chat', () => {
  let pushes: string[];
  beforeEach(() => {
    log.length = 0;
    pushes = [];
    onInboxChanged((session) => pushes.push(session));
  });

  it('pushes when a typed reply settles the open card', () => {
    askAndShow();
    noteUserMessage(manager, SESSION);
    expect(log.at(-1)?.type).toBe('decision:settled');
    expect(pushes).toEqual([SESSION]);
  });

  it('pushes nothing for a typed message when no card is open', () => {
    noteUserMessage(manager, SESSION);
    expect(pushes).toEqual([]);
  });

  it('pushes when a card is answered with a tap', async () => {
    askAndShow();
    await answerDecision(SESSION, 'card', 'Remove them');
    expect(pushes).toContain(SESSION);
  });

  it('pushes when a card is dismissed', async () => {
    askAndShow();
    await dismissDecision(SESSION, 'card');
    expect(pushes).toContain(SESSION);
  });
});
