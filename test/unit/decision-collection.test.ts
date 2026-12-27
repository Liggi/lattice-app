/**
 * The Decisions list: separate choices stand side by side, a
 * new version takes the place of the one it revises and keeps where the user
 * put it, and a choice whose grounds have changed is no longer asked. Until
 * 25 Dec 2026 an ask replaced whatever else its session had open, so logs from
 * before then still have to read that way.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionEvent } from '@liggi/agent-ui-harness/protocol';
import type { DecisionAskMeta, DecisionPlacement } from '../../src/types/decisions.js';

let log: SessionEvent[] = [];
let id: string;
const add = (type: string, data: unknown): number => {
  const event = { sessionId: id, runId: 'run-1', seq: log.length + 1, timestamp: 1000 * (log.length + 1), type, data } as SessionEvent;
  log.push(event);
  storage.write(event);
  return event.seq;
};
vi.mock('../../src/harness/harness-custom-events.js', () => ({ appendCustomHarnessEvent: (_manager: unknown, _session: string, type: string, data: unknown) => ({ seq: add(type, data) }) }));
vi.mock('../../src/harness/setup.js', () => ({ getHarnessSessionManager: () => ({ getStatus: () => 'idle', inspect: () => null }) }));
const told: string[] = [];
vi.mock('../../src/services/sessions/session-inbox.js', () => ({ enqueueInboxItem: ({ text }: { text: string }) => { told.push(text); return `in-${told.length}`; }, withdrawInboxItem: () => false }));
vi.mock('../../src/services/sessions/immediate-delivery.js', () => ({ handOverNow: async () => {} }));
vi.mock('../../src/services/sessions/project-needs-you.js', () => ({ noteUserSent: () => {} }));

const { SqliteEventStorageAdapter } = await import('../../src/harness/sqlite-event-storage.js');
const { DatabaseProvider } = await import('../../src/services/infrastructure/database-provider.js');
const { ConversationService } = await import('../../src/services/sessions/conversation-service.js');
const { SessionInfoService } = await import('../../src/services/sessions/session-info-service.js');
const { answerDecision, askAgentDecision, deferDecision, dismissDecision, followProjectNote, requestDecisionChanges, restoreDecision, withdrawDecision } = await import('../../src/services/sessions/decisions.js');
const { currentDecisions, pastDecisions } = await import('../../src/services/sessions/decision-collection.js');
const { dismissThread, parkThread } = await import('../../src/services/sessions/thread-dismissal.js');
const { holdReply, repliesOf, undoReply } = await import('../../src/services/sessions/held-replies.js');
const { deriveCalls } = await import('../../src/types/your-calls.js');
const { decisionsIn } = await import('../../src/services/sessions/open-decision.js');
const { readProjectState } = await import('../../src/services/sessions/project-state.js');
let storage: InstanceType<typeof SqliteEventStorageAdapter>;

const OPTIONS = [{ label: 'Show it', consequence: 'Adds the summer line' }, { label: 'Leave it off', consequence: 'Keeps the path alone' }];
const judge = { record: () => {}, judge: async () => ({ pass: true, items: {}, evidence: {}, knowledgeNeeded: { what: '', level: 'low' } }) as never };
async function ask(question: string, { thread, meta, ...placement }: DecisionPlacement & { thread?: number; meta?: DecisionAskMeta } = {}): Promise<string> {
  const asked = await askAgentDecision(id, question, OPTIONS, thread, { requestKind: 'decision', context: ['The map is for walkers, and the ferry only runs in summer.'], ...meta }, judge, placement);
  add('turn:end', {});
  return asked.id;
}
/** A thread handed to the user, as a coordinator does once its card is up. */
const handOver = (seq: number) => add('project:noted', { kind: 'update', text: '', ref: seq, owner: { kind: 'user' }, waitingOn: { kind: 'decision', text: 'the ferry' } });
const openThread = (text: string) => add('project:noted', { kind: 'open', text, by: 'coordinator' });
const threadAt = (seq: number) => readProjectState(id).open.find((thread) => thread.seq === seq)!;
const list = () => currentDecisions(id).map(({ asked, group }) => `${group}: ${asked.question}`);
const past = () => pastDecisions(id).map(({ asked, note }) => `${asked.question} ${note}`);

