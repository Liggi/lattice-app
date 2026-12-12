import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RawEvent } from '../../src/session-history/types.js';
import {
  DEFAULT_COMPACT_THRESHOLD_TOKENS,
  LARGE_WINDOW_COMPACT_THRESHOLD_TOKENS,
  defaultCompactThresholdForModel,
} from '../../src/session-history/context-tokens.js';
import {
  buildCoordinatorPreamble,
  buildSessionPreamble,
  buildWorkerPreamble,
} from '../../src/services/sessions/pickup-prompts.js';
import { PROJECT_NOTED_EVENT, STALE_AFTER_MS } from '../../src/types/project-state.js';

let storedEvents = new Map<string, RawEvent[]>();
let nextSeq = 100;
let appendedCustom: Array<{ sessionId: string; type: string; data: unknown }> = [];

vi.mock('../../src/harness/setup.js', () => ({
  getHarnessSessionManager: () => ({
    inspect: () => null,
    getLog: (sessionId: string) => ({
      latest: () => {
        const list = storedEvents.get(sessionId) ?? [];
        return list[list.length - 1] ?? null;
      },
      append: (type: string, data: unknown) => {
        nextSeq += 1;
        const ev = {
          conversationId: sessionId,
          seq: nextSeq,
          runId: 'run-1',
          timestamp: Date.now(),
          type,
          data,
          meta: null,
        } as RawEvent;
        storedEvents.set(sessionId, [...(storedEvents.get(sessionId) ?? []), ev]);
        appendedCustom.push({ sessionId, type, data });
        return ev;
      },
    }),
  }),
}));

vi.mock('../../src/session-history/repository.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...(await import('./fake-event-reads.js')).fakeEventReads((conversationId) => storedEvents.get(conversationId) ?? []),
}));

const { DatabaseProvider } = await import('../../src/services/infrastructure/database-provider.js');
const { ConversationService } = await import('../../src/services/sessions/conversation-service.js');
const { SessionInfoService } = await import('../../src/services/sessions/session-info-service.js');
const { autoCompactThresholdTokens, buildContextResourceNote } =
  await import('../../src/services/sessions/context-compaction.js');
const { buildStaleProjectLine, PROJECT_STALE_SHOWN_EVENT, STALE_REMINDER_COOLDOWN_MS } =
  await import('../../src/services/sessions/project-state.js');

function push(conversationId: string, type: string, data: unknown, timestamp: number): RawEvent {
  nextSeq += 1;
  const ev = {
    conversationId,
    seq: nextSeq,
    runId: 'run-1',
    timestamp,
    type,
    data,
    meta: null,
  } as RawEvent;
  storedEvents.set(conversationId, [...(storedEvents.get(conversationId) ?? []), ev]);
  return ev;
}

