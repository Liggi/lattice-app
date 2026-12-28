/**
 * What a character's journal says is true, theirs and private to its project,
 * is written once from each report, and stays gone when the user has it gone.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RawEvent } from '../../src/session-history/types.js';

const storedEvents = new Map<string, RawEvent[]>();
vi.mock('../../src/harness/setup.js', () => ({ getHarnessSessionManager: () => ({}) }));
vi.mock('../../src/session-history/repository.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...(await import('./fake-event-reads.js')).fakeEventReads((conversationId) => storedEvents.get(conversationId) ?? []),
}));
vi.mock('../../src/services/search/search-index-service.js', () => ({ messagesBefore: () => new Map() }));

const { DatabaseProvider } = await import('../../src/services/infrastructure/database-provider.js');
const { SessionInfoService } = await import('../../src/services/sessions/session-info-service.js');
const { ConversationService } = await import('../../src/services/sessions/conversation-service.js');
const { ConfigService } = await import('../../src/services/infrastructure/config-service.js');
const { backgroundTextClient } = await import('../../src/services/infrastructure/background-text-client.js');
const { __setGenerationOverridesForTests } = await import('../../src/services/infrastructure/generation-gates.js');
const { bookOf, forget, restore } = await import('../../src/services/sessions/character-book.js');
const { personOf, rename } = await import('../../src/services/sessions/people.js');
const { UNDO_MS, viewerOf } = await import('../../src/services/sessions/knowledge.js');
const { journalOwners, journalUsage, readJournals } = await import('../../src/services/sessions/journal.js');

const db = () => DatabaseProvider.getInstance().getDb();
const START = Date.parse('2026-12-01T09:00:00Z'), MINUTE = 60_000;
let clock = START;
/** Also in the real table, which is where the reports are read. */
function log(id: string, type: string, data: unknown): number {
  const events = storedEvents.get(id) ?? [], seq = events.length + 1;
  clock += MINUTE;
  vi.setSystemTime(clock);
  storedEvents.set(id, [...events, { conversationId: id, sessionId: id, seq, runId: 'run', timestamp: clock, type, data, meta: null } as unknown as RawEvent]);
  db().prepare('INSERT INTO harness_events (session_id, seq, run_id, timestamp, type, data) VALUES (?, ?, ?, ?, ?, ?)').run(id, seq, 'run', clock, type, JSON.stringify(data));
  return seq;
}
const conversation = (options: { coordinator?: boolean; pickedUpFrom?: string } = {}): string => {
  const id = ConversationService.getInstance().createConversation({ workingDirectory: '/tmp', provider: 'claude', providerSessionId: `p-${Math.random()}`, ...options }).conversationId;
  db().prepare(`INSERT OR REPLACE INTO sessions (session_id, created_at, updated_at, version, archived, created_hidden) VALUES (?, '', '', 1, 0, 0)`).run(id);
  return id;
};
let front: string;
function sends(task: string, called: string): { id: string; who: string } {
  const id = conversation({ pickedUpFrom: front }), who = personOf(id)!;
  rename(who, called);
  log(front, 'worker:started', { worker: id, task });
  return { id, who };
}
const reports = (worker: string, text: string): number => log(front, 'worker:reported', { worker, text });
/** Long enough after for the work to count as finished. */
const later = (): void => { clock += 60 * MINUTE; vi.setSystemTime(clock); };

const FOUND = 'The tide table was read in the wrong zone, so every ferry showed an hour late. It is still like that.';
const moment = (over: object = {}) => ({ report: 'R1', quote: 'The tide table was read in the wrong zone', title: 'Late ferries', line: 'Wren found why every ferry showed an hour late.', short: 'Found why ferries showed late', limit: null, picture: null, settled: false, ...over });
const says = (over: object = {}): string => JSON.stringify({ moments: [], after: [], used: [], ...over });
function answers(...texts: (string | Error)[]) {
  const create = vi.fn(async (_request: { messages: { content: unknown }[] }) => {
    const next = texts.shift() ?? says();
    if (next instanceof Error) throw next;
    return { model: 'test', content: [{ type: 'text', text: next }], usage: {} } as never;
  });
  vi.spyOn(backgroundTextClient, 'getClient').mockReturnValue({ messages: { create } } as never);
  return create;
}
const use = (config: object): void => { vi.spyOn(ConfigService, 'getInstance').mockReturnValue({ getConfig: () => config } as never); };
const journal = (who: string, from = front) => bookOf(who, from)?.journal;

beforeEach(async () => {
  storedEvents.clear();
  clock = START;
  vi.useFakeTimers({ toFake: ['Date'], now: START });
  ConversationService.resetInstance();
  DatabaseProvider.resetInstance();
  const sessions = new SessionInfoService(':memory:');
  await sessions.initialize();
  vi.spyOn(SessionInfoService, 'getInstance').mockReturnValue(sessions);
  use({});
  __setGenerationOverridesForTests({ journal: true });
  front = conversation({ coordinator: true });
});
afterEach(() => {
  __setGenerationOverridesForTests(null);
  vi.useRealTimers();
  vi.restoreAllMocks();
  ConversationService.resetInstance();
  DatabaseProvider.resetInstance();
});