beforeEach(async () => {
  ConversationService.resetInstance();
  DatabaseProvider.resetInstance();
  await new SessionInfoService(':memory:').initialize();
  storage = new SqliteEventStorageAdapter(DatabaseProvider.getInstance().getDb());
  log = [];
  told.length = 0;
  id = ConversationService.getInstance().createConversation({ workingDirectory: '/tmp', provider: 'claude', providerSessionId: 'claude-1', coordinator: true }).conversationId;
});

describe('several questions in one session', () => {
  it('reads a log from before topics as it did: each ask replaced the last unanswered one', () => {
    for (const card of ['one', 'two', 'three']) {
      add('decision:asked', { id: card, question: `${card}?`, options: OPTIONS });
      if (card === 'one') add('decision:dismissed', { id: card });
    }
    add('turn:end', {});
    expect(list()).toEqual(['waiting: three?']);
    expect(past()).toEqual(['two? Replaced by a later question', 'one? Dismissed without choosing']);
    expect(pastDecisions(id).some(({ restorable }) => restorable)).toBe(false);
  });

  it('keeps separate choices open side by side, and answering one leaves the other', async () => {
    const ferry = await ask('Show the ferry?', { thread: openThread('the ferry') });
    await ask('Print it on card?', { thread: openThread('the paper') });
    await ask('Add bird names?', { separate: true, meta: { optional: true } });
    expect(list()).toEqual(['waiting: Show the ferry?', 'waiting: Print it on card?', 'ideas: Add bird names?']);
    await answerDecision(id, ferry, 'Show it');
    expect(list()).toEqual(['waiting: Print it on card?', 'ideas: Add bird names?']);
    expect(past()).toEqual(['Show the ferry? You chose Show it']);
  });

  it('refuses an ask that looks like another version of one still open, until it says which it is', async () => {
    const thread = openThread('the ferry');
    const first = await ask('Show the ferry?', { thread });
    await expect(ask('Where does the ferry go?', { thread })).rejects.toThrow(`--revises ${first}`);
    await expect(ask('Show the  ferry?', { separate: true })).rejects.toThrow('You already ask that');
    await ask('Where does the ferry go?', { thread, separate: true });
    expect(list()).toHaveLength(2);
  });
});

describe('a new version of a question', () => {
  it('takes the old one’s place, says what changed, and refuses what the user still had for the old one', async () => {
    const first = await ask('Show the ferry?');
    const second = await ask('Show the ferry in summer?', { revises: first, change: 'The winter ferry has stopped' });
    expect(currentDecisions(id)).toMatchObject([{ topic: first, group: 'waiting', asked: { id: second, revision: 2, change: 'The winter ferry has stopped' } }]);
    for (const stale of [answerDecision(id, first, 'Show it'), dismissDecision(id, first), requestDecisionChanges(id, first, 'Bigger'), ask('Again?', { revises: first, change: 'Again' })]) {
      await expect(stale).rejects.toMatchObject({ status: 409 });
    }
    expect(() => deferDecision(id, first)).toThrow('This question changed. Review the latest version.');
    expect(list()).toEqual(['waiting: Show the ferry in summer?']);
  });

  it('stays dismissed through new versions until the user restores it, choosing nothing and leaving no thread waiting', async () => {
    const thread = openThread('the ferry');
    const first = await ask('Show the ferry?', { thread });
    handOver(thread);
    await dismissDecision(id, first);
    expect(threadAt(thread)).toMatchObject({ parked: { by: 'user' } });
    expect(told.at(-1)).toContain('That is not a choice between its options');

    const second = await ask('Show the ferry in summer?', { revises: first, change: 'The winter ferry has stopped' });
    expect(list()).toEqual([]);
    expect(pastDecisions(id)).toMatchObject([{ asked: { id: second }, answer: null, note: 'Dismissed without choosing', restorable: true }]);

    await restoreDecision(id, second);
    expect(list()).toEqual(['waiting: Show the ferry in summer?']);
    expect(threadAt(thread).parked).toBeUndefined();
  });

  it('stays closed once answered or taken down', async () => {
    const answered = await ask('Show the ferry?');
    await answerDecision(id, answered, 'Show it');
    await expect(ask('Show it in winter?', { revises: answered, change: 'New times' })).rejects.toThrow('is closed: the answer was "Show it"');
    const moot = await ask('Print it on card?');
    withdrawDecision(id, { id: moot, reason: 'The printer only has paper' });
    await expect(restoreDecision(id, moot)).rejects.toThrow('taken down: The printer only has paper');
    expect(list()).toEqual([]);
  });
});