describe('Wave 2 harness unhobbling', () => {
  beforeEach(async () => {
    storedEvents = new Map();
    appendedCustom = [];
    nextSeq = 100;
    ConversationService.resetInstance();
    DatabaseProvider.resetInstance();
    await new SessionInfoService(':memory:').initialize();
  });

  afterEach(() => {
    delete process.env.LATTICE_AUTO_COMPACT_TOKENS;
    ConversationService.resetInstance();
    DatabaseProvider.resetInstance();
  });

  it('scales default auto-compaction thresholds for 1M-window models while keeping 200K for smaller/Codex models', () => {
    expect(defaultCompactThresholdForModel('claude-opus-5-5', 'claude')).toBe(LARGE_WINDOW_COMPACT_THRESHOLD_TOKENS);
    expect(defaultCompactThresholdForModel('claude-fable-5-2', 'claude')).toBe(LARGE_WINDOW_COMPACT_THRESHOLD_TOKENS);
    expect(defaultCompactThresholdForModel('claude-sonnet-5-5', 'claude')).toBe(LARGE_WINDOW_COMPACT_THRESHOLD_TOKENS);
    expect(defaultCompactThresholdForModel('opus[1m]', 'claude')).toBe(LARGE_WINDOW_COMPACT_THRESHOLD_TOKENS);
    expect(defaultCompactThresholdForModel('agy:gemini-4-neon-high', 'antigravity')).toBe(250_000);

    expect(defaultCompactThresholdForModel('gpt-6-astra', 'codex')).toBe(DEFAULT_COMPACT_THRESHOLD_TOKENS);
    expect(defaultCompactThresholdForModel('claude-haiku-4-5-20251001', 'claude')).toBe(DEFAULT_COMPACT_THRESHOLD_TOKENS);
    expect(defaultCompactThresholdForModel(null, null)).toBe(DEFAULT_COMPACT_THRESHOLD_TOKENS);

    process.env.LATTICE_AUTO_COMPACT_TOKENS = '150000';
    expect(autoCompactThresholdTokens('claude-opus-5-5', 'claude')).toBe(150_000);
  });

  it('surfaces a 1-line context resource header only once context reaches 50% of the threshold', () => {
    const conv = ConversationService.getInstance().createConversation({
      workingDirectory: '/tmp',
      provider: 'claude',
      providerSessionId: 'p-1',
      model: 'claude-opus-5-5',
    }).conversationId;

    const t0 = 1_700_000_000_000;
    push(conv, 'input:sent', { text: 'hello' }, t0);
    push(conv, 'content', { blocks: [], apiUsage: { input_tokens: 150_000 } }, t0 + 10_000);
    push(conv, 'turn:end', {}, t0 + 20_000);
    // 150K < 50% of 400K (200K) => silent
    expect(buildContextResourceNote(conv, t0 + 60_000)).toBe('');

    push(conv, 'content', { blocks: [], apiUsage: { input_tokens: 240_000 } }, t0 + 60_000);
    push(conv, 'turn:end', {}, t0 + 90_000);
    const note = buildContextResourceNote(conv, t0 + 15 * 60_000);
    expect(note).toContain('Context: 240K / 400K (60% of auto-compact threshold)');
    expect(note).toContain('2 turns');
    expect(note).toContain('15m since start');
  });

  it('gates stale project reminders per cooldown window and re-shows after compaction or a newly stale thread', () => {
    const coord = ConversationService.getInstance().createConversation({
      workingDirectory: '/tmp',
      provider: 'claude',
      providerSessionId: 'p-c',
      coordinator: true,
    }).conversationId;

    const t0 = 1_700_000_000_000;
    const thread1 = push(coord, PROJECT_NOTED_EVENT, { kind: 'open', text: 'Ship widget' }, t0);
    const dayLater = t0 + STALE_AFTER_MS + 60_000;

    // First time: shown and recorded.
    const first = buildStaleProjectLine(coord, 'lattice', dayLater);
    expect(first).toContain('Ship widget');
    // Update the recorded event timestamp to match `dayLater` for deterministic cooldown testing.
    const events = storedEvents.get(coord)!;
    const shownEv = [...events].reverse().find((e) => e.type === PROJECT_STALE_SHOWN_EVENT)!;
    expect(shownEv).toBeDefined();
    shownEv.timestamp = dayLater;

    // Second turn an hour later with same stale set: suppressed.
    expect(buildStaleProjectLine(coord, 'lattice', dayLater + 60 * 60_000)).toBe('');

    // After compaction: shown again.
    push(coord, 'turn:end', { compact: true }, dayLater + 2 * 60 * 60_000);
    const afterCompact = buildStaleProjectLine(coord, 'lattice', dayLater + 2 * 60 * 60_000 + 1000);
    expect(afterCompact).toContain('Ship widget');
    const shownEv2 = [...storedEvents.get(coord)!].reverse().find((e) => e.type === PROJECT_STALE_SHOWN_EVENT)!;
    shownEv2.timestamp = dayLater + 2 * 60 * 60_000 + 1000;

    // Suppressed again within cooldown.
    expect(buildStaleProjectLine(coord, 'lattice', shownEv2.timestamp + 60_000)).toBe('');

    // After full cooldown: shown again.
    expect(buildStaleProjectLine(coord, 'lattice', shownEv2.timestamp + STALE_REMINDER_COOLDOWN_MS + 1000))
      .toContain(`[${thread1.seq}]`);
  });

  it('slims preambles via shipped skill pointers and exposes feedback to coordinators and sessions', () => {
    const coord = buildCoordinatorPreamble({ conversationId: 'conv-c', workingDirectory: '/repo', cli: 'lattice' });
    const session = buildSessionPreamble('lattice', 'conv-s', true);
    const worker = buildWorkerPreamble({
      conversationId: 'conv-w',
      parentConversationId: 'conv-c',
      parentProvider: 'claude',
      parentModel: 'claude-opus-5-5',
      workingDirectory: '/repo',
      cli: 'lattice',
    });

    expect(coord).toContain('lattice:figures');
    expect(coord).toContain('lattice:project-state');
    expect(coord).toContain('lattice feedback');
    expect(coord).not.toContain('Do not dispatch Fable');
    expect(coord).not.toContain('--account-from-now');
    expect(coord.length).toBeLessThan(35_000);

    expect(session).toContain('lattice:figures');
    expect(session).toContain('lattice feedback');
    expect(session.length).toBeLessThan(3_000);

    expect(worker).toContain('lattice:figures');
    expect(worker).toContain('lattice feedback');
    expect(worker.length).toBeLessThan(9_000);
  });

  it('writes ASK-mode PreToolUse settings locally and strips global PreToolUse and PreCompact hooks', async () => {
    const fs = await import('fs');
    const os = await import('os');
    const path = await import('path');
    const { askModeClaudeSettingsPath } = await import('../../src/services/infrastructure/managed-claude-hooks-service.js');

    // Verify syncManagedHooks removes legacy global PreToolUse + PreCompact while keeping PermissionRequest/Denied
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-hooks-test-'));
    try {
      const settingsFile = path.join(tmpDir, 'settings.json');
      const preCompactScript = path.join(tmpDir, 'pre-compact-hook.sh');
      fs.writeFileSync(preCompactScript, '#!/bin/bash\n# Auto-generated by Lattice.\nexit 0\n');
      fs.writeFileSync(settingsFile, JSON.stringify({
        hooks: {
          PreToolUse: [
            { matcher: 'Bash', hooks: [{ type: 'command', command: '/user/hook.sh' }] },
            {
              matcher: '.*',
              hooks: [{
                type: 'http',
                url: 'http://localhost:3045/api/permissions/hooks/pre-tool-use',
                headers: { 'X-Lattice-PreToolUse-Hook': 'v1' },
              }],
            },
          ],
          PreCompact: [
            { matcher: '.*', hooks: [{ type: 'command', command: preCompactScript }] },
          ],
        },
      }, null, 2));

      // Test ClaudeSettingsService.syncManagedHooks on an isolated settings path via prototype
      const { ClaudeSettingsService } = await import('../../src/services/infrastructure/claude-settings-service.js');
      const svc = Object.create(ClaudeSettingsService.prototype) as InstanceType<typeof ClaudeSettingsService> & {
        settingsPath: string;
        lockPath: string;
        assertMayWriteHostState: () => void;
      };
      svc.settingsPath = settingsFile;
      svc.lockPath = `${settingsFile}.lock`;
      svc.assertMayWriteHostState = () => {};

      const result = svc.syncManagedHooks({
        ensureHttp: [
          { eventName: 'PermissionRequest', url: 'http://localhost:3045/api/permissions/hooks/permission-request', managedHeaderName: 'X-Lattice-Permission-Hook' },
          { eventName: 'PermissionDenied', url: 'http://localhost:3045/api/permissions/hooks/permission-denied', managedHeaderName: 'X-Lattice-PermissionDenied-Hook' },
        ],
        removeHttp: [
          { eventName: 'PreToolUse', managedHeaderName: 'X-Lattice-PreToolUse-Hook' },
        ],
        removePreCompactScriptPath: preCompactScript,
      });

      expect(result.removedHttp.PreToolUse).toBe(true);
      expect(result.removedPreCompact).toBe(true);
      expect(fs.existsSync(preCompactScript)).toBe(false);

      const saved = JSON.parse(fs.readFileSync(settingsFile, 'utf-8'));
      // User's own Bash PreToolUse hook is preserved; Lattice's global HTTP PreToolUse is gone.
      expect(saved.hooks.PreToolUse).toHaveLength(1);
      expect(saved.hooks.PreToolUse[0].matcher).toBe('Bash');
      expect(saved.hooks.PreCompact).toBeUndefined();
      expect(saved.hooks.PermissionRequest).toHaveLength(1);
      expect(saved.hooks.PermissionDenied).toHaveLength(1);
      expect(askModeClaudeSettingsPath(tmpDir)).toBe(path.join(tmpDir, 'ask-mode-claude-settings.json'));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
