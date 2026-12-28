/**
 * A person outlasts their conversations, and takes with them only what may be
 * read where they are: across visits, promotion, projects and checkouts, and
 * after the user has put something right or had it forgotten.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RawEvent } from '../../src/session-history/types.js';
import type { Lesson } from '../../src/types/character.js';
import { CAST, drawnAs } from '../../src/utils/cast.js';
import { personIn } from '../../src/utils/project-places.js';

const storedEvents = new Map<string, RawEvent[]>();
vi.mock('../../src/harness/setup.js', () => ({ getHarnessSessionManager: () => ({}) }));
vi.mock('../../src/session-history/repository.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...(await import('./fake-event-reads.js')).fakeEventReads((conversationId) => storedEvents.get(conversationId) ?? []),
}));
/** The index the chat's messages are found in is a file of its own, which has tests of its own. */
vi.mock('../../src/services/search/search-index-service.js', () => ({
  messagesBefore: (id: string, seqs: number[]) => new Map(seqs.flatMap((seq) => { const before = (storedEvents.get(id) ?? []).filter((event) => event.type === 'input:sent' && event.seq <= seq).pop(); return before ? [[seq, `h-${before.seq}`]] : []; })),
}));

const { DatabaseProvider } = await import('../../src/services/infrastructure/database-provider.js');
const { SessionInfoService } = await import('../../src/services/sessions/session-info-service.js');
const { ConversationService } = await import('../../src/services/sessions/conversation-service.js');
const { assignPerson, personOf, sittingsOf } = await import('../../src/services/sessions/people.js');
const { candidates, correct, itemsFor, learn, material, recordUse, reinforce, retire, sweep, UNDO_MS } = await import('../../src/services/sessions/knowledge.js');
const { PAGE } = await import('../../src/services/sessions/experience.js');
const { noteWork, readNow, settle } = await import('../../src/services/sessions/ways-of-working.js');
const { clearFoldCache } = await import('../../src/services/sessions/fold-cache.js');
const { bookOf, forget, learnedBy, peopleHere, restore } = await import('../../src/services/sessions/character-book.js');
const { placesOf } = await import('../../src/services/sessions/project-places.js');
const { getWorkerActivityService } = await import('../../src/services/sessions/worker-activity.js');
const { promote } = await import('../../src/services/sessions/promotion.js');
const { placeInScenes } = await import('../../src/services/sessions/worker-stations.js');

const { createCharacterRoutes } = await import('../../src/routes/characters.routes.js');

const db = () => DatabaseProvider.getInstance().getDb();
/** Also in the real table, which some of the reads go to directly. */
function log(id: string, type: string, data: unknown): number {
  const events = storedEvents.get(id) ?? [], seq = events.length + 1;
  storedEvents.set(id, [...events, { conversationId: id, sessionId: id, seq, runId: 'run', timestamp: Date.now(), type, data, meta: null } as unknown as RawEvent]);
  db().prepare('INSERT INTO harness_events (session_id, seq, run_id, timestamp, type, data) VALUES (?, ?, ?, ?, ?, ?)').run(id, seq, 'run', Date.now(), type, JSON.stringify(data));
  return seq;
}
const says = (id: string, text: string): number => log(id, 'input:sent', { text });
const ends = (id: string): number => log(id, 'turn:end', {});
const now = (id: string): number => storedEvents.get(id)?.length ?? 0;

