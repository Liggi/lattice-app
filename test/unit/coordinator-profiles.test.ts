/**
 * Coordinator profiles: a coordinator records the profile it was created on,
 * and its routing text, chief of staff and model come from that record, so a
 * compaction rebuilds the same preamble and a coordinator from before
 * profiles keeps the fixed Opus routing.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RawEvent } from '../../src/session-history/types.js';
import type { CoordinatorProfile } from '../../src/constants/coordinator-profiles.js';

let storedEvents = new Map<string, RawEvent[]>();
const config: { coordinatorProfiles?: Record<string, CoordinatorProfile>; coordinator?: { defaultProfile?: string } } = {};

vi.mock('../../src/harness/setup.js', () => ({
  getHarnessSessionManager: () => ({ inspect: () => null }),
}));
vi.mock('../../src/session-history/repository.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...(await import('./fake-event-reads.js')).fakeEventReads((conversationId) => storedEvents.get(conversationId) ?? []),
}));
vi.mock('../../src/harness/harness-custom-events.js', () => ({
  appendCustomHarnessEvent: (_manager: unknown, conversationId: string, type: string, data: unknown) => {
    const seq = (storedEvents.get(conversationId)?.length ?? 0) + 100;
    push(conversationId, type, data, seq);
    return null;
  },
}));
vi.mock('../../src/services/sessions/coordinator-defaults.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  coordinatorProfileSettings: () => config,
}));

const { DatabaseProvider } = await import('../../src/services/infrastructure/database-provider.js');
const { ConversationService } = await import('../../src/services/sessions/conversation-service.js');
const { SessionInfoService } = await import('../../src/services/sessions/session-info-service.js');
const { buildCoordinatorPreamble, buildWorkerPreamble, latticeCli } = await import('../../src/services/sessions/pickup-prompts.js');
const { buildCoordinatorRestore } = await import('../../src/services/sessions/context-compaction.js');
const { effortProblem, findProfile, profileForNewCoordinator, profileForRecorded } =
  await import('../../src/constants/coordinator-profiles.js');
const { DaemonProcessAdapter } = await import('../../src/harness/daemon-process-adapter.js');
const { ProcessDaemon } = await import('../../src/process-daemon/process-daemon.js');
const { changeCoordinatorProfile } = await import('../../src/services/sessions/coordinator-profile-change.js');

const NEON_FRONT: CoordinatorProfile = {
  front: { provider: 'antigravity', model: 'agy:gemini-4-neon-high' },
  chiefOfStaff: { provider: 'claude', model: 'claude-fable-5-2', effort: 'high', label: 'Fable 5.2' },
  workers: [
    { label: 'Opus', provider: 'claude', model: 'claude-opus-5-5', when: 'the usual choice for {user}\'s work.' },
    { label: 'Fable', provider: 'claude', model: 'claude-fable-5-2', effort: 'high', when: 'when the evidence shows a hard design problem.' },
  ],
};
const FIXED_ROUTING = 'Dispatch Opus (`--provider claude --model claude-opus-5-6`) for everyday work:';

function push(conversationId: string, type: string, data: unknown, seq: number): void {
  storedEvents.set(conversationId, [
    ...(storedEvents.get(conversationId) ?? []),
    { conversationId, seq, runId: 'run-1', timestamp: seq, type, data, meta: null } as RawEvent,
  ]);
}

beforeEach(async () => {
  storedEvents = new Map();
  config.coordinatorProfiles = { 'neon-front': NEON_FRONT };
  delete config.coordinator;
  ConversationService.resetInstance();
  DatabaseProvider.resetInstance();
  await new SessionInfoService(':memory:').initialize();
});
afterEach(() => {
  ConversationService.resetInstance();
  DatabaseProvider.resetInstance();
});

describe('choosing a profile', () => {
  it('starts a new coordinator on "opus" unless a profile or a configured default says otherwise', () => {
    expect(profileForNewCoordinator(undefined, config)).toMatchObject({ name: 'opus' });
    config.coordinator = { defaultProfile: 'neon-front' };
    expect(profileForNewCoordinator(undefined, config)).toMatchObject({ name: 'neon-front' });
    expect(profileForNewCoordinator('opus', config)).toMatchObject({ name: 'opus' });
  });

  it('refuses a profile nobody defined, naming the ones there are', () => {
    expect(profileForNewCoordinator('fable-front', config)).toEqual({ error: expect.stringContaining('known: opus, neon-front') });
  });

  it('keeps "opus" built in even when config defines one', () => {
    config.coordinatorProfiles = { opus: { workers: [{ label: 'X', provider: 'claude', model: 'x', when: 'always' }] } };
    expect(findProfile('opus', config)?.profile.workers).toBeUndefined();
  });

  it('reads a coordinator with no recorded profile as "opus", and says so when a recorded one is gone', () => {
    expect(profileForRecorded(null, config).name).toBe('opus');
    expect(profileForRecorded('gone', config)).toMatchObject({ name: 'opus', missing: 'gone' });
  });

  it('takes Claude --effort levels and leaves Antigravity to its model id', () => {
    expect(effortProblem('claude', 'high')).toBeNull();
    expect(effortProblem('claude', 'minimal')).toContain('low, medium, high, xhigh, max');
    expect(effortProblem('antigravity', 'high')).toContain('model id');
  });
});

describe('the routing front is given', () => {
  const base = { conversationId: 'conv-front', workingDirectory: '/tmp', cli: latticeCli() };

  it('is the fixed Opus routing, word for word, on "opus" and with no profile', () => {
    const none = buildCoordinatorPreamble(base);
    const opus = buildCoordinatorPreamble({ ...base, profile: profileForRecorded('opus', config) });
    expect(opus).toBe(none);
    expect(none).toContain(FIXED_ROUTING);
    expect(none).not.toContain('chief of staff');
  });

  it('comes from the profile\'s workers, with the chief of staff and how to reach it', () => {
    const text = buildCoordinatorPreamble({ ...base, profile: profileForRecorded('neon-front', config) });
    expect(text).not.toContain(FIXED_ROUTING);
    expect(text).toContain('This project is on the "neon-front" profile');
    expect(text).toContain('Opus (`--provider claude --model claude-opus-5-5`): the usual choice for');
    expect(text).toContain('Fable (`--provider claude --model claude-fable-5-2 --reasoning-effort high`)');
    expect(text).not.toContain('{user}');
    expect(text).toContain('one standing Fable 5.2 session');
    expect(text).toContain(`session consult --from conv-front`);
  });

  it('keeps mixed-provider routing without a standing adviser on launch and restore', () => {
    const astra = { provider: 'codex', model: 'gpt-6.3-astra', effort: 'high' } as const;
    config.coordinatorProfiles = {
      'astra-front': {
        front: astra,
        workers: [
          { label: 'Neon', provider: 'antigravity', model: 'agy:gemini-4-neon-high', when: 'engineering' },
          { label: 'Astra', ...astra, when: 'research' },
          { label: 'Opus', provider: 'claude', model: 'claude-opus-5-5', when: 'independent review' },
        ],
      },
    };
    const profile = profileForNewCoordinator('astra-front', config);
    if ('error' in profile) throw new Error(profile.error);
    const front = ConversationService.getInstance().createConversation({
      ...astra, workingDirectory: '/tmp', providerSessionId: 'p-astra', coordinator: true, profile: profile.name,
    }).conversationId;
    push(front, 'input:sent', { text: 'go' }, 1);
    push(front, 'turn:end', { compact: true, trigger: 'manual' }, 2);
    for (const text of [buildCoordinatorPreamble({ ...base, profile }), buildCoordinatorRestore(front)]) {
      expect(text).toContain('--provider antigravity --model agy:gemini-4-neon-high');
      expect(text).toContain('--provider codex --model gpt-6.3-astra --reasoning-effort high');
      expect(text).toContain('--provider claude --model claude-opus-5-5');
      expect(text).toContain('--provider claude|codex|antigravity');
      expect(text).not.toContain('an Opus that can do the work');
      expect(text).not.toContain(FIXED_ROUTING);
      expect(text).not.toContain('session consult');
    }
  });

  it('is the same after a compaction, from the profile recorded on the coordinator', () => {
    const front = ConversationService.getInstance().createConversation({
      workingDirectory: '/tmp', provider: 'antigravity', providerSessionId: 'p-front', coordinator: true,
      model: 'agy:gemini-4-neon-high', profile: 'neon-front',
    }).conversationId;
    push(front, 'input:sent', { text: 'go' }, 1);
    push(front, 'turn:end', { compact: true, trigger: 'manual' }, 2);
    const restored = buildCoordinatorRestore(front);
    expect(restored).toContain('This project is on the "neon-front" profile');
    expect(restored).toContain(`session consult --from ${front}`);
    expect(restored).not.toContain(FIXED_ROUTING);
  });

  it('stays the fixed routing after a compaction for a coordinator from before profiles', () => {
    const front = ConversationService.getInstance().createConversation({
      workingDirectory: '/tmp', provider: 'claude', providerSessionId: 'p-old', coordinator: true,
    }).conversationId;
    push(front, 'input:sent', { text: 'go' }, 1);
    push(front, 'turn:end', { compact: true, trigger: 'manual' }, 2);
    expect(buildCoordinatorRestore(front)).toContain(FIXED_ROUTING);
  });
});

describe('the chief of staff', () => {
  it('is told its role, which an ordinary worker is not', () => {
    const input = { conversationId: 'conv-cos', parentConversationId: 'conv-front', parentProvider: null, parentModel: null, workingDirectory: '/tmp', cli: latticeCli() };
    const chief = buildWorkerPreamble({ ...input, chiefOfStaff: true });
    expect(chief).toContain("you are front's chief of staff");
    expect(chief).toContain('addressed directly to the worker');
    expect(chief).toContain('original speaker and wording');
    expect(buildWorkerPreamble(input)).not.toContain('chief of staff');
  });

  it('keeps its adviser brief-audience wording after a compaction', () => {
    const service = ConversationService.getInstance();
    const front = service.createConversation({ workingDirectory: '/tmp', provider: 'antigravity', providerSessionId: 'p-f', coordinator: true, profile: 'neon-front' }).conversationId;
    const chief = service.createConversation({ workingDirectory: '/tmp', provider: 'claude', providerSessionId: 'p-c', pickedUpFrom: front, workerRole: 'chief-of-staff' }).conversationId;
    push(chief, 'input:sent', { text: 'go' }, 1);
    push(chief, 'turn:end', { compact: true, trigger: 'auto' }, 2);
    const restored = buildCoordinatorRestore(chief);
    expect(restored).toContain('addressed directly to the worker');
    expect(restored).toContain('original speaker and wording');
  });

  it('is found by its coordinator, so a second consult reaches the same session', () => {
    const service = ConversationService.getInstance();
    const front = service.createConversation({ workingDirectory: '/tmp', provider: 'antigravity', providerSessionId: 'p-f', coordinator: true, profile: 'neon-front' }).conversationId;
    expect(service.findWorkerWithRole(front, 'chief-of-staff')).toBeNull();
    service.createConversation({ workingDirectory: '/tmp', provider: 'claude', providerSessionId: 'p-w', pickedUpFrom: front });
    const chief = service.createConversation({ workingDirectory: '/tmp', provider: 'claude', providerSessionId: 'p-c', pickedUpFrom: front, workerRole: 'chief-of-staff', reasoningEffort: 'high' }).conversationId;
    expect(service.findWorkerWithRole(front, 'chief-of-staff')).toBe(chief);
    expect(service.getWorkerRole(chief)).toBe('chief-of-staff');
    expect(service.getProfile(front)).toBe('neon-front');
  });
});

describe('Claude effort', () => {
  it('reaches the daemon on every spawn of a conversation that recorded one', async () => {
    const configs: Array<{ effort?: string }> = [];
    const client = {
      on: () => undefined,
      removeListener: () => undefined,
      startConversationOptimistic: async (c: { effort?: string }) => { configs.push(c); throw new Error('stop here'); },
    };
    const adapter = new DaemonProcessAdapter(client as never, () => false, (id) => (id === 'conv-fable' ? 'high' : undefined));
    await expect(adapter.spawn({ prompt: 'hi', extra: { sessionId: 'conv-fable' } })).rejects.toThrow('stop here');
    await expect(adapter.spawn({ prompt: 'hi', extra: { sessionId: 'conv-opus' } })).rejects.toThrow('stop here');
    expect(configs.map((c) => c.effort)).toEqual(['high', undefined]);
  });

  it('becomes --effort on a fresh start and on a resume, and is absent when none was set', () => {
    const daemon = new ProcessDaemon({ socketPath: `/tmp/test-daemon-${Math.random()}.sock`, claudeExecutablePath: '/usr/bin/true' }) as unknown as {
      buildStartArgs: (c: unknown) => string[];
      buildResumeArgs: (c: unknown) => string[];
    };
    const start = daemon.buildStartArgs({ workingDirectory: '/tmp', initialPrompt: 'hi', model: 'claude-fable-5-2', effort: 'high' });
    expect(start.slice(start.indexOf('--effort'), start.indexOf('--effort') + 2)).toEqual(['--effort', 'high']);
    const resume = daemon.buildResumeArgs({ sessionId: 's', message: 'hi', streamingId: 'x', model: 'claude-fable-5-2', effort: 'high' });
    expect(resume.slice(resume.indexOf('--effort'), resume.indexOf('--effort') + 2)).toEqual(['--effort', 'high']);
    expect(daemon.buildStartArgs({ workingDirectory: '/tmp', initialPrompt: 'hi', model: 'claude-opus-5-5' })).not.toContain('--effort');
  });
});

describe('moving a running coordinator onto a profile', () => {
  let status = 'idle';
  const switches: Array<{ provider: string; model: string }> = [];
  const deps = () => ({
    sessionManager: { hasSession: () => true, recoverFromStorage: () => null, inspect: () => ({ status }) } as never,
    conversationService: ConversationService.getInstance(),
    settings: config,
    switchTo: async (target: { provider: string; model: string }) => {
      switches.push(target);
      return { status: 'switched', conversationId: 'x', from: target, to: target, segmentId: 's', reply: 'ok' } as never;
    },
  });
  const coordinator = (provider: string, model: string): string => {
    const id = ConversationService.getInstance().createConversation({
      workingDirectory: '/tmp', provider: provider as never, providerSessionId: `p-${provider}`, coordinator: true, model,
    }).conversationId;
    push(id, 'input:sent', { text: 'go' }, 1);
    push(id, 'turn:end', {}, 2);
    return id;
  };
  beforeEach(() => { status = 'idle'; switches.length = 0; });

  it('records the profile, keeps a front already on its model, and gives front the new routing on its next input only', async () => {
    const front = coordinator('antigravity', 'agy:gemini-4-neon-high');
    expect(await changeCoordinatorProfile(front, { profile: 'neon-front' }, deps())).toMatchObject({ status: 'changed', from: 'opus', to: 'neon-front' });
    expect(switches).toEqual([]);
    expect(ConversationService.getInstance().getProfile(front)).toBe('neon-front');
    const next = buildCoordinatorRestore(front);
    expect(next).toContain('moved from the "opus" profile to "neon-front"');
    expect(next).toContain(`session consult --from ${front}`);
    expect(next).not.toContain(FIXED_ROUTING);
    push(front, 'input:sent', { text: next + 'hello' }, 200);
    expect(buildCoordinatorRestore(front)).toBe('');
  });

  it('reverts to exactly what was there, the model included when the change moved it', async () => {
    const front = coordinator('claude', 'claude-opus-5-5');
    await changeCoordinatorProfile(front, { profile: 'neon-front' }, deps());
    expect(switches).toEqual([{ provider: 'antigravity', model: 'agy:gemini-4-neon-high' }]);
    expect(await changeCoordinatorProfile(front, { revert: true }, deps())).toMatchObject({ status: 'changed', from: 'neon-front', to: 'opus' });
    expect(switches[1]).toEqual({ provider: 'claude', model: 'claude-opus-5-5' });
    expect(ConversationService.getInstance().getProfile(front)).toBeNull();
    expect(await changeCoordinatorProfile(front, { revert: true }, deps())).toMatchObject({ status: 'refused', code: 'nothing-to-revert' });
  });

  it('waits for front to be between turns, and refuses a profile nobody defined', async () => {
    const front = coordinator('antigravity', 'agy:gemini-4-neon-high');
    status = 'streaming';
    expect(await changeCoordinatorProfile(front, { profile: 'neon-front' }, deps())).toMatchObject({ status: 'refused', code: 'not-idle' });
    status = 'idle';
    expect(await changeCoordinatorProfile(front, { profile: 'fable-front' }, deps())).toMatchObject({ status: 'refused', code: 'unknown-profile' });
    expect(ConversationService.getInstance().getProfile(front)).toBeNull();
  });
});

describe('profile roster for the project panel', () => {
  const neon: CoordinatorProfile = {
    chiefOfStaff: { provider: 'claude', model: 'claude-fable-5-2', label: 'Fable 5.2' },
    workers: [
      { label: 'Opus', provider: 'claude', model: 'claude-opus-5-5', when: 'usually' },
      { label: 'Fable', provider: 'claude', model: 'claude-fable-5-2', when: 'rarely' },
    ],
  };
  const workers = [
    { worker: 'conv-opus', provider: 'claude', model: 'claude-opus-5-5' },
    { worker: 'conv-chief', provider: 'claude', model: 'claude-fable-5-2' },
    { worker: 'conv-fable', provider: 'claude', model: 'claude-fable-5-2' },
    { worker: 'conv-codex', provider: 'codex', model: 'gpt-6.1-sol' },
  ];
  const roleOf = (worker: string) => (worker === 'conv-chief' ? 'chief-of-staff' : null);

  it('labels the chief of staff and the unusual worker roles, not the usual one', async () => {
    const { profileRoster } = await import('../../src/services/sessions/coordinator-profile-roster.js');
    const { roster, roles } = profileRoster({ name: 'neon-front', profile: neon }, workers, roleOf);
    expect(roster?.roles.map((role) => [role.label, role.workers])).toEqual([
      ['Chief of staff', ['conv-chief']],
      ['Opus', ['conv-opus']],
      ['Fable', ['conv-fable']],
    ]);
    expect(Object.fromEntries(roles)).toEqual({
      'conv-chief': { label: 'Chief of staff', chiefOfStaff: true },
      'conv-fable': { label: 'Fable', chiefOfStaff: false },
    });
  });

  it('counts every message the coordinator sent its chief of staff as a consult', async () => {
    const { profileRoster } = await import('../../src/services/sessions/coordinator-profile-roster.js');
    const history = [
      { worker: 'conv-chief', tag: 'dispatch' as const },
      { worker: 'conv-chief', tag: 'report' as const },
      { worker: 'conv-chief', tag: 'answer' as const },
      { worker: 'conv-chief', tag: 'relay' as const },
      { worker: 'conv-opus', tag: 'answer' as const },
    ];
    const { roster } = profileRoster({ name: 'neon-front', profile: neon }, workers, roleOf, history);
    expect(roster?.roles.find((role) => role.chiefOfStaff)?.consults).toBe(3);
    const { roster: unused } = profileRoster({ name: 'neon-front', profile: neon }, workers.filter((w) => w.worker !== 'conv-chief'), () => null);
    expect(unused?.roles.find((role) => role.chiefOfStaff)?.consults).toBe(0);
  });

  it('gives a coordinator on the built-in profile no roster and no labels', async () => {
    const { profileRoster } = await import('../../src/services/sessions/coordinator-profile-roster.js');
    const { roster, roles } = profileRoster({ name: 'opus', profile: {} }, workers, roleOf);
    expect(roster).toBeNull();
    expect(roles.size).toBe(0);
  });
});
