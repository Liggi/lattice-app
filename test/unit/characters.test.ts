/**
 * A solo session made a project is the same conversation with the same person
 * in it, and what they keep is from an exchange that really happened.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RawEvent } from '../../src/session-history/types.js';
import { HABITS } from '../../src/types/character.js';
import { SERVER_NOTE_PREFIX, stripContextRestore, stripPreamble } from '../../src/types/worker-events.js';
import { keyOf, personIn } from '../../src/utils/project-places.js';

const storedEvents = new Map<string, RawEvent[]>();
let clock = 0;
function log(sessionId: string, type: string, data: unknown): number {
  const events = storedEvents.get(sessionId) ?? [], seq = events.length + 1;
  storedEvents.set(sessionId, [...events, { conversationId: sessionId, sessionId, seq, runId: 'run', timestamp: clock || Date.now(), type, data, meta: null } as unknown as RawEvent]);
  return seq;
}
vi.mock('../../src/harness/setup.js', () => ({ getHarnessSessionManager: () => ({}) }));
vi.mock('../../src/harness/harness-custom-events.js', () => ({
  appendCustomHarnessEvent: (_manager: unknown, sessionId: string, type: string, data: unknown) => ({ seq: log(sessionId, type, data) }),
}));
vi.mock('../../src/session-history/repository.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...(await import('./fake-event-reads.js')).fakeEventReads((conversationId) => storedEvents.get(conversationId) ?? []),
}));

const { DatabaseProvider } = await import('../../src/services/infrastructure/database-provider.js');
const { SessionInfoService } = await import('../../src/services/sessions/session-info-service.js');
const { ConversationService } = await import('../../src/services/sessions/conversation-service.js');
const { characterOf } = await import('../../src/services/sessions/characters.js');
const { buildCoordinatorRestore } = await import('../../src/services/sessions/context-compaction.js');
const { placesOf } = await import('../../src/services/sessions/project-places.js');
const { promote, startedBeforePromotion } = await import('../../src/services/sessions/promotion.js');

const conversation = (options: { coordinator?: boolean; pickedUpFrom?: string; archived?: boolean } = {}): string =>
  ConversationService.getInstance().createConversation({ workingDirectory: '/tmp', provider: 'claude', providerSessionId: `p-${Math.random()}`, ...options }).conversationId;
const says = (id: string, text: string): number => log(id, 'input:sent', { text });
let calls = 0;
function edits(id: string, { fails = false } = {}): void {
  const tool = `tool-${++calls}`;
  log(id, 'content', { blocks: [{ type: 'tool_use', id: tool, name: 'Edit', input: {} }] });
  log(id, 'result', { blocks: [{ type: 'tool_result', tool_use_id: tool, ...(fails && { is_error: true }) }] });
}
const ends = (id: string): number => log(id, 'turn:end', {});

beforeEach(async () => {
  storedEvents.clear();
  clock = 0;
  ConversationService.resetInstance();
  DatabaseProvider.resetInstance();
  const sessions = new SessionInfoService(':memory:');
  await sessions.initialize();
  vi.spyOn(SessionInfoService, 'getInstance').mockReturnValue(sessions);
});
afterEach(() => {
  vi.restoreAllMocks();
  ConversationService.resetInstance();
  DatabaseProvider.resetInstance();
});

describe('promote', () => {
  it('keeps the person, the place, the habit and the keepsake, and leaves their tent up', () => {
    const id = conversation({ archived: true });
    const asked = says(id, 'Try the lighthouse'); edits(id); ends(id); says(id, 'That one'); ends(id);
    const before = characterOf(id)!, place = placesOf([id]).get(id)!;
    expect(before).toMatchObject({ role: 'solo', origin: 'camp', promotedAt: null, canPromote: true, keepsake: { because: 'made', messageId: `h-${asked}`, seq: asked } });
    const { status, character } = promote(id) as Extract<ReturnType<typeof promote>, { status: 'promoted' | 'unchanged' }>;
    expect(status).toBe('promoted');
    expect(character).toEqual({ ...before, role: 'coordinator', promotedAt: expect.any(Number), canPromote: false });
    const { near: _near, ...land } = place, now = placesOf([id]).get(id)!;
    expect(now).toEqual({ ...land, camp: true });
    expect(personIn(now, 0)).toBe(personIn(place, 0));
    expect(promote(id)).toEqual({ status: 'unchanged', character });
  });

  it('changes nothing about a project that was always one', () => {
    const id = conversation({ coordinator: true }), place = placesOf([id]).get(id)!;
    expect(promote(id)).toMatchObject({ status: 'unchanged', character: { role: 'coordinator', origin: 'founded', promotedAt: null } });
    expect(placesOf([id]).get(id)).toEqual(place);
    expect(place).not.toHaveProperty('camp');
    // What is painted is kept by this, so it has to be what it was.
    expect(keyOf(place)).toBe(JSON.stringify([place.country, place.dweller, place.crew, undefined]));
  });

  it('refuses a session that works for another, one that can only be read and one that isn’t there', async () => {
    const worker = conversation({ pickedUpFrom: conversation({ coordinator: true }) }), imported = conversation();
    await SessionInfoService.getInstance().updateSessionInfo(imported, { imported_at: new Date().toISOString() });
    expect([worker, imported, 'conv-nowhere'].map((id) => promote(id))).toMatchObject([
      { status: 'refused', code: 'works-for-another' }, { status: 'refused', code: 'read-only' }, { status: 'refused', code: 'not-found' },
    ]);
    expect(ConversationService.getInstance().getConversation(worker)!.coordinator).toBe(false);
    expect(characterOf(worker)).toBeNull();
    expect(characterOf(imported)!.canPromote).toBe(false);
  });

  it('gives the coordinator’s preamble to the next message, once, and starts an older process again', () => {
    const id = conversation();
    clock = Date.now() - 1_000;
    log(id, 'run:start', {}); says(id, 'Try the lighthouse'); ends(id);
    expect(buildCoordinatorRestore(id)).toBe('');
    expect(startedBeforePromotion(id)).toBe(false);
    promote(id);
    const block = buildCoordinatorRestore(id);
    expect(block.startsWith(SERVER_NOTE_PREFIX)).toBe(true);
    expect(block).toContain('You are `front`:');
    expect(stripPreamble(stripContextRestore(`${block}Who should we send?`))).toBe('Who should we send?');
    expect(startedBeforePromotion(id)).toBe(true);
    clock = Date.now() + 1_000;
    log(id, 'run:start', {}); says(id, 'Who should we send?');
    expect(buildCoordinatorRestore(id)).toBe('');
    expect(startedBeforePromotion(id)).toBe(false);
  });
});

describe('characterOf', () => {
  it('gives everybody a habit to keep, and the next few people different ones', () => {
    const ids = HABITS.map((_, i) => conversation({ coordinator: i % 2 === 0 })), habits = ids.map((id) => characterOf(id)!.habit);
    expect(new Set(habits).size).toBe(HABITS.length);
    expect(ids.map((id) => characterOf(id)!.habit)).toEqual(habits);
  });

  it('has nothing to keep from talk, a failed change, a stopped turn or one nobody has answered yet', () => {
    const id = conversation();
    says(id, 'Hello'); ends(id);
    says(id, 'Try it'); edits(id, { fails: true }); ends(id);
    says(id, 'Again'); edits(id); log(id, 'stop:requested', {}); ends(id);
    const asked = says(id, 'Once more'); edits(id); ends(id);
    expect(characterOf(id)!.keepsake).toBeNull();
    says(id, 'Now the harbour');
    expect(characterOf(id)!.keepsake).toMatchObject({ because: 'made', seq: asked });
  });

  it.each([
    "git log --grep='first commit'", 'git commit --dry-run', 'git show HEAD # the last commit', "git commit -m 'Red stripe'", 'cat > map.svg',
  ])('doesn’t guess from a shell command that something was made: %s', (command) => {
    const id = conversation();
    says(id, 'Look into it');
    log(id, 'content', { blocks: [{ type: 'tool_use', id: 'shell', name: 'Bash', input: { command } }] });
    log(id, 'result', { blocks: [{ type: 'tool_result', tool_use_id: 'shell', content: 'done' }] });
    ends(id); says(id, 'Thanks'); ends(id);
    expect(characterOf(id)!.keepsake).toBeNull();
    const asked = says(id, 'Now draw it'); edits(id); ends(id); says(id, 'Good');
    expect(characterOf(id)!.keepsake).toMatchObject({ because: 'made', seq: asked });
  });

  it('finds it whenever it looks, part of the way through a turn included', () => {
    const id = conversation(), asked = says(id, 'Draw the harbour'), looks: unknown[] = [];
    const look = (): void => { looks.push(characterOf(id)!.keepsake?.seq ?? null); };
    look(); edits(id); look(); ends(id); look(); says(id, 'Good'); look();
    says(id, 'Another'); edits(id); ends(id); says(id, 'And more'); look();
    expect(looks).toEqual([null, null, null, asked, asked]);
  });

  it('takes the message that settled something in a project, and not the coordinator’s own decisions or what it opened with', () => {
    const id = conversation({ coordinator: true });
    says(id, 'Make a map on blue paper'); log(id, 'project:noted', { kind: 'decision', text: 'Blue paper', by: 'user' }); ends(id);
    says(id, 'How should it fold?'); log(id, 'project:noted', { kind: 'decision', text: 'Fold it twice', by: 'coordinator' }); ends(id);
    expect(characterOf(id)!.keepsake).toBeNull();
    const chose = says(id, 'Keep the red stripe'); log(id, 'project:noted', { kind: 'decision', text: 'Red stripe', by: 'user' });
    expect(characterOf(id)!.keepsake).toMatchObject({ because: 'decided', messageId: `h-${chose}` });
  });

  it('takes an answered question once it has been read, and not one taken back', () => {
    const id = conversation();
    const answers = (answer: string, inboxId: string): number => {
      log(id, 'input:queued', { id: inboxId, source: 'decision', text: answer });
      return log(id, 'decision:answered', { id: 'd1', answer, inboxId });
    };
    answers('Blue', 'i1'); log(id, 'input:withdrawn', { ids: ['i1'] });
    const answered = answers('Red', 'i2');
    expect(characterOf(id)!.keepsake).toBeNull();
    log(id, 'input:sent', { text: 'Red' }); log(id, 'input:read', { ids: ['i2'] });
    expect(characterOf(id)!.keepsake).toMatchObject({ because: 'decided', seq: answered });
  });
});