let root: string, main: string, other: string;
const git = (...args: string[]): void => { execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', ...args], { cwd: main, stdio: 'ignore' }); };
function conversation({ archived = false, ...options }: { coordinator?: boolean; pickedUpFrom?: string; archived?: boolean; workingDirectory?: string } = {}): string {
  const id = ConversationService.getInstance().createConversation({ workingDirectory: main, provider: 'claude', providerSessionId: `p-${Math.random()}`, ...options, archived }).conversationId;
  db().prepare(`INSERT OR REPLACE INTO sessions (session_id, created_at, updated_at, version, archived, created_hidden) VALUES (?, '', '', 1, ?, ?)`).run(id, archived ? 1 : 0, archived ? 1 : 0);
  return id;
}
const putAway = (id: string): void => { db().prepare('UPDATE sessions SET archived = 1 WHERE session_id = ?').run(id); };
const worker = (project: string, options: { workingDirectory?: string } = {}): string => conversation({ pickedUpFrom: project, ...options });
/** Learned from a message of the user's in that conversation. */
const taught = (id: string, lesson: Omit<Lesson, 'source'>, words = 'What the user said') => learn(id, { ...lesson, source: { seq: says(id, words), byUser: true } });
const kept = (id: string, lesson: Omit<Lesson, 'source'>) => {
  // One to be shared is in the user's words, and holds from then on.
  const quoted = lesson.kind === 'preference' ? { said: lesson.text, lasting: true, ...lesson } : lesson;
  const result = taught(id, quoted, lesson.kind === 'preference' ? `Nice. ${quoted.said}.` : undefined);
  if (result.status === 'refused') throw new Error(result.reason);
  return result.item;
};
const texts = (character: string, viewer: string): string[] => itemsFor(character, viewer, { limit: 100 }).map((item) => item.text);

beforeEach(async () => {
  storedEvents.clear();
  clearFoldCache();
  root = mkdtempSync(join(tmpdir(), 'people-'));
  vi.stubEnv('LATTICE_CONFIG_DIR', join(root, 'config'));
  main = join(root, 'harbour'); other = join(root, 'harbour-feature');
  mkdirSync(main);
  writeFileSync(join(main, 'motion.md'), 'Ease out');
  git('init', '-q'); git('add', '.'); git('commit', '-qm', 'one'); git('worktree', 'add', '-q', other);
  ConversationService.resetInstance();
  DatabaseProvider.resetInstance();
  const sessions = new SessionInfoService(':memory:');
  await sessions.initialize();
  vi.spyOn(SessionInfoService, 'getInstance').mockReturnValue(sessions);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  ConversationService.resetInstance();
  DatabaseProvider.resetInstance();
  rmSync(root, { recursive: true, force: true });
});

describe('who somebody is', () => {
  it('is the same through a promotion, and keeps the habit a conversation had before people were kept', () => {
    const id = conversation();
    db().prepare(`INSERT INTO characters (conversation_id, habit, read_to) VALUES (?, 'juggle', 0)`).run(id);
    const who = personOf(id)!, check = kept(id, { kind: 'preference', text: 'Look at it on a phone' });
    promote(id);
    expect(personOf(id)).toBe(who);
    expect(bookOf(who, id)).toMatchObject({ habit: 'juggle', experience: { entries: [{ conversationId: id, role: 'coordinator', promotedAt: expect.any(Number) }] }, learned: { entries: [{ id: check.id }] } });
  });

  it('comes back in a new session with the same face and habit, and says it is a new session', () => {
    const project = conversation({ coordinator: true }), first = worker(project), who = personOf(first)!;
    placesOf([project]);
    const before = peopleHere(project, [first])[first];
    expect(before.returned).toBeNull();
    putAway(first);
    const crowd = [worker(project), worker(project)], second = worker(project);
    expect(assignPerson(second, who, { returnedBecause: [] })).toEqual({ ok: true, characterId: who });
    const stations = placeInScenes(project, [...crowd, second].map((id) => ({ worker: id, startedAt: Date.now(), since: Date.now(), phase: 'working' })) as never);
    const after = peopleHere(project, [...crowd, second]);
    expect(after[second]).toMatchObject({ characterId: who, look: before.look, habit: before.habit, returned: { sameSession: false, together: true, withNothing: true } });
    expect(personIn(placesOf([project]).get(project)!, stations.get(second)!.look)).toBe(before.look);
    expect(new Set(Object.values(after).map((person) => person.look)).size).toBe(4);
    expect(sittingsOf(who)).toEqual([second, first]);
  });

  it('has the same face leading a project of their own as they had working for another', () => {
    const project = conversation({ coordinator: true }), first = worker(project), { look, characterId } = peopleHere(project, [first])[first];
    putAway(first);
    const own = conversation({ coordinator: true });
    assignPerson(own, characterId);
    expect(personIn(placesOf([own]).get(own)!, 0)).toBe(look);
    expect(peopleHere(own, [])[own]).toMatchObject({ look, returned: { sameSession: false, together: false } });
  });

  it('gives everybody new a face of their own, beside one an older version can draw, and leaves whoever had one', () => {
    const project = conversation({ coordinator: true }), old = worker(project), first = Array.from({ length: 5 }, () => worker(project));
    // Seen while there were only the thirteen.
    db().prepare('UPDATE character_people SET look = 7 WHERE character_id = ?').run(personOf(old)!);
    const before = peopleHere(project, [old, ...first]);
    expect(before[old]).toMatchObject({ look: 7 });
    expect(before[old].figure).toBeUndefined();
    const later = conversation({ coordinator: true }), rest = Array.from({ length: CAST - 8 }, () => worker(later)), after = peopleHere(later, rest);
    const everybody = [...Object.values(before), ...Object.values(after)];
    expect(everybody).toHaveLength(CAST);
    expect(new Set(everybody.map(drawnAs)).size).toBe(CAST);
    for (const { look } of everybody) { expect(look).toBeGreaterThanOrEqual(0); expect(look).toBeLessThan(13); }
    // Everybody has been given to somebody: the next has a face from outside their project.
    const next = worker(project), given = peopleHere(project, [old, ...first, next]);
    expect(Object.values(before).map(drawnAs)).not.toContain(drawnAs(given[next]));
    expect(Object.fromEntries(Object.entries(given).filter(([id]) => id !== next))).toEqual(before);
  });

  it('has the same face through a promotion, away and back, and leading a project of their own', () => {
    const solo = conversation(), who = personOf(solo)!, { figure } = peopleHere(solo, [])[solo];
    expect(figure).toBeDefined();
    promote(solo);
    expect(peopleHere(solo, [worker(solo)])[solo].figure).toBe(figure);
    putAway(solo);
    const project = conversation({ coordinator: true }), again = worker(project);
    assignPerson(again, who);
    expect(peopleHere(project, [again])[again].figure).toBe(figure);
    putAway(again);
    const own = conversation({ coordinator: true });
    assignPerson(own, who);
    expect(peopleHere(own, [])[own].figure).toBe(figure);
    expect(bookOf(who, own)!.figure).toBe(figure);
  });

  it('says when it is the same session picked up again', () => {
    const project = conversation({ coordinator: true }), id = worker(project);
    peopleHere(project, [id]);
    putAway(id);
    db().prepare('UPDATE sessions SET archived = 0 WHERE session_id = ?').run(id);
    expect(peopleHere(project, [id])[id].returned).toMatchObject({ sameSession: true, together: true });
  });

  it('is in one place at a time, and a conversation keeps whoever it has', () => {
    const project = conversation({ coordinator: true }), first = worker(project), who = personOf(first)!, a = worker(project), b = worker(project);
    expect(assignPerson(a, who)).toEqual({ ok: false, code: 'busy' });
    putAway(first);
    expect(assignPerson(a, who).ok).toBe(true);
    expect(assignPerson(b, who)).toEqual({ ok: false, code: 'busy' });
    expect(assignPerson(a, 'new')).toEqual({ ok: false, code: 'already-somebody' });
    expect(assignPerson(b, 'char-nobody')).toEqual({ ok: false, code: 'not-found' });
  });

  it('is free once their solo session is asleep, and not while a worker’s is still out', () => {
    const solo = conversation(), project = conversation({ coordinator: true }), theirs = worker(project);
    says(solo, 'Draw it'); says(theirs, 'Draw it');
    const people = [personOf(solo)!, personOf(theirs)!], next = conversation();
    expect(people.map((who) => assignPerson(next, who).ok)).toEqual([false, false]);
    db().prepare('UPDATE harness_events SET timestamp = timestamp - 4 * 3600000').run();
    expect(assignPerson(next, people[1])).toEqual({ ok: false, code: 'busy' });
    expect(assignPerson(next, people[0]).ok).toBe(true);
  });
});

describe('learning', () => {
  it('learns once from the same evidence, whoever repeats it, and is established by the user asking again', () => {
    const id = conversation(), seq = says(id, 'Check it on a phone'), lesson: Lesson = { kind: 'preference', text: 'Look at it on a phone', source: { seq, byUser: true } };
    const first = learn(id, lesson), again = learn(id, { ...lesson, text: 'look at it on a phone.' });
    expect([first.status, again.status]).toEqual(['learned', 'known']);
    expect(itemsFor(personOf(id)!, id, { limit: 9 })).toMatchObject([{ established: false, sources: [{ seq, messageId: `h-${seq}`, byUser: true }] }]);
    const item = (first as { item: { id: string } }).item.id, second = says(id, 'You forgot the phone');
    reinforce(item, id, { seq: second, byUser: true }); reinforce(item, id, { seq: second, byUser: true });
    expect(itemsFor(personOf(id)!, id, { limit: 9 })).toMatchObject([{ established: true, sources: [{ seq }, { seq: second }] }]);
  });

  it('checks who said it, and that it was said here', () => {
    const project = conversation({ coordinator: true }), id = worker(project), brief = says(id, 'Your brief'), elsewhere = conversation();
    const said = says(project, 'Hello. Check it all on a phone'), stranger = says(elsewhere, 'Something private');
    log(id, 'input:queued', { id: 'i', source: 'agent', text: 'From front' });
    const from = (source: Lesson['source']) => learn(id, { kind: 'preference', text: source.conversationId === project ? 'Check it all on a phone' : `Check ${source.seq} on a phone`, said: 'Check it all on a phone', lasting: true, scope: 'repo', source });
    expect(from({ seq: brief, byUser: true })).toMatchObject({ item: { scope: 'project', said: null, lasting: false, sources: [{ byUser: false }] } });
    expect(from({ seq: 2, byUser: true })).toMatchObject({ item: { scope: 'project', said: null, lasting: false, sources: [{ byUser: false }] } });
    expect(from({ seq: said, byUser: true, conversationId: project })).toMatchObject({ item: { scope: 'repo', sources: [{ conversationId: project, byUser: true }] } });
    expect(from({ seq: stranger, byUser: true, conversationId: elsewhere })).toMatchObject({ status: 'refused', code: 'not-found' });
    expect(from({ seq: 99, byUser: true })).toMatchObject({ status: 'refused', code: 'not-found' });
  });

  it.each([
    [{ text: `It is sk-ant-${'a1B2'.repeat(8)}` }], [{ text: 'Log in', because: 'password: hunter2hunter2' }],
    [{ text: 'Settings', reference: { path: '.env.local' } }], [{ text: 'Host', reference: { path: '~/.ssh/config' } }],
  ])('keeps no secrets: %j', (lesson) => {
    writeFileSync(join(main, '.env.local'), 'A=1');
    expect(taught(conversation(), { kind: 'reference', reference: { path: 'motion.md' }, ...lesson })).toMatchObject({ status: 'refused', code: 'secret' });
  });
});

describe('what a reference is now', () => {
  it('says when it has changed or gone, and is current again once it has been opened', () => {
    const id = conversation(), who = personOf(id)!, item = kept(id, { kind: 'reference', text: 'How we move things', reference: { path: 'motion.md' } });
    const state = () => itemsFor(who, id, { limit: 1 })[0].state;
    expect(state()).toBe('current');
    writeFileSync(join(main, 'motion.md'), 'Ease in and out');
    expect(state()).toBe('changed');
    expect(material(item.id, id)).toMatchObject({ state: 'changed', text: 'Ease in and out' });
    expect(peopleHere(id, [])[id]).toMatchObject({ traits: [], used: null });
    recordUse(item.id, id, now(id), 'offered');
    expect(peopleHere(id, [])[id].used).toBeNull();
    ends(id); says(id, 'And now?');
    recordUse(item.id, id, now(id), 'opened');
    expect(state()).toBe('current');
    expect(peopleHere(id, [])[id]).toMatchObject({ traits: [], used: { kind: 'sketchbook', state: 'current' } });
    rmSync(join(main, 'motion.md'));
    expect(state()).toBe('missing');
    expect(material(item.id, id)).toEqual({ state: 'missing', reference: expect.objectContaining({ title: 'motion.md' }), modifiedAt: null });
  });

  it('follows the file from a checkout that has gone to the one being worked in', () => {
    const project = conversation({ coordinator: true }), id = worker(project, { workingDirectory: other });
    kept(id, { kind: 'reference', text: 'How we move things', reference: { path: 'motion.md' } });
    rmSync(other, { recursive: true });
    expect(itemsFor(personOf(id)!, project, { limit: 1 })).toMatchObject([{ state: 'current', reference: { path: expect.stringMatching(/harbour\/motion\.md$/) } }]);
  });

  it('doesn’t let a conclusion stand on a file that has changed until it is found true again', () => {
    const id = conversation(), item = kept(id, { kind: 'ruled-out', scope: 'repo', text: 'The easing curve isn’t what makes it jump', reference: { path: 'motion.md' } });
    putAway(id);
    const next = conversation(), fits = () => candidates(next, { about: 'Why does the easing jump?' }).length;
    expect([item.scope, fits()]).toEqual(['project', 0]);
    expect([correct(item.id, id, { scope: 'repo' }).ok, fits()]).toEqual([true, 1]);
    writeFileSync(join(main, 'motion.md'), 'Spring');
    for (const change of [{ scope: 'project' }, { scope: 'repo' }, { scope: 'repo', text: item.text }] as const) expect(correct(item.id, id, change)).toMatchObject({ item: { state: 'changed', corrected: false } });
    expect(fits()).toBe(0);
    recordUse(item.id, id, now(id), 'opened');
    expect(fits()).toBe(0);
    expect(reinforce(item.id, id, { seq: says(id, 'Still?'), byUser: true })).toMatchObject({ state: 'current' });
    expect(fits()).toBe(1);
  });

  it('keeps a picture from a temp folder until it is forgotten', () => {
    vi.useFakeTimers({ now: Date.now(), toFake: ['Date'] });
    const shot = join(root, 'shot.png'), id = conversation();
    writeFileSync(shot, 'pixels');
    const item = kept(id, { kind: 'reference', text: 'The one they liked', reference: { path: shot } }), copy = item.reference!.path!;
    rmSync(shot);
    expect([copy.startsWith(join(root, 'config')), existsSync(copy), item.state]).toEqual([true, true, 'current']);
    forget(item.characterId, item.id, id);
    vi.setSystemTime(Date.now() + UNDO_MS);
    sweep();
    expect(existsSync(copy)).toBe(false);
    expect(readdirSync(join(root, 'config', 'character-pictures'))).toEqual([]);
  });
});

describe('who may be told', () => {
  it('keeps a project’s to itself, a repository’s to its checkouts, and tells neither why', () => {
    const project = conversation({ coordinator: true }), id = worker(project), who = personOf(id)!;
    kept(id, { kind: 'finding', text: 'The launch is on Friday', because: 'They said so' });
    kept(id, { kind: 'preference', text: 'Try it on a phone', because: 'It was clipped', scope: 'repo' });
    kept(id, { kind: 'finding', text: 'An opinion with no file', scope: 'repo' });
    kept(id, { kind: 'memory', text: 'We laughed about the heron', scope: 'anywhere', reference: { path: 'motion.md' } });
    expect(texts(who, project)).toHaveLength(4);
    expect(texts(who, worker(project))).toHaveLength(4);
    const sameRepo = conversation({ workingDirectory: other }), away = conversation({ workingDirectory: root });
    expect(itemsFor(who, sameRepo, { limit: 9 })).toMatchObject([{ text: 'Try it on a phone', because: null, sources: [] }]);
    expect(texts(who, away)).toEqual([]);
    expect(bookOf(who, away)).toBeNull();
    expect(bookOf(who, sameRepo)).toMatchObject({ experience: { total: 0, elsewhere: { projects: 1, to: null } }, learned: { total: 1 } });
    expect(JSON.stringify(bookOf(who, sameRepo))).not.toMatch(/Friday|heron|clipped|conv-/);
    expect(candidates(away, { about: 'launch Friday phone heron' })).toEqual([]);
  });

  it.each([
    ['in the user’s very words', 'Always try it on a phone', 'Hm, no. Always try it on a phone!  Then send it', true, true],
    ['over two sentences', 'Try it on a phone. Then cut it', 'Try it on a phone.\nThen cut it.', true, true],
    ['part of a sentence, which can say the opposite', 'try the phone', 'Don’t try the phone', true, false],
    ['a paraphrase', 'Try it on a phone', 'Have a go with your phone', true, false],
    ['words that don’t say what they are about', 'Always do that', 'Always do that', true, false],
    ['a one-off', 'Always try it on a phone', 'Always try it on a phone', false, false],
  ])('lets an agent share only what holds from then on and speaks for itself: %s', (_, said, words, lasting, shared) => {
    const id = conversation(), away = conversation({ workingDirectory: other });
    const learned = taught(id, { kind: 'preference', text: 'Trying the canary page on a phone', said, lasting, scope: 'anywhere' }, words);
    expect(learned).toMatchObject({ status: 'learned', item: { scope: shared ? 'repo' : 'project', othersSee: shared ? 'said' : 'nothing', home: true, text: 'Trying the canary page on a phone' } });
    expect(texts(personOf(id)!, away)).toEqual(shared ? [said] : []);
    expect(JSON.stringify([bookOf(personOf(id)!, away), candidates(away, { about: 'canary page phone' })])).not.toContain('canary');
  });

  it('gives what a note comes to only where the note may be read', () => {
    const id = conversation(), elsewhere = conversation({ workingDirectory: other }), who = personOf(id)!;
    const file = kept(id, { kind: 'reference', scope: 'repo', text: 'How the boats ease in', reference: { path: join(main, 'motion.md') } });
    db().prepare('UPDATE character_items SET gist = ?').run(JSON.stringify({ text: 'Boats ease in', limit: null }));
    expect(itemsFor(who, id, { limit: 1 })[0].gist).toEqual({ text: 'Boats ease in', limit: null });
    expect(itemsFor(who, elsewhere, { limit: 1 })[0]).toMatchObject({ id: file.id, othersSee: 'name', gist: null });
  });

  it('shares a file by its name, and what was written about it only once the user says so', () => {
    const id = conversation(), away = conversation({ workingDirectory: other }), who = personOf(id)!;
    const page = kept(id, { kind: 'reference', text: 'For the secret canary page', scope: 'repo', reference: { path: 'motion.md' } });
    kept(id, { kind: 'finding', text: 'The canary page is late', scope: 'repo', reference: { path: 'motion.md' } });
    expect(texts(who, away)).toEqual(['motion.md']);
    expect(JSON.stringify([bookOf(who, away), candidates(away, { about: 'secret canary motion page' })])).not.toMatch(/secret|late/);
    correct(page.id, id, { scope: 'project' });
    expect(texts(who, away)).toEqual([]);
    expect(correct(page.id, id, { scope: 'repo' })).toMatchObject({ item: { home: true, othersSee: 'words' } });
    expect(texts(who, away)).toEqual(['For the secret canary page']);
    // Being let out once isn't leave for whatever an agent writes there next.
    taught(id, { kind: 'reference', text: 'For the even more secret page', reference: { path: 'motion.md' } });
    expect(texts(who, away)).toEqual(['For the secret canary page']);
  });

  it('lets nobody share words they can’t read, nor anybody by saving what was already chosen', () => {
    const skill = join(root, 'home', '.claude', 'skills', 'design-taste');
    mkdirSync(skill, { recursive: true });
    writeFileSync(join(skill, 'SKILL.md'), 'Quiet colours');
    vi.stubEnv('HOME', join(root, 'home'));
    const a = conversation(), b = conversation({ workingDirectory: other }), row = (id: string) => db().prepare('SELECT * FROM character_items WHERE item_id = ?').get(id);
    for (const [scope, path, name] of [['repo', 'motion.md', 'motion.md'], ['anywhere', join(skill, 'SKILL.md'), 'design-taste']] as const) {
      const item = kept(a, { kind: 'reference', text: 'For the secret canary page', scope, reference: { path } }), before = row(item.id);
      const seen = () => itemsFor(item.characterId, b, { limit: 9, ids: [item.id] });
      expect(item).toMatchObject({ home: true, othersSee: 'name' });
      for (const change of [{ scope: 'project' }, { scope: 'repo' }, { scope: 'anywhere' }, { scope, text: name }, { text: 'Mine now' }] as const) {
        const result = correct(item.id, b, change);
        expect(result.ok).toBe(change.scope === scope && !('text' in change));
        expect(JSON.stringify([result, seen(), bookOf(item.characterId, b)])).not.toContain('secret');
        expect(row(item.id)).toEqual(before);
      }
      correct(item.id, a, { scope });
      expect(seen()).toMatchObject([{ text: name, home: false, othersSee: 'name' }]);
    }
    const [page] = itemsFor(personOf(a)!, a, { limit: 9 }).filter((item) => item.scope === 'repo');
    expect(correct(page.id, a, { scope: 'anywhere' })).toMatchObject({ item: { othersSee: 'words' } });
    expect(texts(personOf(a)!, b)).toContain('For the secret canary page');
    correct(page.id, a, { scope: 'project' });
    expect(correct(page.id, a, { scope: 'project' })).toMatchObject({ item: { othersSee: 'nothing' } });
    expect(texts(personOf(a)!, b)).not.toContain('For the secret canary page');
  });

  it('leaves a file known here only by name for the project it is from to forget', () => {
    const a = conversation(), b = conversation({ workingDirectory: other });
    const page = kept(a, { kind: 'reference', text: 'For the secret canary page', scope: 'repo', reference: { path: 'motion.md' } }), who = page.characterId;
    const check = kept(a, { kind: 'preference', text: 'Try it on a phone', scope: 'repo' }), before = kept(a, { kind: 'preference', text: 'The canary page is late' });
    retire(before.id, a, 'Said better', check.id);
    const stored = () => ['character_items', 'character_item_sources', 'character_forgotten'].map((table) => db().prepare(`SELECT * FROM ${table}`).all()), was = stored();
    expect(forget(who, page.id, b)).toBe('elsewhere');
    expect(retire(page.id, b, 'No use here')).toBe(false);
    expect(stored()).toEqual(was);
    expect(texts(who, a)).toContain('For the secret canary page');
    // Nor does it bring back what was forgotten there.
    expect(forget(who, page.id, a)).toBe('forgotten');
    expect(restore(who, page.id, b)).toBe(false);
    expect(restore(who, page.id, a)).toBe(true);
    // What can be read here can be forgotten here, but not what it took the place of out of sight.
    expect(forget(who, check.id, b)).toBe('elsewhere');
    correct(check.id, a, { scope: 'project' }); correct(check.id, a, { scope: 'repo' });
    expect(forget(who, check.id, b)).toBe('forgotten');
    expect(db().prepare('SELECT forgotten_at FROM character_items WHERE item_id = ?').pluck().get(before.id)).toBeNull();
    correct(page.id, a, { scope: 'project' }); correct(page.id, a, { scope: 'repo' });
    expect(forget(who, page.id, b)).toBe('forgotten');
  });

  it('learns the same words apart, in another repository and in a session made for checking', () => {
    const lesson = { kind: 'preference', text: 'Try it on a phone', said: 'Try it on a phone', lasting: true, scope: 'repo' } as const, first = conversation(), item = kept(first, lesson), who = item.characterId;
    const rows = () => db().prepare(`SELECT i.*, (SELECT COUNT(*) FROM character_item_sources s WHERE s.item_id = i.item_id) AS sources FROM character_items i WHERE item_id = ?`).get(item.id), before = rows();
    const again = (options: Parameters<typeof conversation>[0]) => {
      for (const id of sittingsOf(who)) putAway(id);
      const id = conversation(options);
      expect(assignPerson(id, who).ok).toBe(true);
      return { id, ...taught(id, lesson, lesson.text) } as { id: string; status: string; item: { id: string } };
    };
    const away = join(root, 'elsewhere');
    mkdirSync(away);
    execFileSync('git', ['init', '-q'], { cwd: away });
    for (const options of [{ workingDirectory: away }, { archived: true }]) {
      const { id, status, item: own } = again(options);
      expect([status, own.id === item.id]).toEqual(['learned', false]);
      expect(rows()).toEqual(before);
      forget(who, own.id, id);
      expect(rows()).toEqual(before);
    }
    // Forgetting those didn't bar it here, where it is one thing heard twice.
    expect(again({ workingDirectory: other })).toMatchObject({ status: 'known', item: { id: item.id, established: true } });
  });

  it('takes a retired conclusion up again on new evidence only, and never one retired out of sight', () => {
    const lesson = { kind: 'finding', text: 'The gap is the header' } as const, first = conversation(), item = kept(first, lesson), who = item.characterId;
    retire(item.id, first, 'It was still there');
    expect(learn(first, { ...lesson, source: { seq: item.sources[0].seq, byUser: true } }).status).toBe('known');
    expect(texts(who, first)).toEqual([]);
    putAway(first);
    const second = conversation({ workingDirectory: root });
    assignPerson(second, who);
    expect(taught(second, lesson)).toMatchObject({ status: 'learned' });
    expect(texts(who, first)).toEqual([]);
    expect(taught(first, lesson)).toMatchObject({ status: 'known', item: { id: item.id } });
    expect(texts(who, first)).toEqual([lesson.text]);
  });

  it('tells other projects of the user’s own guidance by its name alone', () => {
    const skill = join(root, 'home', '.claude', 'skills', 'design-taste');
    mkdirSync(skill, { recursive: true });
    writeFileSync(join(skill, 'SKILL.md'), 'Quiet colours');
    vi.stubEnv('HOME', join(root, 'home'));
    expect(homedir()).toBe(join(root, 'home'));
    const id = conversation(), away = conversation({ workingDirectory: root });
    kept(id, { kind: 'reference', text: 'For the secret canary page', scope: 'anywhere', reference: { path: '~/.claude/skills/design-taste/SKILL.md' } });
    kept(id, { kind: 'reference', text: 'Ours', scope: 'anywhere', reference: { path: 'motion.md' } });
    expect(itemsFor(personOf(id)!, away, { limit: 9 })).toMatchObject([{ text: 'design-taste', because: null, state: 'current' }]);
    expect(candidates(away, { about: 'Design a page' })).toMatchObject([{ characterId: personOf(id), items: [{ words: ['design'] }] }]);
  });

  it('keeps a session made for checking apart from real work', () => {
    const test = conversation({ archived: true }), real = conversation(), hidden = conversation({ archived: true });
    kept(test, { kind: 'preference', text: 'Try it on a phone', scope: 'repo' });
    expect(candidates(real, { about: 'phone' })).toEqual([]);
    expect(candidates(hidden, { about: 'phone' })).toHaveLength(1);
  });

  it('leaves what was learned in a project there when a worker moves', () => {
    const from = conversation({ coordinator: true }), to = conversation({ coordinator: true }), id = worker(from);
    kept(id, { kind: 'finding', text: 'The launch is on Friday' });
    db().prepare('UPDATE conversations SET picked_up_from = ? WHERE conversation_id = ?').run(to, id);
    expect([texts(personOf(id)!, id), texts(personOf(id)!, from)]).toEqual([[], ['The launch is on Friday']]);
  });
});

describe('putting right and forgetting', () => {
  it('takes the user’s words over anything the agent does afterwards', () => {
    const id = conversation(), item = kept(id, { kind: 'preference', text: 'Always use blue' });
    expect(correct(item.id, id, { text: 'Use blue for links' })).toMatchObject({ ok: true, item: { corrected: true } });
    expect(taught(id, { kind: 'preference', text: 'Always use blue' })).toMatchObject({ status: 'known', item: { text: 'Use blue for links' } });
    expect(retire(item.id, id, 'I changed my mind')).toBe(false);
    expect(texts(item.characterId, id)).toEqual(['Use blue for links']);
  });

  it('doesn’t learn a forgotten thing again, from the same message or in the same words, from anybody', () => {
    vi.useFakeTimers({ now: Date.now(), toFake: ['Date'] });
    const project = conversation({ coordinator: true }), a = worker(project), b = worker(project), item = kept(a, { kind: 'preference', text: 'Use the word splendid' });
    const [{ seq, conversationId }] = item.sources, again = (text: string) => learn(b, { kind: 'preference', text, source: { seq, conversationId, byUser: true } });
    expect(forget(item.characterId, item.id, project)).toBe('forgotten');
    for (const wait of [0, UNDO_MS]) {
      vi.setSystemTime(Date.now() + wait);
      expect(texts(item.characterId, project)).toEqual([]);
      expect(peopleHere(project, [a])[a].belongings).toEqual([]);
      expect(again('Say splendid more')).toMatchObject({ code: 'forgotten' });
      expect(taught(b, { kind: 'preference', text: 'use the word “splendid”' })).toMatchObject({ code: 'forgotten' });
    }
    for (const table of ['character_items', 'character_item_sources', 'character_forgotten']) expect(JSON.stringify(db().prepare(`SELECT * FROM ${table}`).all())).not.toMatch(/splendid/i);
    expect(restore(item.characterId, item.id, project)).toBe(false);
    expect(taught(b, { kind: 'preference', text: 'Something else entirely' }).status).toBe('learned');
  });

  it('forgets a reference opened again, until the user asks for it by name', () => {
    const id = conversation(), item = kept(id, { kind: 'reference', text: 'Motion', reference: { path: 'motion.md' } });
    forget(item.characterId, item.id, id);
    const lesson = { kind: 'reference', text: 'Different words', reference: { path: join(main, 'motion.md') } } as const;
    expect(taught(id, lesson)).toMatchObject({ code: 'forgotten' });
    expect(taught(id, lesson, 'Go by motion.md from now on').status).toBe('learned');
  });

  it('can be undone for a while, together with what it took the place of', () => {
    const id = conversation(), first = kept(id, { kind: 'finding', text: 'The gap is the header' }), second = kept(id, { kind: 'finding', text: 'The gap is the notch' });
    retire(first.id, id, 'It was still there without one', second.id);
    forget(first.characterId, second.id, id);
    expect(db().prepare('SELECT COUNT(*) FROM character_items WHERE forgotten_at IS NULL').pluck().get()).toBe(0);
    expect(restore(first.characterId, second.id, id)).toBe(true);
    expect(texts(first.characterId, id)).toEqual(['The gap is the notch']);
  });

  it('lets something said since take the place of what it is about, and of nothing else', () => {
    const project = conversation({ coordinator: true }), id = worker(project), wish = (text: string) => ({ kind: 'preference', text, said: text, lasting: true }) as const;
    says(id, 'Your brief');
    const small = kept(id, wish('Keep the type small')), blue = kept(id, wish('Use blue for links')), fixed = kept(id, wish('Round the corners')), found = kept(id, { kind: 'finding', text: 'The gap is the header' });
    correct(fixed.id, id, { lasting: false });
    const before = says(id, 'Hello');
    // Not on the agent's own account, nor from something said earlier.
    expect(learn(id, { kind: 'preference', text: 'Big type reads better', replaces: small.id, source: { seq: before, byUser: false } })).toMatchObject({ status: 'learned', replaced: false });
    const larger = taught(id, { ...wish('Make the type larger'), replaces: small.id }, 'Make the type larger');
    expect(larger).toMatchObject({ status: 'learned', replaced: true });
    expect(learn(id, { ...wish('Hello'), replaces: (larger as { item: { id: string } }).item.id, source: { seq: before, byUser: true } })).toMatchObject({ replaced: false });
    for (const other of [fixed.id, found.id, 'item-none']) expect(taught(id, { ...wish(`Never mind ${other}`), replaces: other }, `Never mind ${other}`)).toMatchObject({ status: 'learned', replaced: false });
    expect(texts(small.characterId, id)).toEqual(expect.arrayContaining(['Make the type larger', blue.text, fixed.text, found.text]));
    expect(texts(small.characterId, id)).not.toContain(small.text);
    // It can be said again, and then holds again.
    expect(taught(id, { ...wish(small.text), replaces: (larger as { item: { id: string } }).item.id }, small.text)).toMatchObject({ status: 'known', replaced: true, item: { id: small.id } });
    expect(texts(small.characterId, id)).not.toContain('Make the type larger');
  });

  it('keeps how long something holds apart from who may be told', () => {
    const id = conversation(), away = conversation({ workingDirectory: other }), once = taught(id, { kind: 'preference', text: 'They liked the canary page pale', said: 'Make the page pale' }, 'Make the page pale') as { item: { id: string; characterId: string } };
    const { id: item, characterId: who } = once.item, change = (to: Parameters<typeof correct>[2], from = id) => correct(item, from, to);
    expect(change({ lasting: true })).toMatchObject({ item: { lasting: true, scope: 'project', corrected: true } });
    expect(change({ lasting: false, scope: 'repo' })).toMatchObject({ item: { lasting: false, scope: 'repo', othersSee: 'words' } });
    expect(itemsFor(who, away, { limit: 9 })).toMatchObject([{ text: 'They liked the canary page pale', said: null, othersSee: 'words', lasting: false, on: null, because: null }]);
    expect(change({ lasting: true }, away)).toMatchObject({ ok: false });
    expect(change({ lasting: true })).toMatchObject({ item: { scope: 'repo' } });
    expect(correct(kept(id, { kind: 'finding', text: 'The gap is the header' }).id, id, { lasting: true })).toMatchObject({ ok: false, code: 'invalid' });
  });

  it('gives other projects a quotation only when that is what is shared', () => {
    const id = conversation(), away = conversation({ workingDirectory: other }), who = personOf(id)!, quote = 'Hide the canary page until Friday', from = { said: quote, scope: 'repo' } as const;
    const page = taught(id, { kind: 'reference', text: 'Ours', reference: { path: 'motion.md' }, ...from }, quote) as { item: { id: string; said: string } };
    expect(page.item.said).toBe(quote);
    for (const kind of ['finding', 'ruled-out', 'memory', 'preference'] as const) {
      const { item } = taught(id, { kind, text: `Something shared by hand, a ${kind}`, ...from }, quote) as { item: { id: string } };
      expect(correct(item.id, id, { scope: 'repo' })).toMatchObject({ item: { said: quote, othersSee: 'words' } });
    }
    expect(itemsFor(who, away, { limit: 9 }).map(({ said, othersSee }) => [said, othersSee])).toEqual([...Array(4).fill([null, 'words']), [null, 'name']]);
    expect(JSON.stringify([bookOf(who, away), candidates(away, { about: 'canary Friday motion shared' })])).not.toMatch(/canary|Friday/);
  });

  it('doesn’t go on sharing what they said once they have put it another way', () => {
    const id = conversation(), away = conversation({ workingDirectory: other }), item = kept(id, { kind: 'preference', text: 'Always use blue links', scope: 'repo' }), who = item.characterId;
    expect(texts(who, away)).toEqual(['Always use blue links']);
    expect(correct(item.id, id, { text: 'Blue links on the secret page' })).toMatchObject({ item: { said: null, scope: 'project', lasting: true, corrected: true } });
    expect(texts(who, away)).toEqual([]);
    expect(taught(id, { kind: 'preference', text: 'Links in blue', said: 'Always use blue links' }, 'Always use blue links')).toMatchObject({ status: 'known', item: { text: 'Blue links on the secret page' } });
  });

  it('bars a thing said about one matter, and not a short word said about many', () => {
    const id = conversation(), first = taught(id, { kind: 'preference', text: 'Ship the pale one', said: 'Yes, do' }, 'Yes, do') as { item: { id: string; characterId: string } };
    forget(first.item.characterId, first.item.id, id);
    expect(taught(id, { kind: 'preference', text: 'Move the header up', said: 'Yes, do' }, 'Yes, do').status).toBe('learned');
    const second = kept(id, { kind: 'preference', text: 'They want it pale', said: 'Keep the page pale' });
    forget(second.characterId, second.id, id);
    expect(taught(id, { kind: 'preference', text: 'A light background', said: 'Keep the page pale' }, 'Keep the page pale')).toMatchObject({ code: 'forgotten' });
  });
});

describe('a name', () => {
  it('is theirs alone from the first day, whatever they work on, and stays when the user changes it', () => {
    const project = conversation({ coordinator: true }), workers = Array.from({ length: 260 }, () => worker(project)), solo = conversation(), people = peopleHere(project, [...workers, solo]);
    const names = Object.values(people).map(({ name }) => name);
    expect(names.every(Boolean)).toBe(true);
    expect(new Set(names.map((name) => name.toLowerCase())).size).toBe(262);
    // Only once there is no single name left does anybody have two.
    expect(names.filter((name) => !name.includes(' ')).length).toBeGreaterThan(200);
    const who = people[workers[0]];
    putAway(workers[0]);
    const later = conversation({ coordinator: true });
    assignPerson(later, who.characterId);
    expect(peopleHere(later, [])[later]).toMatchObject({ name: who.name, look: who.look });
  });

  it('is given to whoever is from before there were any, and leaves the rest of what they had', async () => {
    const id = conversation(), who = personOf(id)!, had = kept(id, { kind: 'preference', text: 'Try it on a phone', scope: 'repo' }), gone = kept(id, { kind: 'preference', text: 'Use the word splendid', said: 'Say splendid now' });
    forget(who, gone.id, id);
    // As the last version left them.
    const { createHash } = await import('node:crypto'), old = createHash('sha256').update(['text', id, 'check', 'use the word splendid'].join('\0')).digest('hex');
    db().exec(`DROP INDEX idx_character_people_name; ALTER TABLE character_people DROP COLUMN name; ALTER TABLE character_items DROP COLUMN said; ALTER TABLE character_items DROP COLUMN lasting; UPDATE character_items SET kind = 'check', scope = CASE scope WHEN 'said' THEN 'repo' ELSE scope END; DELETE FROM character_forgotten;`);
    db().prepare('INSERT INTO character_forgotten (item_id, key) VALUES (?, ?)').run(gone.id, old);
    const { runSessionInfoSchemaBootstrap } = await import('../../src/services/sessions/session-info-migrations.js'), logger = { info: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const once = () => { runSessionInfoSchemaBootstrap(db(), logger as never); return ['character_people', 'character_items', 'character_forgotten'].map((table) => db().prepare(`SELECT * FROM ${table}`).all()); };
    const first = once();
    expect(once()).toEqual(first);
    expect(logger.warn).not.toHaveBeenCalled();
    expect(bookOf(who, id)).toMatchObject({ characterId: who, name: expect.stringMatching(/\w/), learned: { total: 1, entries: [{ id: had.id, kind: 'preference', said: 'Try it on a phone', lasting: false, scope: 'project', sources: [{ byUser: true }] }] } });
    expect(taught(id, { kind: 'preference', text: 'Use the word splendid' })).toMatchObject({ code: 'forgotten' });
  });
});

describe('finding who suits', () => {
  it('goes by the work and not by how much somebody knows, the same way every time', () => {
    const project = conversation({ coordinator: true }), [busy, designer] = [worker(project), worker(project)];
    for (let i = 0; i < 30; i++) kept(busy, { kind: 'finding', text: `The payment ledger rounds case ${i}` });
    kept(designer, { kind: 'finding', text: 'The payment button jumps when the keyboard opens' });
    const ask = () => candidates(project, { about: 'Payment button hidden by the keyboard' });
    expect(ask().map((each) => each.characterId)).toEqual([personOf(designer), personOf(busy)]);
    expect(ask()).toEqual(ask());
    expect(ask()[0]).toMatchObject({ free: false, lastConversationId: designer });
    expect(candidates(project, { about: 'Translate the invoice into Welsh' })).toEqual([]);
  });
});

describe('what they have worked on', () => {
  const at = (id: string, when: number, type: string, data: unknown): number => { vi.setSystemTime(when); return log(id, type, data); };
  beforeEach(() => { vi.useFakeTimers({ now: Date.now(), toFake: ['Date'] }); });

  it('has each task a worker was given, what came of it and where it began', () => {
    const t = Date.now(), project = conversation({ coordinator: true }), id = worker(project), who = personOf(id)!;
    at(project, t + 1, 'worker:started', { worker: id, task: 'Fix the gap' });
    at(id, t + 2, 'input:sent', { text: 'Your brief' });
    const report = at(project, t + 10, 'worker:reported', { worker: id, text: 'A long report' });
    at(project, t + 20, 'worker:reassigned', { worker: id, task: 'Draw the boats' });
    const brought = at(id, t + 21, 'input:sent', { text: 'Now the boats' });
    // The title of the first is written after the second has begun.
    at(project, t + 30, 'worker:report-summary', { worker: id, reportSeq: report, title: 'Gap closed', text: '- It is closed.' });
    at(project, t + 40, 'worker:reported', { worker: id, text: 'No title yet' });
    expect(bookOf(who, project)!.experience).toEqual({
      total: 2, elsewhere: null,
      entries: [
        { conversationId: id, messageId: `h-${brought}`, title: 'Draw the boats', role: 'worker', from: t + 20, to: null, current: true, promotedAt: null, result: null },
        { conversationId: id, messageId: null, title: 'Fix the gap', role: 'worker', from: expect.any(Number), to: t + 20, current: false, promotedAt: null, result: { text: 'Gap closed', source: { conversationId: project, seq: report, messageId: `h-${report}`, byUser: false } } },
      ],
    });
  });

  it('opens each task, and what was learned from it, at a message the chat draws and not at the delivery it hides', () => {
    const t = Date.now(), project = conversation({ coordinator: true }), id = worker(project), who = personOf(id)!;
    let n = 0;
    const queued = (when: number, text: string, more: object = { source: 'agent', sender: project }): { id: string; seq: number } => { const key = `q${n++}`; return { id: key, seq: at(id, when, 'input:queued', { id: key, text, ...more }) }; };
    const read = (when: number, ...items: { id: string }[]): number => { const sent = at(id, when, 'input:sent', { text: 'A batch' }); at(id, when, 'input:read', { ids: items.map((item) => item.id) }); return sent; };
    const task = (when: number, name: string) => at(project, when, 'worker:reassigned', { worker: id, task: name });
    const note = (seq: number, text: string) => learn(id, { kind: 'finding', text, source: { seq, byUser: false } });
    at(project, t, 'worker:started', { worker: id, task: 'First' });
    at(id, t + 1, 'input:sent', { text: 'Your brief' });
    // On its own, as nearly all are.
    const alone = queued(t + 10, 'Alone'); task(t + 11, 'Alone'); note(read(t + 12, alone), 'Learned alone');
    // Among others in one delivery, which was held up behind another.
    const early = queued(t + 15, 'An aside'), batched = queued(t + 20, 'Batched'); task(t + 21, 'Batched');
    const user = queued(t + 25, 'From the user', { source: 'user' });
    read(t + 22, user); note(read(t + 30, early, batched), 'Learned from several');
    // Into a running turn, which says it was read only later.
    const during = queued(t + 40, 'During'); task(t + 41, 'During');
    const sent = at(id, t + 42, 'input:sent', { text: 'A batch' });
    at(id, t + 42, 'input:delivered', { ids: [during.id], status: 'accepted', sentSeq: sent });
    at(id, t + 43, 'input:read', { ids: [during.id], sentSeq: sent });
    // A report is drawn by its own event, and a check of the server's by nothing.
    const reported = at(id, t + 50, 'worker:reported', { worker: 'w', text: 'Done' });
    note(read(t + 51, queued(t + 50, 'Done', { source: 'worker-report', sourceSeq: reported })), 'Learned from a report');
    const unseen = read(t + 61, queued(t + 60, 'Check', { source: 'coordination-check' }));
    note(unseen, 'Learned from a check');
    // Still waiting to be read.
    const waiting = queued(t + 70, 'Waiting'); task(t + 71, 'Waiting');

    const book = bookOf(who, project)!;
    expect(Object.fromEntries(book.experience.entries.map(({ title, messageId }) => [title, messageId]))).toEqual({
      First: null, Alone: `h-${alone.seq}`, Batched: `h-${batched.seq}`, During: `h-${during.seq}`, Waiting: `h-${waiting.seq}`,
    });
    expect(Object.fromEntries(book.learned.entries.map(({ text, sources }) => [text, sources.map(({ messageId }) => messageId)]))).toEqual({
      'Learned alone': [`h-${alone.seq}`], 'Learned from several': [`h-${early.seq}`], 'Learned from a report': [`h-${reported}`], 'Learned from a check': [`h-${unseen}`],
    });
  });

  it('calls a session of their own what its header calls it', () => {
    const id = conversation(), who = personOf(id)!, titled = () => { const { experience, learned } = bookOf(who, id)!; return [experience.entries[0].title, learned.entries[0].on!.title]; };
    kept(id, { kind: 'finding', text: 'The gate sticks' });
    expect(titled()).toEqual([null, null]);
    const reads = (mission: string | null, purpose: string | null) => db().prepare(`INSERT OR REPLACE INTO session_insights (session_id, computed_at, context, purpose) VALUES (?, '', ?, ?)`).run(id, mission === null ? null : JSON.stringify({ mission }), purpose);
    reads(null, ' ');
    expect(titled()).toEqual([null, null]);
    reads(null, 'Mending the gate');
    expect(titled()).toEqual(['Mending the gate', 'Mending the gate']);
    reads('Mend the harbour gate', 'Mending the gate');
    expect(titled()).toEqual(['Mend the harbour gate', 'Mend the harbour gate']);
    db().prepare('UPDATE sessions SET project_name = ? WHERE session_id = ?').run('The gate', id);
    expect(titled()[0]).toBe('The gate');
    db().prepare('UPDATE sessions SET custom_name = ? WHERE session_id = ?').run('My gate', id);
    expect(titled()[0]).toBe('My gate');
  });

  it('has a coordinator’s threads, and the same project from when it was a session of their own', () => {
    const id = conversation(), who = personOf(id)!, solo = bookOf(who, id)!.experience.entries;
    db().prepare('UPDATE sessions SET custom_name = ? WHERE session_id = ?').run('The harbour', id);
    expect(solo).toMatchObject([{ role: 'solo', current: true, promotedAt: null }]);
    promote(id);
    const t = Date.now() + 5, before = at(id, t, 'input:sent', { text: 'They need boats' }), open = at(id, t, 'project:noted', { kind: 'open', text: 'Everybody has a boat they can get into', name: 'Boats' });
    at(id, t + 1, 'project:noted', { kind: 'open', text: 'The gulls land' });
    at(id, t + 9, 'project:noted', { kind: 'close', ref: open, text: 'Done' });
    expect(bookOf(who, id)!.experience.entries).toMatchObject([
      { title: 'The gulls land', role: 'coordinator', current: true, to: null },
      { title: 'Boats', messageId: `h-${before}`, current: false, to: t + 9 },
      { title: 'The harbour', role: 'coordinator', current: true, promotedAt: expect.any(Number) },
    ]);
  });

  it('says of other projects only how many and when, and nothing of a session made for checking', () => {
    const first = conversation({ coordinator: true }), a = worker(first), who = personOf(a)!, checking = conversation({ archived: true }), next = conversation({ coordinator: true });
    log(first, 'worker:started', { worker: a, task: 'The secret canary' });
    putAway(a);
    assignPerson(checking, who);
    const b = worker(next);
    assignPerson(b, who);
    const book = bookOf(who, next)!;
    expect(book).toMatchObject({ returned: { sameSession: false }, experience: { total: 1, elsewhere: { projects: 1, from: expect.any(Number), to: expect.any(Number) } } });
    expect(JSON.stringify(book)).not.toMatch(new RegExp(`canary|${[first, a, checking].join('|')}`));
    expect(bookOf(who, checking)!.experience).toMatchObject({ total: 1, elsewhere: null });
  });

  it('is read a page at a time, as is what they learned', () => {
    const project = conversation({ coordinator: true }), id = worker(project), who = personOf(id)!, t = Date.now();
    for (let i = 0; i < PAGE + 5; i++) { at(project, t + i, i ? 'worker:reassigned' : 'worker:started', { worker: id, task: `Task ${i}` }); kept(id, { kind: 'finding', text: `Finding ${i}` }); }
    const book = bookOf(who, project)!;
    expect([book.experience.total, book.experience.entries.length, book.experience.entries[0].title]).toEqual([PAGE + 5, PAGE, `Task ${PAGE + 4}`]);
    expect(new Set([...book.learned.entries, ...learnedBy(who, project, PAGE)!.entries].map((item) => item.id)).size).toBe(PAGE + 5);
    expect(book.learned.entries[0].on).toEqual({ conversationId: id, title: `Task ${PAGE + 4}` });
  });
});

describe('what they are like', () => {
  let tool = 0, atOnce = true;
  const use = (name: string, input: unknown, result?: { content: string; is_error?: boolean }) => ({ name, input, result });
  const EDIT = use('Edit', { file_path: 'a.ts' }), CHECK = use('Bash', { command: 'pnpm test:unit a' }, { content: '3 passed' }), FAIL = use('Bash', { command: 'npx vitest run' }, { content: '1 failed' }), SHOT = use('Read', { file_path: '/tmp/a.png' }), LOOK = use('Bash', { command: 'ls' });
  function turn(id: string, ...steps: ReturnType<typeof use>[]): void {
    says(id, 'Go on');
    for (const { name, input, result } of steps) {
      const use_id = `t${tool++}`;
      log(id, 'content', { blocks: [{ type: 'tool_use', id: use_id, name, input }] });
      if (result) log(id, 'result', { blocks: [{ type: 'tool_result', tool_use_id: use_id, ...result }] });
    }
    ends(id);
    if (atOnce) readNow(id);
  }
  const traits = (id: string): string[] => peopleHere(id, [])[id].traits;
  const another = (who: string, id: string, options: Parameters<typeof conversation>[0] = {}): string => { putAway(id); const next = conversation(options); assignPerson(next, who); return next; };

  it('is nothing on the first day, comes with several pieces of work, and goes as the work changes', () => {
    const id = conversation(), who = personOf(id)!;
    expect(traits(id)).toEqual([]);
    for (let i = 0; i < 5; i++) turn(id, LOOK, EDIT, CHECK);
    expect(traits(id)).toEqual([]);
    const second = another(who, id);
    turn(second, EDIT, CHECK);
    expect(traits(second)).toEqual(['meticulous']);
    // Only what was in this project can be opened from it.
    expect(bookOf(who, second)!.traitDetails).toEqual([{ id: 't:meticulous', trait: 'meticulous', since: expect.any(Number), because: 'Checked the work again after the last change, 6 of the last 6 times they worked, across 2 assignments', sources: [{ conversationId: second, seq: 1, messageId: 'h-1', byUser: false }] }]);
    for (let i = 0; i < 19; i++) turn(second, CHECK, EDIT);
    expect(traits(second)).toEqual([]);
  });

  it.each([
    ['worker', () => worker(conversation({ coordinator: true }))], ['solo', () => conversation()],
  ])('is told the same way of a %s', (_, begin) => {
    vi.useFakeTimers({ now: Date.now(), toFake: ['Date'] });
    const id = begin();
    for (const day of [0, 1, 2]) { vi.setSystemTime(Date.now() + day * 86_400_000); turn(id, FAIL, EDIT, CHECK, SHOT); }
    expect(new Set(traits(id))).toEqual(new Set(['meticulous', 'persistent', 'observant']));
  });

  it('is what sets them apart from others in the same role, three at most, and never how much they did', () => {
    const project = conversation({ coordinator: true });
    for (let i = 0; i < 10; i++) { const id = worker(project); for (let j = 0; j < 4; j++) turn(id, EDIT, CHECK, ...(j ? [] : [SHOT])); }
    vi.useFakeTimers({ now: Date.now(), toFake: ['Date'] });
    const id = worker(project), skill = use('Skill', { skill: 'design-taste' }), review = use('Agent', { subagent_type: 'claim-refuter' });
    for (const day of [0, 1, 2, 3]) { vi.setSystemTime(Date.now() + day * 86_400_000); turn(id, EDIT, CHECK, SHOT, skill, review); }
    // Everybody checks, so that says the least about them.
    expect(new Set(traits(id))).toEqual(new Set(['observant', 'resourceful', 'self-critical']));
    const busy = worker(project);
    for (let i = 0; i < 30; i++) turn(busy, LOOK, LOOK, LOOK);
    expect(traits(busy)).toEqual([]);
  });

  it('doesn’t count what isn’t work, what is only the job, or a session made for checking', () => {
    vi.useFakeTimers({ now: Date.now(), toFake: ['Date'] });
    const project = conversation({ coordinator: true }), id = worker(project), peer = worker(project), hidden = conversation({ archived: true }), send = (to: string) => use('Bash', { command: `lattice session send ${to} --from ${id} --message "Hi"` });
    for (const day of [0, 1, 2]) {
      vi.setSystemTime(Date.now() + day * 86_400_000);
      turn(id, SHOT); turn(hidden, EDIT, CHECK);
      turn(id, LOOK, LOOK, send(project), use('Bash', { command: 'rg vitest src' }));
    }
    expect([traits(id), traits(hidden)]).toEqual([[], []]);
    for (let i = 0; i < 3; i++) { vi.setSystemTime(Date.now() + 86_400_000); turn(id, LOOK, LOOK, send(peer)); }
    expect(traits(id)).toEqual(['collaborative']);
  });

  it('reads a check inside the shell Codex runs it in, and a question it logs in pieces', () => {
    vi.useFakeTimers({ now: Date.now(), toFake: ['Date'] });
    const project = conversation({ coordinator: true }), [id, other] = [worker(project), worker(project)];
    const say = (to: string, messageId: string, ...pieces: string[]) => pieces.forEach((text) => log(to, 'content', { messageId, blocks: [{ type: 'text', text }] }));
    for (const day of [0, 1, 2]) {
      vi.setSystemTime(Date.now() + day * 86_400_000);
      say(id, `m${day}`, 'Quest', 'ion for', ' front: which one?');
      turn(id, EDIT, use('Bash', { command: `/bin/zsh -lc "pnpm test:unit \\"a b\\""` }));
      say(other, `n${day}`, 'No quest', 'ion for', ' anybody.');
      turn(other, EDIT, use('Bash', { command: `/bin/zsh -lc 'rg vitest src'` }));
    }
    expect(new Set(traits(id))).toEqual(new Set(['meticulous', 'inquisitive']));
    expect(traits(other)).toEqual([]);
  });

  it('is read once a turn has ended, and for whoever was here before turns were read, without holding anybody up', async () => {
    atOnce = false;
    try {
      const first = conversation(), who = personOf(first)!;
      for (let i = 0; i < 4; i++) turn(first, EDIT, CHECK);
      const id = another(who, first);
      turn(id, EDIT, CHECK);
      expect(traits(id)).toEqual([]);
      bookOf(who, id);
      await vi.waitFor(() => expect(traits(id)).toEqual(['meticulous']));
      turn(id, EDIT, CHECK, SHOT);
      noteWork(id);
      await vi.waitFor(() => expect(bookOf(who, id)!.traitDetails[0].because).toContain('6 of the last 6'));
    } finally { atOnce = true; }
  });

  const report = 'word '.repeat(90), shell = (command: string, result = '') => use('Bash', { command }, { content: result });
  const tells = (id: string, text: string) => log(id, 'content', { blocks: [{ type: 'text', text }] });
  /** Three days of the same, ending on a report. */
  function days(id: string, steps: ReturnType<typeof use>[], { text = report, sent = 'Go on' } = {}): string[] {
    vi.useFakeTimers({ now: Date.now(), toFake: ['Date'] });
    for (let day = 0; day < 3; day++) {
      vi.setSystemTime(Date.now() + 86_400_000);
      says(id, sent);
      for (const { name, input, result } of steps) {
        const use_id = `d${tool++}`;
        log(id, 'content', { blocks: [{ type: 'tool_use', id: use_id, name, input }] });
        if (result) log(id, 'result', { blocks: [{ type: 'tool_result', tool_use_id: use_id, ...result }] });
      }
      tells(id, text); ends(id); readNow(id);
    }
    return db().prepare('SELECT ways FROM character_turns WHERE conversation_id = ? ORDER BY at DESC LIMIT 1').pluck().get(id)!.toString().split(' ').filter(Boolean);
  }
  const TESTED = shell('pnpm test:unit a', '3 passed'), BROKEN = shell('pnpm test:unit a', '1 failed'), DOC = use('Read', { file_path: 'docs/boats.md' });
  it.each<[string, string[], ReturnType<typeof use>[], { text?: string }?]>([
    ['three rounds that each pass', ['methodical', 'meticulous'], [LOOK, LOOK, EDIT, TESTED, EDIT, TESTED, EDIT, TESTED]],
    ['two rounds, checked twice', ['meticulous'], [LOOK, LOOK, EDIT, TESTED, EDIT, TESTED, TESTED]],
    ['three rounds that never pass', ['meticulous'], [LOOK, LOOK, EDIT, BROKEN, EDIT, BROKEN, EDIT, BROKEN]],
    ['the running thing, after the change', ['practical'], [LOOK, LOOK, EDIT, shell('curl -s http://localhost:4000/boats')]],
    ['the running thing, only before it', [], [LOOK, LOOK, shell('curl -s http://localhost:4000/boats'), EDIT]],
    ['a script written and run', ['experimental'], [LOOK, shell('cat > /tmp/try.py'), shell('python3 /tmp/try.py')]],
    ['a script only written', [], [LOOK, LOOK, shell('cat > /tmp/try.py')]],
    ['a script written and thrown away', ['experimental', 'tidy'], [LOOK, shell('cat > /tmp/try.py'), shell('python3 /tmp/try.py'), shell('rm /tmp/try.py')]],
    ['something else removed', [], [LOOK, LOOK, shell('rm -rf dist')]],
    ['the project’s documents first', ['studious'], [DOC, LOOK, EDIT]],
    ['the documents too late, or only what everybody is told', [], [use('Read', { file_path: 'CLAUDE.md' }), LOOK, EDIT, DOC]],
    ['a test with the code', ['protective'], [LOOK, LOOK, EDIT, use('Edit', { file_path: 'test/a.test.ts' })]],
    ['a test alone', [], [LOOK, LOOK, use('Edit', { file_path: 'test/a.test.ts' })]],
    ['a rehearsal', ['cautious'], [LOOK, LOOK, shell('./move --dry-run')]],
    ['a rehearsal only written about', [], [LOOK, LOOK, shell("cat > /tmp/note.md <<'EOF'\n./move --dry-run\nROLLBACK\nEOF"), shell('git log --grep "--dry-run"')]],
    ['the running thing only written about', [], [LOOK, LOOK, EDIT, shell("cat >> notes.md <<'EOF'\ntry it in playwright, or curl http://localhost:4000\nEOF"), shell('rg "check:browser|playwright" src'), shell('git commit -m "check:browser passes"')]],
    ['a browser put in, not used', [], [LOOK, LOOK, EDIT, shell('npx playwright install chromium')]],
    ['a script that drives a browser', ['practical', 'experimental'], [LOOK, LOOK, EDIT, shell("cat > /tmp/try.mjs <<'EOF'\nimport { chromium } from 'playwright';\nEOF"), shell('node /tmp/try.mjs')]],
    ['a plan rehearsed in a database', ['cautious'], [LOOK, LOOK, shell("sqlite3 boats.db <<'EOF'\nEXPLAIN SELECT 1;\nEOF")]],
    ['a colleague, a question and a review only written about', [], [LOOK, LOOK, shell(`echo "lattice ask, lattice session send conv-other, codex review"`)]],
    ['a note whose words read like a change, and then a check', [], [LOOK, shell("cat > /tmp/note.md<<'EOF'\nsed -i s/a/b/ src/a.ts\nEOF"), CHECK]],
    ['a script removed that was only named', [], [LOOK, LOOK, shell('cat > /tmp/try.py'), shell('echo "rm /tmp/try.py, then python3 /tmp/try.py"')]],
    ['a change made by a script, reported shortly', ['concise'], [LOOK, LOOK, shell("python3 - <<'EOF'\nopen('src/a.ts','w').write('x')\nEOF")], { text: 'The boats float.' }],
    ['a folder made, and a short word', [], [LOOK, LOOK, shell('mkdir -p out')], { text: 'It is there.' }],
    ['a short report of a change', ['concise'], [LOOK, LOOK, EDIT], { text: 'The boats float.' }],
    ['a short answer with no change', [], [LOOK, LOOK, LOOK], { text: 'They float.' }],
    ['a short question after a change', [], [LOOK, LOOK, EDIT], { text: 'Shall I paint the others?' }],
    ['a short word that it is still waiting', [], [LOOK, LOOK, EDIT], { text: 'Waiting on: the paint to dry' }],
    ['a short answer when only a scratch note was made', [], [LOOK, LOOK, use('Write', { file_path: '/tmp/note.md' })], { text: 'They float.' }],
    ['what is only for whoever leads', [], [LOOK, LOOK, EDIT], { text: `${report} ![A boat](/tmp/boat.png)` }],
  ])('sees %s', (_, expected, steps, options) => {
    expect(new Set(days(worker(conversation({ coordinator: true })), steps, options))).toEqual(new Set(expected));
  });

  it('sees in whoever leads what a worker isn’t told by, and says over how many days', () => {
    const id = conversation({ coordinator: true }), a = worker(id);
    expect(new Set(days(id, [LOOK, SHOT, LOOK, EDIT], { text: `${report} ![A boat](/tmp/boat.png)`, sent: `[Report from worker ${a} · done]` }))).toEqual(new Set(['illustrative', 'hands-on']));
    expect(bookOf(personOf(id)!, id)!.knownForDetails!.map(({ because }) => because)).toContain('Showed a picture in their reply, 3 of the last 3 times they worked, on 3 different days');
    // A page from before there were these gets none it can't draw.
    expect(peopleHere(id, [])[id]).toMatchObject({ traits: [], knownFor: expect.arrayContaining(['illustrative']) });
    expect(bookOf(personOf(id)!, id)!.traitDetails).toEqual([]);
  });

  describe('has a memory beside a trait', () => {
    const SAID = 'the flag was hidden behind the crane', LINE = 'saw the flag hidden behind the crane, and moved it.';
    /** Three days of looking at what they made, and an entry in their journal about the last. `NAME` is them. */
    function told({ line = `NAME ${LINE}`, quote = SAID, off = 0, by = 'their own words', steps = [LOOK, LOOK, EDIT, SHOT], text = `${report} Now ${SAID}.` } = {}) {
      const project = conversation({ coordinator: true }), id = worker(project), who = personOf(id)!;
      if (by === 'a subagent') { days(id, steps, { text: report }); log(id, 'content', { parentToolUseId: 'x', blocks: [{ type: 'text', text }] }); }
      else days(id, steps, { text: by === 'a colleague' ? report : text });
      const { at } = db().prepare('SELECT at FROM character_turns WHERE conversation_id = ? ORDER BY at DESC LIMIT 1').get(id) as { at: number };
      if (by === 'a colleague') { const other = worker(project); tells(other, text); ends(other); }
      const name = bookOf(who, project)!.name;
      db().prepare('INSERT INTO journal_read (conversation_id, began, source_id, character_id, project_id, read_to, reading) VALUES (?, 0, ?, ?, ?, 1, 1)').run(id, project, who, project);
      db().prepare(`INSERT INTO journal_moments (id, character_id, project_id, conversation_id, began, source_id, seq, at, title, line, short, quote, settled) VALUES ('j:it', ?, ?, ?, 0, ?, 1, ?, 'The flag', ?, '', ?, 1)`).run(who, project, id, project, at + off, line.replaceAll('NAME', name), quote);
      const example = (from = project) => bookOf(who, from)!.knownForDetails!.map((each) => each.example).find(Boolean);
      return { project, id, who, example };
    }

    it('that they wrote at the end of one of the times counted, until it is forgotten, and never in another project', () => {
      const { project, id, who, example } = told();
      expect(bookOf(who, project)!.knownForDetails!.filter((each) => each.example).map(({ trait, example }) => [trait, example])).toEqual([['observant', 'j:it']]);
      expect(forget(who, 'j:it', project)).toBe('forgotten');
      expect(example()).toBeUndefined();
      expect(restore(who, 'j:it', project)).toBe(true);
      expect(example()).toBe('j:it');
      const elsewhere = conversation({ coordinator: true });
      putAway(id);
      assignPerson(worker(elsewhere), who);
      expect(bookOf(who, elsewhere)!.knownForDetails!.map(({ trait }) => trait)).toContain('observant');
      expect(example(elsewhere)).toBeUndefined();
    });

    it.each<[string, Parameters<typeof told>[0]]>([
      ['of something nobody can see', { line: 'NAME saw that old reports drop out of the count.' }],
      ['that they saw nothing', { line: 'NAME saw nothing hidden behind the crane.' }],
      ['that they never did it', { line: 'NAME never saw the flag hidden behind the crane.' }],
      ['of what somebody else saw', { line: 'Orla saw the flag hidden behind the crane, and NAME moved it.' }],
      ['reported when no turn of theirs ended', { off: -3_600_000 }],
      ['whose words a colleague wrote at that moment', { by: 'a colleague' }],
      ['whose words a subagent wrote', { by: 'a subagent' }],
      ['whose words are not in that turn', { quote: 'the flag was in plain sight' }],
      ['from work where they looked at no picture', { steps: [LOOK, LOOK, EDIT, CHECK] }],
    ])('but none %s', (_, options) => { expect(told(options).example()).toBeUndefined(); });

    const SEND = (to: string) => use('Bash', { command: `lattice session send ${to} --message "Hi"` }), REVIEW = use('Agent', { subagent_type: 'claim-refuter' }), SCRIPT = [LOOK, shell('cat > /tmp/try.py'), shell('python3 /tmp/try.py')], LIVE = shell('curl -s http://localhost:4000/boats');
    it.each<[string, boolean, ReturnType<typeof use>[], string, string?]>([
      ['collaborative', true, [LOOK, LOOK, SEND('conv-orla')], 'NAME warned Orla.', 'I pointed out two faults their plan would cause'],
      ['not reported', false, [LOOK, LOOK, SEND('conv-orla')], 'NAME kept quiet.', 'I reported nothing about their plan to the harbour owner'],
      ['somebody else’s words', false, [LOOK, LOOK, SEND('conv-orla')], 'NAME read a note.', 'Orla wrote “I pointed out two faults their plan would cause”'],
      ['self-critical', true, [LOOK, LOOK, REVIEW], 'NAME kept the title, though a reviewer wasn’t sure.'],
      ['no reviewer', false, [LOOK, LOOK, REVIEW], 'NAME kept the title, though no reviewer had seen it.'],
      ['experimental', true, SCRIPT, 'In a simulation, NAME saw that two boats took over.'],
      ['another’s simulation', false, SCRIPT, 'In a simulation, Orla saw that two boats took over.'],
      ['practical', true, [LOOK, LOOK, EDIT, LIVE], 'NAME tried the ferry page and found the menu missing.'],
      ['couldn’t try', false, [LOOK, LOOK, EDIT, LIVE], 'NAME tried the ferry page and found it could not open.'],
    ])('tells %s', (_, is, steps, line, quote = SAID) => { expect(told({ steps, line, quote, text: `${report} ${quote}.` }).example()).toBe(is ? 'j:it' : undefined); });
  });

  /** A turn of somebody who leads, in which each of these happened. */
  function leads(id: string, ...happened: [string, unknown][]): void {
    says(id, 'Go on');
    for (const [type, data] of happened) log(id, type, data);
    ends(id);
    if (atOnce) readNow(id);
  }
  const hands = (who: string, thread: number, from?: string): [string, unknown] => [from ? 'worker:reassigned' : 'worker:started', { worker: who, task: `Task ${thread}`, previousTask: from, thread }];

  it('tells whoever leads by the chances they had, over several pieces of work, and where each can be seen', () => {
    const id = conversation({ coordinator: true }), who = personOf(id)!;
    leads(id, hands('conv-a', 1), hands('conv-b', 2));
    // However often, on one piece of work it is only that work.
    for (let i = 0; i < 6; i++) leads(id, ['worker:answered', { worker: 'conv-a', text: 'Ask conv-b' }]);
    expect(peopleHere(id, [])[id].knownFor).toEqual([]);
    leads(id, ['worker:answered', { worker: 'conv-b', text: 'Ask conv-a' }]);
    const at = db().prepare(`SELECT MAX(seq) FROM harness_events WHERE session_id = ? AND type = 'worker:answered'`).pluck().get(id) as number, book = bookOf(who, id)!;
    expect(book.knownForDetails).toMatchObject([{ trait: 'connecting', because: 'Named another of the workers when writing to one, 7 of the last 7 messages to workers, across 2 pieces of work' }]);
    expect(book.knownForDetails![0].sources[0]).toEqual({ conversationId: id, seq: at, messageId: `h-${at}`, byUser: false });
    // An older page can't draw it.
    expect([book.traits, book.traitDetails]).toEqual([[], []]);
    expect(forget(who, 't:connecting', id)).toBe('forgotten');
    leads(id, ['worker:answered', { worker: 'conv-b', text: 'Ask conv-a' }]);
    expect(bookOf(who, id)!.knownForDetails).toEqual([]);
    expect(restore(who, 't:connecting', id)).toBe(true);
    // It goes as what they do changes.
    for (let i = 0; i < 20; i++) leads(id, ['worker:answered', { worker: 'conv-a', text: 'Go on' }]);
    expect(peopleHere(id, [])[id].knownFor).toEqual([]);
  });

  it('gives a worker none of what is only for whoever leads, and whoever leads none of the workers’', () => {
    const project = conversation({ coordinator: true }), id = worker(project);
    leads(id, hands('conv-a', 1), hands('conv-b', 2), hands('conv-a', 3, 'Task 1'), hands('conv-b', 4, 'Task 2'), hands('conv-a', 5, 'Task 3'));
    expect(peopleHere(id, [])[id].knownFor).toEqual([]);
    expect(days(project, [LOOK, EDIT, CHECK, use('Edit', { file_path: 'test/a.test.ts' }), CHECK])).toEqual(['hands-on']);
  });

  it('leaves somebody what they earned alone when that becomes a project, until their newer work shows no more of it', () => {
    vi.useFakeTimers({ now: Date.now() - 40 * 86_400_000, toFake: ['Date'] });
    const id = conversation(), known = () => peopleHere(id, [])[id].knownFor;
    for (let day = 0; day < 4; day++) { vi.setSystemTime(Date.now() + 86_400_000); turn(id, LOOK, EDIT, CHECK); }
    expect(known()).toEqual(['meticulous']);
    vi.setSystemTime(Date.now() + 86_400_000); promote(id);
    for (let i = 0; i < 17; i++) { vi.setSystemTime(Date.now() + 1000); turn(id, LOOK, LOOK, LOOK); }
    // Three of those four are among the last twenty.
    expect(known()).toEqual(['meticulous']);
    for (let i = 0; i < 2; i++) { vi.setSystemTime(Date.now() + 1000); turn(id, LOOK, LOOK, LOOK); }
    expect(known()).toEqual([]);
    // And no more of it is earned for leading.
    for (let day = 0; day < 4; day++) { vi.setSystemTime(Date.now() + 86_400_000); turn(id, LOOK, use('Read', { file_path: 'a.ts' }), CHECK); }
    expect(known()).toEqual([]);
  });

  it('reads whoever leads again when there is more to find, and nobody else', () => {
    const lead = conversation({ coordinator: true }), id = worker(lead);
    leads(lead, hands(id, 1)); turn(id, LOOK, EDIT, CHECK);
    db().prepare('UPDATE character_turns SET read_as = 1').run();
    db().prepare('DELETE FROM character_chances').run();
    db().prepare(`INSERT INTO character_turns (conversation_id, seq, role, ways, at, read_as) VALUES (?, 1, 'coordinator', 'discerning', 1, 1) ON CONFLICT DO UPDATE SET ways = 'discerning'`).run(lead);
    leads(lead, hands('conv-b', 2));
    expect(db().prepare('SELECT trait, did FROM character_chances ORDER BY seq, trait').all()).toEqual([{ trait: 'steady', did: 0 }]);
    expect(db().prepare('SELECT role, read_as FROM character_turns WHERE conversation_id = ?').all(id)).toEqual([{ role: 'worker', read_as: 1 }]);
  });

  it('takes clearly more than others do on the same model, and goes by the role for a model with little work yet', () => {
    const project = conversation({ coordinator: true }), rows = (id: string, model: string, ways: string[]) => ways.forEach((each, i) => db().prepare('INSERT INTO character_turns (conversation_id, seq, role, ways, at, model, read_as) VALUES (?, ?, ?, ?, ?, ?, 1)').run(id, i + 1, 'worker', each, Date.now() + i * 86_400_000, model));
    const some = (n: number, of: number, way = 'tidy') => Array.from({ length: of }, (_, i) => (i < n ? way : ''));
    const add = (model: string, ways: string[]): string => { const id = worker(project); personOf(id); rows(id, model, ways); return id; };
    // On one model it is a fifth of the work, and on the other hardly any.
    for (let i = 0; i < 20; i++) { add('often', some(4, 20)); add('seldom', some(0, 20)); }
    const [often, seldom, newcomer, little] = [add('often', some(5, 20)), add('seldom', some(5, 20)), add('new', some(3, 20)), add('new', some(8, 20))];
    readNow(project); readNow(often); for (const id of [seldom, newcomer, little]) readNow(id);
    const known = (id: string) => peopleHere(id, [])[id].knownFor;
    expect([known(often), known(seldom), known(newcomer), known(little)]).toEqual([[], ['tidy'], [], ['tidy']]);
  });

  it('gives nobody anything until enough of the past is read, meets nobody new for it, and goes on after a restart', async () => {
    atOnce = false;
    try {
      vi.useFakeTimers({ now: Date.now(), toFake: ['Date'] });
      const mine = conversation(), who = personOf(mine)!, strangers = Array.from({ length: 4 }, () => conversation()), hidden = conversation({ archived: true });
      for (let day = 0; day < 3; day++) { vi.setSystemTime(Date.now() + 86_400_000); for (const id of [mine, hidden, ...strangers]) turn(id, LOOK, EDIT, CHECK); }
      // As an older version left it: read, but for only seven.
      db().prepare(`INSERT INTO character_turns (conversation_id, seq, role, ways, at) VALUES (?, 1, 'solo', '', 1)`).run(mine);
      db().prepare('INSERT INTO character_turns_read (conversation_id, read_to) VALUES (?, 5)').run(mine);
      const people = db().prepare('SELECT COUNT(*) FROM character_people').pluck();
      expect(settle(who)).toBe(false);
      expect(peopleHere(mine, [])[mine].knownFor).toEqual([]);
      await vi.waitFor(() => expect(peopleHere(mine, [])[mine].knownFor).toEqual(expect.arrayContaining(['meticulous'])));
      expect(people.get()).toBe(1);
      const read = db().prepare('SELECT conversation_id, COUNT(*) AS n, MIN(read_as) AS read_as FROM character_turns GROUP BY 1 ORDER BY 1').all();
      expect(read).toEqual([mine, ...strangers].sort().map((conversation_id) => ({ conversation_id, n: 3, read_as: 1 })));
    } finally { atOnce = true; }
  });

  it('puts back one taken off by mistake even when it would no longer be earned anew', () => {
    const first = conversation(), who = personOf(first)!;
    turn(first, EDIT, CHECK); turn(first, EDIT, CHECK);
    const id = another(who, first);
    turn(id, EDIT, CHECK);
    for (let i = 0; i < 18; i++) turn(id, CHECK, EDIT);
    expect(traits(id)).toEqual(['meticulous']);
    forget(who, 't:meticulous', id);
    expect(traits(id)).toEqual([]);
    restore(who, 't:meticulous', id);
    expect(traits(id)).toEqual(['meticulous']);
  });

  it('can be taken off somebody for good, and put back', () => {
    const first = conversation(), who = personOf(first)!;
    turn(first, EDIT, CHECK); turn(first, EDIT, CHECK);
    const id = another(who, first);
    turn(id, EDIT, CHECK);
    expect(forget(who, 't:meticulous', id)).toBe('forgotten');
    turn(id, EDIT, CHECK);
    expect(bookOf(who, id)).toMatchObject({ traits: [], traitDetails: [] });
    expect(restore(who, 't:meticulous', id)).toBe(true);
    expect(traits(id)).toEqual(['meticulous']);
  });
});

describe('/api/characters', () => {
  it('reads, puts right, forgets and restores, and only from where it may be read', async () => {
    const app = express().use(express.json()).use('/api/characters', createCharacterRoutes()), server = app.listen(0);
    try {
      await new Promise((resolve) => server.once('listening', resolve));
      const id = conversation(), away = conversation({ workingDirectory: root }), item = kept(id, { kind: 'reference', text: 'Motion', reference: { path: 'motion.md' } }), who = item.characterId;
      const call = async (path: string, from: string, method = 'GET', body?: unknown): Promise<[number, never]> => {
        const res = await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}/api/characters/${path}${path.includes('?') ? '&' : '?'}from=${from}`, { method, headers: { 'content-type': 'application/json' }, ...(body !== undefined && { body: JSON.stringify(body) }) });
        return [res.status, await res.json() as never];
      };
      expect(await call(who, id)).toMatchObject([200, { book: { characterId: who, learned: { total: 1 } } }]);
      expect(await call(`${who}/items`, id)).toMatchObject([200, { total: 1, entries: [{ id: item.id }] }]);
      expect(await call(`${who}/experience?offset=1`, id)).toEqual([200, { total: 1, entries: [] }]);
      expect((await call(`${who}/items?offset=-1`, id))[0]).toBe(400);
      const told = vi.fn();
      getWorkerActivityService().on('changed', told);
      expect(await call(who, id, 'PATCH', { name: '  Pepper  Moon ' })).toMatchObject([200, { book: { name: 'Pepper Moon' } }]);
      expect(told).toHaveBeenCalledWith({ coordinator: id, worker: id });
      expect((await call(personOf(away)!, away, 'PATCH', { name: 'pepper moon' }))[0]).toBe(409);
      expect([(await call(who, id, 'PATCH', { name: ' ' }))[0], (await call(who, away, 'PATCH', { name: 'Salt' }))[0]]).toEqual([400, 404]);
      expect(await call(`${who}/items/${item.id}/material`, id)).toMatchObject([200, { state: 'current', text: 'Ease out' }]);
      for (const [path, method, body] of [[who], [`${who}/items/${item.id}/material`], [`${who}/items/${item.id}`, 'PATCH', { text: 'x' }], [`${who}/items/${item.id}/gist`, 'POST'], [`${who}/items/${item.id}`, 'DELETE']] as const) expect((await call(path, away, method, body))[0]).toBe(404);
      expect((await call(`${personOf(away)}/items/${item.id}`, id, 'DELETE'))[0]).toBe(404);
      expect((await call(`${who}/items/${item.id}`, id, 'PATCH', {}))[0]).toBe(400);
      expect(await call(`${who}/items/${item.id}`, id, 'PATCH', { text: 'How we ease' })).toMatchObject([200, { book: { learned: { entries: [{ text: 'How we ease', corrected: true }] } } }]);
      db().prepare('UPDATE character_items SET gist = ? WHERE item_id = ?').run(JSON.stringify({ text: 'Easing', limit: null }), item.id);
      // Nobody has turned summing up on here, so the one it has stays.
      expect(await call(`${who}/items/${item.id}/gist`, id, 'POST')).toEqual([200, { written: false, gist: { text: 'Easing', limit: null } }]);
      const next = conversation({ workingDirectory: other }), named = kept(id, { kind: 'reference', text: 'For the secret canary page', scope: 'repo', reference: { path: '.' } });
      const [status, answer] = await call(`${who}/items/${named.id}`, next, 'DELETE');
      expect([status, answer]).toEqual([409, { error: 'This can only be forgotten in the project it is from.' }]);
      expect((await call(`${who}/items/${named.id}`, id, 'DELETE'))[0]).toBe(200);
      expect(await call(`${who}/items/${item.id}`, id, 'DELETE')).toMatchObject([200, { book: { learned: { total: 0 }, belongings: [] } }]);
      expect(await call(`${who}/items/${item.id}/restore`, id, 'POST')).toMatchObject([200, { book: { learned: { entries: [{ text: 'How we ease' }] } } }]);
    } finally { server.close(); }
  });
});
