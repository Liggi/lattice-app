/**
 * A project is known in the harbour and on the Moon by its animal, its land
 * and its crew, so these have to be the same wherever and whenever it is
 * opened, and different from those of the projects used around the same time.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Logger } from '../../src/services/infrastructure/logger.js';
import { runSessionInfoSchemaBootstrap } from '../../src/services/sessions/session-info-migrations.js';
import type { RawEvent } from '../../src/session-history/types.js';
import { ownPlace, placeFor, workersPlace, type Given } from '../../src/utils/project-places.js';
import { PLACES } from '../../src/utils/worker-stations.js';

const storedEvents = new Map<string, RawEvent[]>();
vi.mock('../../src/harness/setup.js', () => ({ getHarnessSessionManager: () => ({}) }));
vi.mock('../../src/harness/harness-custom-events.js', () => ({
  appendCustomHarnessEvent: (_manager: unknown, sessionId: string, type: string, data: unknown) => {
    const events = storedEvents.get(sessionId) ?? [], event = { conversationId: sessionId, sessionId, seq: events.length + 1, runId: 'run', timestamp: events.length + 1, type, data, meta: null } as unknown as RawEvent;
    storedEvents.set(sessionId, [...events, event]);
    return event;
  },
}));
vi.mock('../../src/session-history/repository.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...(await import('./fake-event-reads.js')).fakeEventReads((conversationId) => storedEvents.get(conversationId) ?? []),
}));

const { DatabaseProvider } = await import('../../src/services/infrastructure/database-provider.js');
const { SessionInfoService } = await import('../../src/services/sessions/session-info-service.js');
const { ConversationService } = await import('../../src/services/sessions/conversation-service.js');
const { appendWorkerEvent, readWorkerStates } = await import('../../src/services/sessions/worker-events.js');
const { placeInScenes } = await import('../../src/services/sessions/worker-stations.js');
const { placesOf } = await import('../../src/services/sessions/project-places.js');

/** What each of so many projects is given, the first of them first. */
const inTurn = (count: number): Given[] => { const given: Given[] = []; for (let i = 0; i < count; i++) given.unshift(placeFor(given)); return given.reverse(); };

describe('placeFor', () => {
  it('gives the first six their own animal, each in the land it is at home in', () => {
    expect(inTurn(6).map(({ dweller, country }) => `${dweller} ${country}`)).toEqual(['fox maple', 'owl snow', 'whale rain', 'tortoise meadow', 'octopus lantern', 'crane dawn']);
  });

  it('keeps projects used around the same time apart', () => {
    const all = inTurn(80), alike = (length: number, of: (place: Given) => unknown): number[] => all.flatMap((_, i) => (i + length <= all.length && new Set(all.slice(i, i + length).map(of)).size < length ? [i] : []));
    expect(alike(6, (place) => place.dweller), 'six in a row with an animal twice').toEqual([]);
    expect(alike(13, (place) => place.crew), 'thirteen in a row with a crew twice').toEqual([]);
    expect(alike(24, (place) => `${place.dweller} ${place.country}`), 'twenty-four in a row with a place twice').toEqual([]);
  });
});

describe('workersPlace', () => {
  it('is a corner of the project’s place that no other worker in it has', () => {
    const project = inTurn(1)[0], corners = PLACES.map((look) => workersPlace(project, look, look));
    for (const corner of corners) expect(corner).toMatchObject(project);
    expect(new Set(corners.map(({ near }) => `${near!.view} ${near!.kit}`)).size).toBe(PLACES.length);
  });
});

