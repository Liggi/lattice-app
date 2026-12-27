/**
 * Two standing rules are only shared behaviour if every coordinator gets them,
 * not just a freshly created one. A coordinator picked up into a new
 * conversation is built here; a coordinator that compacted mid-project has its
 * preamble rebuilt into the restore block. Both paths are checked, because a
 * rule that reaches only one of them is a rule that lapses partway through a
 * project.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RawEvent } from '../../src/session-history/types.js';

let storedEvents = new Map<string, RawEvent[]>();
let nextSeq = 1000;

vi.mock('../../src/harness/setup.js', () => ({
  getHarnessSessionManager: () => ({ inspect: () => null }),
}));
vi.mock('../../src/session-history/repository.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...(await import('./fake-event-reads.js')).fakeEventReads((conversationId) => storedEvents.get(conversationId) ?? []),
}));

const { DatabaseProvider } = await import('../../src/services/infrastructure/database-provider.js');
const { ConversationService } = await import('../../src/services/sessions/conversation-service.js');
const { SessionInfoService } = await import('../../src/services/sessions/session-info-service.js');
const { buildCoordinatorPreamble, buildSessionPreamble, buildWorkerPreamble, latticeCli, quotedTextGuidance } =
  await import('../../src/services/sessions/pickup-prompts.js');
const { buildCoordinatorRestore, buildCoordinatorTakeoverBlock } = await import('../../src/services/sessions/context-compaction.js');
const { workerPermissionText } = await import('../../src/services/sessions/worker-permission-delivery.js');

/** The turn-ending rule and the archive rule, by the clause each turns on. */
const ENDING_A_TURN = 'A project note schedules nothing';
const REDISPATCH_CLEARS_ARCHIVE = 'Finished workers are archived for you';
/** Reviews stay with the model the user chose. */
const REVIEWS_STAY_WITH_FRONT = 'they want the judgement of the model';
/** Agent-to-agent briefs and follow-ups address their recipient directly. */
const DIRECT_BRIEF_AUDIENCE = 'Address briefs, follow-ups, answers, corrections and consults directly to the recipient.';
/** Where the user reads a coordinator's words, and the opening sentence that asks for. */
const READER = 'make the first sentence complete by itself';
const DIRECT_WORKER_VOICE = 'address you directly and credit';
const RETIRED_BRIEF_PHRASES = [
  'write all of them to them, as "you"',
  '("you said: …")',
  'Write it, like a brief, to them.',
  'you are "the worker"',
];

function push(conversationId: string, type: string, data: unknown): void {
  nextSeq += 1;
  storedEvents.set(conversationId, [
    ...(storedEvents.get(conversationId) ?? []),
    { conversationId, seq: nextSeq, runId: 'run-1', timestamp: nextSeq, type, data, meta: null } as RawEvent,
  ]);
}

let coordinator: string;

beforeEach(async () => {
  storedEvents = new Map();
  nextSeq = 1000;
  ConversationService.resetInstance();
  DatabaseProvider.resetInstance();
  await new SessionInfoService(':memory:').initialize();
  coordinator = ConversationService.getInstance().createConversation({
    workingDirectory: '/tmp', provider: 'codex', providerSessionId: 'p-front', coordinator: true,
  }).conversationId;
});
afterEach(() => {
  ConversationService.resetInstance();
  DatabaseProvider.resetInstance();
});

