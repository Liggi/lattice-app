/** What the server tells a project's page of its workers' hands: which of the five, and when. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionEvent } from '@liggi/agent-ui-harness/protocol';
import type { WorkerCardState } from '../../src/types/worker-events.js';

vi.mock('../../src/harness/setup.js', () => ({ getHarnessSessionManager: () => ({}) }));
const { DatabaseProvider } = await import('../../src/services/infrastructure/database-provider.js');
const { SessionInfoService } = await import('../../src/services/sessions/session-info-service.js');
const { getWorkerActivityService } = await import('../../src/services/sessions/worker-activity.js');
const { noteWorkerStep, placeInScenes } = await import('../../src/services/sessions/worker-stations.js');

const state = (worker: string) => ({ worker, startedAt: 0, since: 0, archived: false, phase: 'working', runtime: 'working' }) as unknown as WorkerCardState;
const block = (sessionId: string, timestamp: number, type: string, it: object, parentToolUseId: string | null = null) => ({ sessionId, seq: timestamp, timestamp, type, data: { blocks: [it], parentToolUseId } }) as unknown as SessionEvent;
const runs = (worker: string, at: number, id: string, command: string, parent?: string) => noteWorkerStep(block(worker, at, 'content', { type: 'tool_use', id, name: 'Bash', input: { command } }, parent));

let told: string[] = [];
const hear = ({ worker }: { worker: string }): void => { told.push(worker); };
beforeEach(async () => {
  vi.useFakeTimers();
  DatabaseProvider.resetInstance();
  const sessions = new SessionInfoService(':memory:');
  await sessions.initialize();
  vi.spyOn(SessionInfoService, 'getInstance').mockReturnValue(sessions);
  told = [];
  getWorkerActivityService().on('changed', hear);
});
afterEach(() => { getWorkerActivityService().off('changed', hear); vi.useRealTimers(); vi.restoreAllMocks(); });

describe('a worker’s hands', () => {
  const seen = (project: string, worker: string) => placeInScenes(project, [state(worker)]).get(worker)?.gesture;

  it('are told to the page as a read begins', () => {
    expect(seen('p1', 'w1')).toBeUndefined();
    runs('w1', 10, 'a', 'gh pr diff 28');
    vi.advanceTimersByTime(300);
    expect([seen('p1', 'w1'), told]).toEqual([{ kind: 'pr', at: 10 }, ['w1']]);
    runs('w1', 20, 'b', 'echo private');
    vi.advanceTimersByTime(300);
    expect([seen('p1', 'w1'), told.length]).toEqual([{ kind: 'pr', at: 10 }, 1]);
    expect(JSON.stringify(seen('p1', 'w1'))).not.toContain('private');
  });

  it('show nothing for a subagent’s, or for a session in nobody’s project', () => {
    seen('p2', 'w2');
    runs('w2', 30, 'b', 'gh pr diff 28', 'a-subagent');
    runs('w3', 40, 'c', 'gh pr diff 28');
    vi.advanceTimersByTime(300);
    expect([seen('p2', 'w2'), told]).toEqual([undefined, []]);
  });
});
