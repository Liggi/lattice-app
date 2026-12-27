import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionEvent } from '@liggi/agent-ui-harness/protocol';
import { initEventMessageReader } from '../../src/harness/event-message-reader.js';
import { SqliteEventStorageAdapter } from '../../src/harness/sqlite-event-storage.js';
import { DatabaseProvider } from '../../src/services/infrastructure/database-provider.js';
import { ConversationService } from '../../src/services/sessions/conversation-service.js';
import { SessionInfoService } from '../../src/services/sessions/session-info-service.js';
import { checkCoordinatorFollowThrough } from '../../src/services/sessions/coordinator-follow-through.js';
import { composeInboxInput, markInboxItemsRead, unreadInboxItems } from '../../src/services/sessions/session-inbox.js';

const jobs: { session: string; service?: boolean }[] = [];
vi.mock('../../src/services/sessions/job-watch.js', () => ({ jobWatch: () => ({ store: { running: () => jobs } }) }));
vi.mock('../../src/harness/setup.js', () => ({
  getHarnessSessionManager: () => ({
    inspect: (id: string) => ({ status: id === 'busy' ? 'streaming' : 'idle', processAlive: true }),
    getLog: () => ({ latest: () => null, append: vi.fn() }),
  }),
}));

let storage: SqliteEventStorageAdapter;
let sessionId: string;
let seq = 0;
function append(type: string, data: unknown = {}): SessionEvent {
  const event = { sessionId, seq: ++seq, runId: 'run', timestamp: Date.now(), type, data } as SessionEvent;
  storage.write(event);
  return event;
}
function record(next = 'Design the correction flow.') {
  append('project:noted', { kind: 'story', text: 'Now: A separate view is optional.\nNext: ' + next, by: 'coordinator' });
}
function finish(reply = 'NO_REPLY', data = {}) {
  append('content', { messageId: 'answer', blocks: [{ type: 'text', text: reply }] });
  const event = append('turn:end', data);
  checkCoordinatorFollowThrough(event);
  return event;
}
function start(text = 'ok sounds good') {
  append('user:sent');
  append('input:sent', { text });
}
beforeEach(async () => {
  jobs.length = 0;
  seq = 0;
  await new SessionInfoService(':memory:').initialize();
  storage = new SqliteEventStorageAdapter(DatabaseProvider.getInstance().getDb());
  initEventMessageReader(storage);
  sessionId = ConversationService.getInstance().createConversation({
    workingDirectory: '/tmp', provider: 'codex', providerSessionId: 'test', coordinator: true,
  }).conversationId;
});
afterEach(() => {
  ConversationService.resetInstance();
  DatabaseProvider.resetInstance();
});

describe('coordinator follow-through', () => {
  it('checks an unassigned next step once, even across duplicate callbacks and another quiet story', () => {
    start();
    append('content', { messageId: 'update', blocks: [{ type: 'text', text: 'I’ll keep the view optional.' }] });
    append('content', { blocks: [{ type: 'tool_use', id: 'note', name: 'Bash', input: {} }] });
    record();
    const end = finish();
    const rows = unreadInboxItems(sessionId);
    expect(rows).toHaveLength(1);
    expect(rows[0].source).toBe('coordination-check');
    const text = composeInboxInput(rows, 'lattice');
    expect(text).toContain('grants no permission');
    markInboxItemsRead([rows[0].id]);
    checkCoordinatorFollowThrough(end);
    append('input:sent', { text });
    record();
    finish();
    expect(unreadInboxItems(sessionId)).toEqual([]);
    start();
    record();
    finish();
    expect(unreadInboxItems(sessionId)).toHaveLength(1);
  });
  it('does not count a preview server as a worker that will report', () => {
    start();
    jobs.push({ session: sessionId, service: true });
    record();
    finish();
    expect(unreadInboxItems(sessionId)).toHaveLength(1);
  });
  it('does not interrupt a user working through options', () => {
    start('here is my first pick');
    append('project:noted', { kind: 'story', text: 'Now: You are reviewing the other options.\nNext: Gather the remaining choices.', by: 'coordinator' });
    finish();
    expect(unreadInboxItems(sessionId)).toEqual([]);
  });
  it.each(['pause here', 'hold off on changes', 'stop', 'let’s leave it there'])('respects "%s"', text => {
    start(text);
    record();
    finish();
    expect(unreadInboxItems(sessionId)).toEqual([]);
  });
  it.each(['None.', 'Waiting for review', 'Revisit only if requested', 'When the build finishes, test it'])('leaves "%s" alone', next => {
    start();
    record(next);
    finish();
    expect(unreadInboxItems(sessionId)).toEqual([]);
  });
  it.each(['reply', 'stop', 'error', 'compaction', 'worker', 'job', 'handoff', 'thread', 'card', 'preference', 'background'])('skips %s', kind => {
    if (kind === 'worker') append('worker:started', { worker: 'busy', task: 'test', provider: 'claude' });
    start();
    if (kind !== 'preference') record();
    if (kind === 'thread') append('project:noted', { kind: 'open', text: 'Check it', by: 'coordinator' });
    if (kind === 'handoff') append('worker:answered');
    if (kind === 'job') jobs.push({ session: sessionId });
    if (kind === 'stop') append('stop:requested');
    if (kind === 'card') append('decision:asked', { id: 'q' });
    if (kind === 'background') {
      append('task:started', { taskId: 'task', taskType: 'local_bash' });
    }
    finish(kind === 'reply' ? 'Here is the answer.' : 'NO_REPLY', {
      compact: kind === 'compaction', error: kind === 'error' ? { message: 'failed' } : undefined,
    });
    expect(unreadInboxItems(sessionId)).toEqual([]);
  });
});