describe('what is asked', () => {
  it('is nothing until it is turned on, nor over any route but the one it was agreed for', async () => {
    const create = answers(), { id, who } = sends('Check the ferries', 'Wren Hill');
    reports(id, FOUND);
    later();
    __setGenerationOverridesForTests({ journal: false });
    await readJournals();
    __setGenerationOverridesForTests({ journal: true });
    use({ backgroundInference: { provider: 'chatgpt-plan', model: 'gpt' } });
    await readJournals();
    expect(create).not.toHaveBeenCalled();
    expect(journal(who)).toBeNull();
  });

  it('is asked once the work has gone quiet, once for each report, and again after something new', async () => {
    const create = answers(says({ moments: [moment()] })), { id, who } = sends('Check the ferries', 'Wren Hill');
    reports(id, FOUND);
    await readJournals();
    expect(create).not.toHaveBeenCalled();
    later();
    await readJournals();
    await readJournals();
    expect(create).toHaveBeenCalledTimes(1);
    const [before] = journal(who)!.entries;
    reports(id, 'The harbour table has the same fault.');
    later();
    await readJournals();
    expect(create).toHaveBeenCalledTimes(2);
    expect(journal(who)!.entries).toEqual([before]);
  });

  it('is asked again when the service was away, and twice at most when the answer can’t be used', async () => {
    const create = answers(Object.assign(new Error('busy'), { status: 529 }), 'no', 'no'), { id, who } = sends('Check the ferries', 'Wren Hill');
    reports(id, FOUND);
    later();
    for (let i = 0; i < 5; i++) await readJournals();
    expect(create).toHaveBeenCalledTimes(3);
    expect(journal(who)).toBeNull();
  });
});

describe('what is kept', () => {
  it('has its passage in the report and its names and numbers in the sources, and doesn’t say anybody got better', async () => {
    answers(says({ moments: [
      moment({ quote: 'The tide table was fine' }), moment({ line: 'Wren found 14 late ferries.' }), moment({ line: 'Wren learned why ferries showed late.' }), moment({ line: 'Wren told Orla why ferries showed late.' }),
      moment({ line: 'Ferries showed late. Reading the zone wrong was why, Wren found.' }),
    ] }));
    const { id, who } = sends('Check the ferries', 'Wren Hill');
    reports(id, FOUND);
    later();
    await readJournals();
    expect(journal(who)!.entries.map(({ line }) => line)).toEqual(['Ferries showed late. Reading the zone wrong was why, Wren found.']);
  });

  it('gives whoever carried it on the credit for that, only where words tie the two, and drops the limit it did away with', async () => {
    const wren = sends('Check the ferries', 'Wren Hill'), finch = sends('Put the times right', 'Finch Vale');
    reports(wren.id, FOUND);
    const last = reports(finch.id, 'I put the zone right that Wren reported. Ferries now show on time.');
    const after = { of: 'M1', kind: 'followed-up', line: 'Put the zone right.', short: 'Put the zone right', report: 'R1', quote: 'Ferries now show on time.', settled: true, clears: true, mine: 1 };
    answers(says({ moments: [moment({ limit: 'It wasn’t put right.' })] }), says({ moments: [moment({ quote: 'I put the zone right', line: 'Finch put the zone right.' })], after: [{ ...after, tie: { where: 'R1', quote: 'as Wren asked' } }, { ...after, tie: { where: 'R1', quote: 'the zone right that Wren reported' } }] }));
    later();
    await readJournals();
    const [found] = journal(wren.who)!.entries, [fixed] = journal(finch.who)!.entries;
    expect(found).toMatchObject({ settled: true, limit: null, after: [{ kind: 'carried-on', who: { characterId: finch.who }, entryId: fixed.id, quote: { source: { seq: last } } }] });
    expect(fixed).toMatchObject({ line: 'Finch put the zone right.', from: [{ entryId: found.id, who: { characterId: wren.who } }] });
    rename(wren.who, 'Orla Moor');
    expect(journal(wren.who)!.entries[0].line).toBe('Orla found why every ferry showed an hour late.');
  });

  it('is read only in the project it is from', async () => {
    answers(says({ moments: [moment()] }));
    const { id, who } = sends('Check the ferries', 'Wren Hill');
    reports(id, FOUND);
    later();
    await readJournals();
    expect(journal(who)!.entries).toHaveLength(1);
    const elsewhere = conversation({ coordinator: true });
    expect(journal(who, elsewhere) ?? null).toBeNull();
    expect(forget(who, journal(who)!.entries[0].id, elsewhere)).toBe('not-found');
  });
});