describe('putting a question off or back', () => {
  it('sets one aside with its thread without telling the agent, and it can still be answered', async () => {
    const thread = openThread('the ferry');
    const card = await ask('Show the ferry?', { thread });
    handOver(thread);
    deferDecision(id, card);
    expect(currentDecisions(id)).toMatchObject([{ group: 'later', restorable: true }]);
    expect(threadAt(thread).parked).toBeTruthy();
    expect(told).toEqual([]);
    await answerDecision(id, card, 'Show it');
    expect(threadAt(thread).parked).toBeUndefined();
    expect(past()).toEqual(['Show the ferry? You chose Show it']);
  });

  it('hands changes to the agent with the thread, and asks again once there is a new version', async () => {
    const thread = openThread('the ferry');
    const card = await ask('Show the ferry?', { thread });
    handOver(thread);
    await requestDecisionChanges(id, card, 'Show both on the map');
    expect(currentDecisions(id)).toMatchObject([{ group: 'review', note: 'You asked for changes: Show both on the map' }]);
    expect(threadAt(thread).owner).toMatchObject({ kind: 'coordinator' });
    expect(told.at(-1)).toContain('Show both on the map');
    await expect(answerDecision(id, card, 'Show it')).rejects.toMatchObject({ status: 409 });
    await ask('Which of these?', { revises: card, change: 'Both are drawn on the map now' });
    expect(list()).toEqual(['waiting: Which of these?']);
  });
});

describe('a question whose grounds have changed', () => {
  it('is held back when a decision it relies on is replaced, until it is revised', async () => {
    const rule = add('project:noted', { kind: 'decision', text: 'Walkers only', by: 'user' });
    const card = await ask('Show the ferry?', { meta: { reliesOn: [rule] } });
    await ask('Print it on card?', { separate: true });
    const next = { kind: 'decision' as const, text: 'Cyclists too', supersedes: [rule] };
    add('project:noted', { ...next, by: 'user' });
    expect(followProjectNote(id, next)).toEqual([expect.stringContaining(`--revises ${card}`)]);
    expect(currentDecisions(id)).toMatchObject([{ group: 'review', note: 'A decision it relied on is now: Cyclists too' }, { group: 'waiting' }]);
    await expect(answerDecision(id, card, 'Show it')).rejects.toMatchObject({ status: 409 });
    await expect(ask('Show the ferry for cyclists?', { revises: card, change: 'Covers cyclists', meta: { reliesOn: [rule] } })).rejects.toThrow('decisions in force');
    await ask('Show the ferry for cyclists?', { revises: card, change: 'Covers cyclists' });
    expect(list()).toEqual(['waiting: Print it on card?', 'waiting: Show the ferry for cyclists?']);
  });

  it('goes down with its thread', async () => {
    const thread = openThread('the ferry');
    await ask('Show the ferry?', { thread });
    followProjectNote(id, { kind: 'close', text: 'The ferry has closed for good', ref: thread });
    expect(list()).toEqual([]);
    expect(past()).toEqual(['Show the ferry? The ferry has closed for good']);
  });
});