describe('the rules a coordinator works by', () => {
  it('are in the preamble a coordinator starts with', () => {
    const preamble = buildCoordinatorPreamble({ conversationId: coordinator, workingDirectory: '/tmp', cli: latticeCli() });
    expect(preamble).toContain(ENDING_A_TURN);
    expect(preamble.indexOf(ENDING_A_TURN)).toBeLessThan(preamble.indexOf('NO_REPLY'));
    expect(preamble).toContain('It grants no additional permission');
    expect(preamble).toContain('feedback, answers and corrections as steering');
    expect(preamble).toContain(REDISPATCH_CLEARS_ARCHIVE);
    expect(preamble).toContain(REVIEWS_STAY_WITH_FRONT);
    expect(preamble).toContain(DIRECT_BRIEF_AUDIENCE);
    expect(preamble).toContain(READER);
    for (const retired of RETIRED_BRIEF_PHRASES) expect(preamble).not.toContain(retired);
  });

  it('keep reviews with front on a custom profile too, after its own routing', () => {
    const preamble = buildCoordinatorPreamble({
      conversationId: coordinator, workingDirectory: '/tmp', cli: latticeCli(),
      profile: { name: 'custom', profile: { workers: [{ label: 'Opus', provider: 'claude', model: 'claude-opus-5-5', when: 'diagnosis, factual lookups, design and planning.' }] } },
    });
    expect(preamble.indexOf(REVIEWS_STAY_WITH_FRONT)).toBeGreaterThan(preamble.indexOf('This project is on the "custom" profile'));
  });

  it('come back to a coordinator that compacted mid-project', () => {
    push(coordinator, 'input:sent', { text: 'go' });
    push(coordinator, 'turn:end', { compact: true, trigger: 'auto' });

    const restored = buildCoordinatorRestore(coordinator);
    expect(restored).toContain(ENDING_A_TURN);
    expect(restored).toContain(REDISPATCH_CLEARS_ARCHIVE);
    expect(restored).toContain(REVIEWS_STAY_WITH_FRONT);
    expect(restored).toContain(DIRECT_BRIEF_AUDIENCE);
    expect(restored).toContain(READER);
    for (const retired of RETIRED_BRIEF_PHRASES) expect(restored).not.toContain(retired);
  });

  it('stay out of a worker preamble, which reports rather than dispatches', () => {
    const workerId = ConversationService.getInstance().createConversation({
      workingDirectory: '/tmp', provider: 'claude', providerSessionId: 'p-worker', pickedUpFrom: coordinator,
    }).conversationId;
    const worker = buildWorkerPreamble({
      conversationId: workerId, parentConversationId: coordinator,
      parentProvider: 'codex', parentModel: null, workingDirectory: '/tmp', cli: latticeCli(),
    });
    expect(worker).not.toContain(ENDING_A_TURN);
    expect(worker).not.toContain(REDISPATCH_CLEARS_ARCHIVE);
    expect(worker).not.toContain(REVIEWS_STAY_WITH_FRONT);
    expect(worker).toContain(DIRECT_WORKER_VOICE);
    for (const retired of RETIRED_BRIEF_PHRASES) expect(worker).not.toContain(retired);

    push(workerId, 'input:sent', { text: 'go' });
    push(workerId, 'turn:end', { compact: true, trigger: 'auto' });
    const restoredWorker = buildCoordinatorRestore(workerId);
    expect(restoredWorker).toContain(DIRECT_WORKER_VOICE);
    for (const retired of RETIRED_BRIEF_PHRASES) expect(restoredWorker).not.toContain(retired);
  });
});

describe('what quoted text and an unasked-for skill mean', () => {
  const compacted = (conversationId: string): string => {
    push(conversationId, 'input:sent', { text: 'go' });
    push(conversationId, 'turn:end', { compact: true, trigger: 'auto' });
    return buildCoordinatorRestore(conversationId);
  };

  it('reaches a coordinator, a worker and a plain session, at the start and after a compaction', () => {
    const create = (providerSessionId: string, pickedUpFrom?: string) => ConversationService.getInstance().createConversation({
      workingDirectory: '/tmp', provider: 'codex', providerSessionId, pickedUpFrom,
    }).conversationId;
    const worker = create('p-worker', coordinator);
    const session = create('p-session');
    const texts = [
      buildCoordinatorPreamble({ conversationId: coordinator, workingDirectory: '/tmp', cli: latticeCli() }),
      buildWorkerPreamble({
        conversationId: worker, parentConversationId: coordinator,
        parentProvider: 'codex', parentModel: null, workingDirectory: '/tmp', cli: latticeCli(),
      }),
      buildSessionPreamble(latticeCli(), session),
      buildCoordinatorTakeoverBlock(coordinator, ['Taking over.'], '[End]'),
      ...[coordinator, worker, session].map(compacted),
    ];
    for (const text of texts) expect(text.split(quotedTextGuidance())).toHaveLength(2);
  });

  it('is said again in a permission request, whose own words name no skill', () => {
    const text = workerPermissionText({
      id: 'req-1', toolName: 'Bash', toolInput: { command: 'ls' }, coordinator,
    } as unknown as Parameters<typeof workerPermissionText>[0], 'conv-worker', 'lattice');
    expect(text).toContain('That decision is all this message asks for.');
    expect(text).toContain('it gives no permission to do or open anything');
    // Codex would take a `$` with a word after it for a skill of that name.
    expect(text + quotedTextGuidance()).not.toMatch(/\$[\w:-]/);
  });
});