it('has what the user forgot gone from every sheet, its words deleted after the undo, and never written again', async () => {
  const { id, who } = sends('Check the ferries', 'Wren Hill');
  reports(id, FOUND);
  later();
  answers(says({ moments: [moment()] }), says({ moments: [moment({ line: 'Wren found the zone was wrong.' })] }));
  await readJournals();
  const [{ id: entry }] = journal(who)!.entries;
  expect(forget(who, entry, front)).toBe('forgotten');
  expect(journal(who)!.entries).toEqual([]);
  expect(restore(who, entry, front)).toBe(true);
  expect(journal(who)!.entries).toHaveLength(1);
  forget(who, entry, front);
  clock += UNDO_MS + 1;
  vi.setSystemTime(clock);
  expect(restore(who, entry, front)).toBe(false);
  expect(db().prepare('SELECT count(*) FROM journal_moments').pluck().get()).toBe(0);
  db().prepare('DELETE FROM journal_read').run();
  await readJournals();
  expect(journal(who)!.entries).toEqual([]);
});

it('lists everybody with something left in their journal in the project, also when they are long gone, and changes nothing about them', async () => {
  const wren = sends('Check the ferries', 'Wren Hill'), finch = sends('Put the times right', 'Finch Vale');
  const owners = (from = front) => journalOwners(viewerOf(from)!).map(({ who, entries }) => [who.name, entries.length]);
  reports(wren.id, FOUND);
  reports(finch.id, FOUND);
  answers(says({ moments: [moment()] }), says({ moments: [moment({ line: 'Finch found why every ferry showed an hour late.' })] }));
  later();
  await readJournals();
  db().prepare('UPDATE sessions SET archived = 1 WHERE session_id = ?').run(wren.id);
  // The scene has already drawn whoever is in front.
  personOf(front);
  const kept = () => [db().prepare('SELECT * FROM character_people ORDER BY character_id').all(), db().prepare('SELECT session_id, archived FROM sessions ORDER BY session_id').all()], before = kept();
  expect(owners()).toEqual([['Finch Vale', 1], ['Wren Hill', 1]]);
  expect(owners(wren.id)).toEqual(owners());
  // Their page draws the one the list does, and settles nothing for the scene.
  expect(bookOf(wren.who, front)!.look).toBe(journalOwners(viewerOf(front)!)[1].who.look);
  expect(kept()).toEqual(before);
  expect(owners(conversation({ coordinator: true }))).toEqual([]);
  expect(journalOwners({ ...viewerOf(front)!, hidden: true })).toEqual([]);
  const [{ id: entry }] = journal(wren.who)!.entries;
  forget(wren.who, entry, front);
  expect(owners()).toEqual([['Finch Vale', 1]]);
  restore(wren.who, entry, front);
  expect(owners()).toHaveLength(2);
});

it('says somebody keeps doing something only on three separate pieces of work, and looks again only after as many more', async () => {
  const { id, who } = sends('Check the ferries', 'Wren Hill');
  const on = (n: number) => Array.from({ length: n }, (_, i) => ({ report: `R${i + 1}`, piece: i + 1, quote: `I timed route ${i + 1} by hand first`, did: `Timed route ${i + 1} by hand.` }));
  const habit = (word: string, n: number) => ({ word, mark: null, because: 'Times a route by hand before changing it', on: on(n) });
  const create = answers(says(), says(), says(), JSON.stringify({ habits: [habit('Eager', 2), { ...habit('Steady', 3), on: on(3).map((each) => ({ ...each, piece: 1 })) }, habit('Unhurried', 3)] }));
  for (let i = 1; i <= 4; i++) {
    if (i > 1) log(front, 'worker:reassigned', { worker: id, task: `Route ${i}` });
    reports(id, `I timed route ${i} by hand first. The change is in.`);
    later();
    await readJournals();
    if (i === 3) {
      // Only the entries are written until this is turned on by itself.
      expect(create).toHaveBeenCalledTimes(3);
      __setGenerationOverridesForTests({ journal: true, journalHabits: true });
      await readJournals();
    }
    expect(journal(who)!.habits.map(({ word }) => word)).toEqual(i < 3 ? [] : ['Unhurried']);
  }
  expect(create).toHaveBeenCalledTimes(5);
});

it('waits when the day’s limit is near, and reads the rest the next day', async () => {
  const create = answers(says({ moments: [moment()] })), { id, who } = sends('Check the ferries', 'Wren Hill');
  reports(id, FOUND);
  later();
  const spent = db().prepare(`INSERT INTO journal_calls (day, at, what, model, held_usd, usd) VALUES ('2026-12-01', 0, 'moments', 'm', 0, 19.99)`);
  spent.run();
  await readJournals();
  expect(create).not.toHaveBeenCalled();
  expect(journalUsage()).toMatchObject({ enabled: true, usd: 19.99, limitUsd: 20, paused: { reason: 'limit' }, waiting: 1 });
  clock += 24 * 60 * MINUTE;
  vi.setSystemTime(clock);
  expect(journalUsage()).toMatchObject({ usd: 0, paused: null });
  await readJournals();
  expect(create).toHaveBeenCalledTimes(1);
  expect(create.mock.calls[0]).toEqual([expect.anything(), { maxRetries: 0 }]);
  expect(journal(who)!.entries).toHaveLength(1);
  expect(journalUsage()).toMatchObject({ paused: null, waiting: 0 });
});