function conversation(options: { coordinator?: boolean; pickedUpFrom?: string } = {}): string {
  const { conversationId } = ConversationService.getInstance().createConversation({ workingDirectory: '/tmp', provider: 'claude', providerSessionId: `p-${Math.random()}`, ...options });
  if (options.pickedUpFrom) appendWorkerEvent(options.pickedUpFrom, 'worker:started', { worker: conversationId, provider: 'claude', model: null, task: 'Draw the map' });
  return conversationId;
}
/** Sets when a conversation was last used, in days before now. */
const lastUsed = (id: string, days: number): void => {
  DatabaseProvider.getInstance().getDb().prepare('UPDATE conversations SET updated_at = ? WHERE conversation_id = ?').run(new Date(Date.now() - days * 86_400_000).toISOString(), id);
};
const placeOf = (id: string) => placesOf([id], { seat: true }).get(id)!;

describe('placesOf', () => {
  beforeEach(async () => {
    storedEvents.clear();
    ConversationService.resetInstance();
    DatabaseProvider.resetInstance();
    await new SessionInfoService(':memory:').initialize();
  });
  afterEach(() => {
    ConversationService.resetInstance();
    DatabaseProvider.resetInstance();
  });

  it('gives the projects there already are places in the order they were last used', () => {
    const projects = Array.from({ length: 9 }, (_, i) => { const id = conversation({ coordinator: true }); lastUsed(id, (i * 4) % 9); return id; });
    const places = placesOf(projects), latest = [...projects].sort((a, b) => (projects.indexOf(a) * 4) % 9 - (projects.indexOf(b) * 4) % 9);
    expect(latest.map((id) => places.get(id))).toEqual(inTurn(9));
  });

  it('never changes a project’s place, whatever comes after it and whichever is used', () => {
    const first = conversation({ coordinator: true }), before = placeOf(first);
    const later = Array.from({ length: 30 }, () => conversation({ coordinator: true })).map((id) => [id, placeOf(id)] as const);
    lastUsed(first, 40);
    expect(placeOf(first)).toEqual(before);
    const again = placesOf(later.map(([id]) => id));
    for (const [id, place] of later) expect(again.get(id)).toEqual(place);
  });

  it('tells apart projects that start in the same second', () => {
    const together = Array.from({ length: 6 }, () => placeOf(conversation({ coordinator: true })));
    expect(new Set(together.map(({ dweller }) => dweller)).size).toBe(6);
  });

  it('has a worker in its project’s place, looking as it does there', () => {
    const project = conversation({ coordinator: true }), workers = [1, 2, 3].map(() => conversation({ pickedUpFrom: project }));
    // Nothing is known of a worker before its project has been opened, unless it is opened itself.
    expect(placesOf(workers).size).toBe(0);
    const opened = placeOf(workers[1]);
    const cards = readWorkerStates(project).map((state) => ({ ...state, archived: false })) as unknown as Parameters<typeof placeInScenes>[1];
    const there = placeInScenes(project, cards);
    for (const worker of workers) expect(placeOf(worker)).toEqual(workersPlace(placeOf(project), there.get(worker)!.look, there.get(worker)!.place));
    expect(placeOf(workers[1])).toEqual(opened);
    expect(new Set(workers.map((worker) => placeOf(worker).near!.look)).size).toBe(3);
  });

  it('leaves everything else working when places can’t be kept or read', () => {
    const id = conversation({ coordinator: true }), db = DatabaseProvider.getInstance().getDb();
    // With its name taken, the table can't be made.
    db.exec('DROP TABLE project_places; CREATE INDEX project_places ON conversations(updated_at)');
    const logger = { info: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() } as unknown as Logger;
    runSessionInfoSchemaBootstrap(db, logger);
    expect(logger.warn).toHaveBeenCalledWith('Could not make the table of project places', expect.anything());
    expect(placesOf([id], { seat: true }).size).toBe(0);
  });

  it('keeps the animal, the land and the face of a conversation that starts to send out workers', () => {
    const id = conversation(), { near, ...alone } = placeOf(id);
    expect(near).toEqual(ownPlace(alone).near);
    conversation({ pickedUpFrom: id });
    expect(placeOf(id)).toEqual(alone);
  });
});