describe('when two things happen close together', () => {
  it('keeps the other question on a thread in the panel, and does not park the thread, once one is answered', async () => {
    const thread = openThread('the ferry');
    const first = await ask('Show the ferry?', { thread });
    const second = await ask('Show its times?', { thread, separate: true });
    handOver(thread);
    await answerDecision(id, first, 'Show it');
    const needsYou = [{ key: '1', thread: threadAt(thread), label: '', workers: [], heldOn: null }];
    const decisions = [...decisionsIn(id).values()].map((state) => ({ state, messageId: '', askedAt: 1 }));
    const calls = deriveCalls({ needsYou, decisions, heldReplies: new Map(), repliedAt: repliesOf(id), now: 100_000 } as never);
    expect(calls.map(({ ask: asked, sent }) => [asked, sent])).toContainEqual(['Show its times?', null]);
    await dismissDecision(id, second);
    expect(threadAt(thread).parked).toBeUndefined();
  });

  it('leaves a thread alone when an optional question on it is put off', async () => {
    const thread = openThread('the ferry');
    await ask('Show the ferry?', { thread });
    handOver(thread);
    const extra = await ask('Add bird names?', { thread, separate: true, meta: { optional: true } });
    withdrawDecision(id, { id: decisionsIn(id).keys().next().value });
    handOver(thread);
    deferDecision(id, extra);
    expect(threadAt(thread).parked).toBeUndefined();
  });

  it('dismisses a question the user wanted changed along with its thread, and lets one parked be asked again', async () => {
    const thread = openThread('the ferry');
    const card = await ask('Show the ferry?', { thread });
    await requestDecisionChanges(id, card, 'Bigger');
    await dismissThread(id, thread);
    await ask('Show a bigger ferry?', { revises: card, change: 'Bigger' });
    expect(list()).toEqual([]);

    const paper = openThread('the paper');
    const other = await ask('Print it on card?', { thread: paper });
    await parkThread(id, paper);
    expect(list()).toEqual(['later: Print it on card?']);
    await ask('Print it on thick card?', { revises: other, change: 'Thicker' });
    expect(list()).toEqual(['waiting: Print it on thick card?']);
    expect(threadAt(paper).parked).toBeUndefined();
  });

  it('catches up on a decision replaced while a reply was held and then undone', async () => {
    const rule = add('project:noted', { kind: 'decision', text: 'Walkers only', by: 'user' });
    const card = await ask('Show the ferry?', { meta: { reliesOn: [rule] } });
    const { id: reply } = holdReply(id, { kind: 'answer', decision: card }, 'Show it');
    const next = { kind: 'decision' as const, text: 'Cyclists too', supersedes: [rule] };
    add('project:noted', { ...next, by: 'user' });
    followProjectNote(id, next);
    await undoReply(id, reply);
    expect(currentDecisions(id)).toMatchObject([{ group: 'review', note: 'A decision it relied on is now: Cyclists too' }]);
    expect(told.at(-1)).toContain(`--revises ${card}`);
  });

  it('refuses a version checked while the user was asking for changes', async () => {
    const card = await ask('Show the ferry?');
    const slow = { ...judge, judge: async () => { await requestDecisionChanges(id, card, 'Bigger'); return judge.judge(); } };
    await expect(askAgentDecision(id, 'Show the summer ferry?', OPTIONS, undefined, { requestKind: 'decision', context: ['The map is for walkers.'] }, slow, { revises: card, change: 'Summer only' })).rejects.toThrow('Bigger');
    expect(list()).toEqual(['review: Show the ferry?']);
  });

  it('takes down the one open question when no id is given, never one the user put away', async () => {
    const away = await ask('Show the ferry?');
    await dismissDecision(id, away);
    expect(() => withdrawDecision(id)).toThrow('no open question');
    await ask('Print it on card?', { separate: true });
    withdrawDecision(id);
    await restoreDecision(id, away);
    expect(list()).toEqual(['waiting: Show the ferry?']);
  });
});
