/**
 * Somebody who learned something in one session is who comes when related work
 * is given out, and what they kept is in front of them, true as of then.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RawEvent } from '../../src/session-history/types.js';
import type { WorkerRuntime } from '../../src/types/worker-events.js';
import type { SessionEvent } from '@liggi/agent-ui-harness/protocol';

const storedEvents = new Map<string, RawEvent[]>();
function log(sessionId: string, type: string, data: unknown): number {
  const events = storedEvents.get(sessionId) ?? [], seq = events.length + 1;
  storedEvents.set(sessionId, [...events, { conversationId: sessionId, sessionId, seq, runId: 'run', timestamp: Date.now(), type, data, meta: null } as unknown as RawEvent]);
  return seq;
}
const running = new Map<string, WorkerRuntime>();
vi.mock('../../src/harness/setup.js', () => ({ getHarnessSessionManager: () => ({}) }));
vi.mock('../../src/harness/harness-custom-events.js', () => ({
  appendCustomHarnessEvent: (_manager: unknown, sessionId: string, type: string, data: unknown) => ({ seq: log(sessionId, type, data) }),
}));
vi.mock('../../src/services/sessions/worker-runtime.js', () => ({ readWorkerRuntime: (id: string) => running.get(id) ?? 'exited' }));
vi.mock('../../src/session-history/repository.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...(await import('./fake-event-reads.js')).fakeEventReads((conversationId) => storedEvents.get(conversationId) ?? []),
}));

const { DatabaseProvider } = await import('../../src/services/infrastructure/database-provider.js');
const { SessionInfoService } = await import('../../src/services/sessions/session-info-service.js');
const { ConversationService } = await import('../../src/services/sessions/conversation-service.js');
const { forgetItem, correct } = await import('../../src/services/sessions/knowledge.js');
const { ConfigService } = await import('../../src/services/infrastructure/config-service.js');
const { backgroundTextClient } = await import('../../src/services/infrastructure/background-text-client.js');
const { __setGenerationOverridesForTests } = await import('../../src/services/infrastructure/generation-gates.js');
const { readGist, rewriteGist, writeGists } = await import('../../src/services/sessions/note-gists.js');
const { personOf, sittingsOf } = await import('../../src/services/sessions/people.js');
const { forgetRecentWork, whoComes } = await import('../../src/services/sessions/familiar-faces.js');
const { arrivesWith, buildPracticeNote, changeItem, everyonesHere, learnLesson, noteOffered, noteOpened, recall } = await import('../../src/services/sessions/practice.js');

let folder: string, sessions: InstanceType<typeof SessionInfoService>;
const conversation = (options: { coordinator?: boolean; pickedUpFrom?: string } = {}): string =>
  ConversationService.getInstance().createConversation({ workingDirectory: folder, provider: 'claude', providerSessionId: `p-${Math.random()}`, ...options }).conversationId;
const says = (id: string, text: string): number => log(id, 'input:sent', { text });
const putAway = async (id: string): Promise<void> => { await sessions.updateSessionInfo(id, { archived: true }); };
const events = (id: string, type: string): Record<string, unknown>[] => (storedEvents.get(id) ?? []).filter((event) => event.type === type).map(({ data }) => data as Record<string, unknown>);
/** Gives work out as `POST /api/conv/create` does, and says what the prompt had in it. */
function dispatch(front: string, task: string, options: { somebodyNew?: boolean; brief?: string; like?: string } = {}): { id: string; who: string; brings: string | null } {
  const id = conversation({ pickedUpFrom: front }), work = { task, brief: options.brief ?? task };
  const arrival = whoComes(id, { ...work, somebodyNew: options.somebodyNew, like: options.like });
  const brings = arrival && arrivesWith(id, arrival.characterId, arrival.because, work);
  says(id, work.brief);
  if (brings) noteOffered(id, brings.shown);
  return { id, who: personOf(id)!, brings: brings?.text ?? null };
}
const learns = (id: string, ...[kind, text, rest = {}]: [Parameters<typeof learnLesson>[1]['kind'], string, Partial<Parameters<typeof learnLesson>[1]>?]) => {
  const outcome = learnLesson(id, { kind, text, ...rest });
  if (outcome.status === 'refused') throw new Error(outcome.reason);
  return outcome.item;
};

let front: string;
beforeEach(async () => {
  storedEvents.clear();
  running.clear();
  forgetRecentWork();
  folder = fs.mkdtempSync(path.join(os.homedir(), '.lattice-practice-test-'));
  ConversationService.resetInstance();
  DatabaseProvider.resetInstance();
  sessions = new SessionInfoService(':memory:');
  await sessions.initialize();
  vi.spyOn(SessionInfoService, 'getInstance').mockReturnValue(sessions);
  front = conversation({ coordinator: true });
});
afterEach(() => {
  fs.rmSync(folder, { recursive: true, force: true });
  vi.restoreAllMocks();
  ConversationService.resetInstance();
  DatabaseProvider.resetInstance();
});

const RESTARTS = 'The nightly server restart is not the memory limit: the process sits at 400MB when it dies';
const AGAIN = 'The server restarted overnight again. Is it the memory limit?';

describe('coming back', () => {
  it('has whoever ruled something out come when it comes up again, in a new session, knowing it', async () => {
    const first = dispatch(front, 'Find out why the server restarts at night');
    expect(first.brings).toBeNull();
    const { id } = learns(first.id, 'ruled-out', RESTARTS);
    await putAway(first.id);
    const next = dispatch(front, AGAIN);
    expect(next.who).toBe(first.who);
    expect(next.brings).toMatch(new RegExp(`\\[${id}\\] You ruled out \\(.*\\): ${RESTARTS}`));
    expect(next.brings).toContain('you do not have those conversations');
    expect(dispatch(front, 'Rename the old photos by date').who).not.toBe(first.who);
  });

  it('has somebody new come while they are out, at work or not wanted', async () => {
    const first = dispatch(front, 'Find out why the server restarts at night');
    learns(first.id, 'ruled-out', RESTARTS);
    expect(dispatch(front, AGAIN).who).not.toBe(first.who);
    await putAway(first.id);
    running.set(first.id, 'working');
    expect(dispatch(front, AGAIN).who).not.toBe(first.who);
    running.clear();
    expect(dispatch(front, AGAIN, { somebodyNew: true }).who).not.toBe(first.who);
    expect(dispatch(front, AGAIN).who).toBe(first.who);
    // There now, so the next of the same has somebody else.
    expect(dispatch(front, AGAIN).who).not.toBe(first.who);
  });

  it('has whoever kept a method come for work that names nothing in common with it, when whoever dispatches sees the likeness', async () => {
    const first = dispatch(front, 'Tickets vanish from the late show at midnight');
    const { id } = learns(first.id, 'finding', 'The fault was at the edge: test one minute before a ticket expires and the minute it does');
    await putAway(first.id);
    const FOX = 'The fox animation jumps each time its loop starts over';
    expect(dispatch(front, FOX).who).not.toBe(first.who);
    expect(everyonesHere(front).map((item) => item.id)).toEqual([id]);
    const next = dispatch(front, FOX, { like: id });
    expect(next.who).toBe(first.who);
    expect(next.brings).toContain(`[${id}]`);
    // Out now, so the work goes ahead with somebody else.
    expect(dispatch(front, FOX, { like: id })).toMatchObject({ brings: null });
    await putAway(next.id);
    const elsewhere = conversation({ coordinator: true });
    expect(everyonesHere(elsewhere)).toEqual([]);
    expect(dispatch(elsewhere, FOX, { like: id }).who).not.toBe(first.who);
    forgetItem(id, front);
    expect(everyonesHere(front)).toEqual([]);
    expect(dispatch(front, FOX, { like: id }).who).not.toBe(first.who);
  });

  it('tells nobody in another project', async () => {
    const first = dispatch(front, 'Find out why the server restarts at night');
    learns(first.id, 'ruled-out', RESTARTS);
    await putAway(first.id);
    const other = dispatch(conversation({ coordinator: true }), AGAIN);
    expect(other).toMatchObject({ brings: null });
    expect(other.who).not.toBe(first.who);
  });
});

describe('coming back for work they did, having kept nothing that bears on it', () => {
  const STANDING = 'Local commits are fine. Do not push or deploy. Attach desktop and phone screenshots, run the unit tests, coordinate with whoever owns the server, and report the limits before activation.';
  const TIDES = 'Draw the tide gauge beside the lighthouse', TIDES_BRIEF = 'The lighthouse needs a tide gauge that rises and falls with the harbour water.';
  const AGAIN_TIDES = 'Repaint the lighthouse tide gauge for dusk', AGAIN_BRIEF = 'The tide gauge by the lighthouse is hard to see against the harbour water at dusk.';
  const OTHERS = ['invoice export', 'calendar sync', 'photo rename', 'search ranking', 'login throttle', 'backup rotation', 'voice memo', 'recipe import', 'font fallback', 'map tiles'];
  /** A worker as the route makes one, with its brief, its model and its task on record. */
  async function sent(from: string, task: string, brief: string, { model = 'claude-opus-5-6', hidden = false, ...asked }: { model?: string; hidden?: boolean; somebodyNew?: boolean; like?: string } = {}) {
    const { conversationId: id } = ConversationService.getInstance().createConversation({ workingDirectory: folder, provider: 'claude', providerSessionId: `p-${Math.random()}`, model, initialPrompt: `${brief}\n\n${STANDING}`, pickedUpFrom: from, archived: hidden });
    await sessions.updateSessionInfo(id, { archived: hidden });
    const work = { task, brief: `${brief}\n\n${STANDING}` }, arrival = whoComes(id, { ...work, ...asked }), brings = arrival && arrivesWith(id, arrival.characterId, arrival.because, work);
    const db = DatabaseProvider.getInstance().getDb(), seq = (db.prepare('SELECT COALESCE(MAX(seq), 0) + 1 FROM harness_events WHERE session_id = ?').pluck().get(from)) as number;
    db.prepare(`INSERT INTO harness_events (session_id, seq, run_id, timestamp, type, data) VALUES (?, ?, 'run', ?, 'worker:started', ?)`).run(from, seq, Date.now(), JSON.stringify({ worker: id, task }));
    says(id, work.brief);
    if (brings) noteOffered(id, brings.shown);
    return { id, who: personOf(id)!, arrival, brings: brings?.text ?? null };
  }
  let first: Awaited<ReturnType<typeof sent>>;
  beforeEach(async () => {
    const elsewhere = conversation({ coordinator: true });
    // Enough other work to tell what every brief says from what few do.
    for (const kind of ['Fix', 'Measure', 'Document', 'Simplify', 'Retire']) for (const about of OTHERS) await sent(elsewhere, `${kind} the ${about}`, `${kind} the ${about}, which some people find slow.`);
    first = await sent(front, TIDES, TIDES_BRIEF);
  });

  it('has whoever did it come, and nobody else who only had the same standing instructions', async () => {
    expect((await sent(front, AGAIN_TIDES, AGAIN_BRIEF)).who).not.toBe(first.who);
    await putAway(first.id);
    forgetRecentWork();
    expect((await sent(front, 'Speed up the invoice export', 'The invoice export takes an hour.')).arrival).toBeNull();
    const next = await sent(front, AGAIN_TIDES, AGAIN_BRIEF);
    expect(next).toMatchObject({ who: first.who, brings: null, arrival: { because: [] } });
    // There now, so the next of the same has somebody else.
    expect((await sent(front, AGAIN_TIDES, AGAIN_BRIEF)).who).not.toBe(first.who);
  });

  it('leaves them be for another project, another model, a check, fresh eyes, or somebody asked for by name', async () => {
    const { id: kept } = learns(first.id, 'finding', 'The kiosk printer jams on glossy card');
    await putAway(first.id);
    const newcomer = async (...args: Parameters<typeof sent>): Promise<void> => { const { arrival, who, id } = await sent(...args); expect(arrival).toBeNull(); expect(who).not.toBe(first.who); await putAway(id); };
    await newcomer(conversation({ coordinator: true }), AGAIN_TIDES, AGAIN_BRIEF);
    await newcomer(front, AGAIN_TIDES, AGAIN_BRIEF, { model: 'claude-opus-5-5' });
    // Each newcomer to this project has now done it too, so these are kept from everybody by what they ask for.
    await newcomer(front, AGAIN_TIDES, AGAIN_BRIEF, { hidden: true });
    await newcomer(front, AGAIN_TIDES, AGAIN_BRIEF, { somebodyNew: true });
    await newcomer(front, `${AGAIN_TIDES}, independently`, AGAIN_BRIEF);
    await newcomer(front, AGAIN_TIDES, `Give a second opinion. ${AGAIN_BRIEF}`);
    running.set(first.id, 'working');
    await newcomer(front, AGAIN_TIDES, AGAIN_BRIEF, { like: kept });
  });

  it('gives them nothing they had kept, then or later, but for what they learn there', async () => {
    const PRINTER = 'The kiosk printer jams on glossy card, so feed it matt card', { id: old } = learns(first.id, 'finding', PRINTER, { because: 'three jams in a row' });
    await putAway(first.id);
    const { id, who, brings } = await sent(front, AGAIN_TIDES, AGAIN_BRIEF);
    expect(who).toBe(first.who);
    expect(brings).toBeNull();
    const ABOUT = 'The kiosk printer jams on glossy card again. Which card should we feed it?';
    says(id, ABOUT);
    expect(buildPracticeNote(id, ABOUT)).toBe('');
    expect(recall(id)).toEqual({ items: [] });
    expect(recall(id, old)).toBeNull();
    expect(changeItem(id, old, { do: 'used' })).toBeNull();
    expect(events(id, 'character:offered').concat(events(id, 'character:consulted'))).toEqual([]);
    // Finding out the same again is theirs to keep, and doesn't hand them the first time.
    const again = learns(id, 'finding', PRINTER);
    expect(again).toMatchObject({ because: null, on: { conversationId: id } });
    expect(again.id).not.toBe(old);
    expect(recall(id)).toMatchObject({ items: [{ id: again.id }] });
    expect(buildPracticeNote(id, ABOUT)).toBe('');
    await putAway(id);
    // Somebody who comes for what they kept still has all of it.
    const noted = await sent(front, 'Find out why the kiosk printer jams on glossy card', 'It jams.');
    expect(noted.who).toBe(first.who);
    expect(noted.brings).toContain(`[${old}]`);
    expect((recall(noted.id) as { items: unknown[] }).items).toHaveLength(2);
  });
});

describe('later messages', () => {
  it('adds nothing when nothing moved, takes back what was forgotten without repeating it, and puts right what was corrected', async () => {
    const first = dispatch(front, 'Find out why the server restarts at night');
    const wrong = learns(first.id, 'ruled-out', RESTARTS), socket = learns(first.id, 'finding', 'launchd restarts the server when its socket file is removed at night');
    await putAway(first.id);
    const { id } = dispatch(front, `${AGAIN} Or the socket file?`);
    expect(buildPracticeNote(id, 'Thanks, carry on')).toBe('');
    forgetItem(wrong.id, id);
    correct(socket.id, id, { text: 'systemd restarts the server when its socket file is removed' });
    const note = buildPracticeNote(id, 'Carry on');
    expect(note).toContain(`Taken back, so leave it out of your work from here on: [${wrong.id}]`);
    expect(note).not.toContain('400MB');
    expect(note).toContain('systemd restarts the server');
    expect(buildPracticeNote(id, 'Carry on')).toBe('');
  });

  it('finds what bears on a message when the work turns to it, and gives it again after a compaction', () => {
    const solo = conversation();
    says(solo, 'The clipped panel should have been opened at phone width');
    const wanted = learns(solo, 'preference', 'On the inbox panel, they wanted it opened at phone width before it was handed over');
    says(solo, 'Now rename the photos');
    expect(buildPracticeNote(solo, 'Now rename the photos')).toBe('');
    log(solo, 'turn:end', { compact: true });
    expect(buildPracticeNote(solo, 'Go on')).toContain(`[${wanted.id}]`);
    expect(buildPracticeNote(solo, 'Go on')).toBe('');
  });
});

describe('going to it', () => {
  it('gives a reference as it is now, and says that it changed or is gone', async () => {
    const file = path.join(folder, 'design-principles.md');
    fs.writeFileSync(file, 'Narrow strips, one line each.');
    const first = dispatch(front, 'Design the inbox panel');
    const { id: item } = learns(first.id, 'reference', 'Design principles for panels and the inbox', { reference: file });
    await putAway(first.id);
    fs.writeFileSync(file, 'Narrow strips, two lines each.');
    const next = dispatch(front, 'Redesign the inbox panel');
    expect(next.brings).toContain('[changed since you last opened it]');
    // Being given it is not opening it.
    expect(events(next.id, 'character:consulted')).toEqual([]);
    expect(recall(next.id, item)).toMatchObject({ material: { text: 'Narrow strips, two lines each.' } });
    expect(events(next.id, 'character:consulted')).toMatchObject([{ itemId: item, use: 'opened', outcome: 'changed' }]);
    fs.rmSync(file);
    recall(next.id, item);
    expect(events(next.id, 'character:consulted').at(-1)).toMatchObject({ outcome: 'missing' });
  });

  it('counts reading the file from its path, and not some other file', async () => {
    const file = path.join(folder, 'design-principles.md');
    fs.writeFileSync(file, 'Narrow strips.');
    const first = dispatch(front, 'Design the inbox panel');
    const { id: item } = learns(first.id, 'reference', 'Design principles for panels and the inbox', { reference: file });
    await putAway(first.id);
    const { id } = dispatch(front, 'Redesign the inbox panel');
    const reads = async (file_path: string): Promise<void> => {
      noteOpened({ type: 'content', sessionId: id, seq: 99, data: { blocks: [{ type: 'tool_use', name: 'Read', input: { file_path } }] } } as unknown as SessionEvent);
      await new Promise((resolve) => { setImmediate(resolve); });
    };
    await reads(path.join(folder, 'other.md'));
    expect(events(id, 'character:consulted')).toEqual([]);
    await reads(events(id, 'character:offered').length ? (recall(id) as { items: { reference: { path: string } }[] }).items[0].reference.path : '');
    expect(events(id, 'character:consulted')).toMatchObject([{ itemId: item, use: 'opened' }]);
  });
});

describe('learning', () => {
  it('keeps nothing from a message that isn’t there, and lets nobody change what isn’t theirs', () => {
    const solo = conversation(), other = conversation();
    expect(learnLesson(solo, { kind: 'finding', text: 'The tide table is in feet' })).toMatchObject({ code: 'no-source' });
    says(solo, 'Look at the tides');
    expect(learnLesson(solo, { kind: 'finding', text: 'The tide table is in feet', messageId: 'h-40' })).toMatchObject({ code: 'no-source' });
    const { id } = learns(solo, 'finding', 'The tide table is in feet');
    says(other, 'Hello');
    expect(changeItem(other, id, { do: 'retire', because: 'no' })).toBeNull();
    expect(changeItem(solo, id, { do: 'retire', because: 'It is in metres' })).not.toBeNull();
  });
});

describe('what the user wanted', () => {
  const POSTER = 'On the foyer poster, they found three typefaces too busy and kept one';
  const SAID = 'Three typefaces is too busy on a poster.';
  const WINTER = 'Design a poster for the winter season, with its typefaces';
  /** Feedback given to the coordinator, on the work of a worker who has been put away. */
  const learnt = async (rest: Partial<Parameters<typeof learnLesson>[1]> = {}): Promise<{ who: string; id: string }> => {
    const first = dispatch(front, 'Design the foyer poster');
    await putAway(first.id);
    says(front, `Nice work. ${SAID} Can we keep one?`);
    return { who: first.who, id: learns(first.id, 'preference', POSTER, { said: SAID, ...rest }).id };
  };

  it('reaches a worker given related work, as something said once with its circumstances, and nobody given other work', async () => {
    const { who, id } = await learnt();
    const other = dispatch(front, 'Work out why the ticket export takes an hour', { brief: 'The ticket export takes an hour. Find out why. The foyer poster is somebody else’s, so leave that and its typefaces alone.' });
    expect(other).toMatchObject({ brings: null });
    expect(other.who).not.toBe(who);
    const next = dispatch(front, WINTER);
    expect(next.who).toBe(who);
    expect(next.brings).toContain(`[${id}] `);
    expect(next.brings).toMatch(/said, of that one piece of work \(/);
    expect(next.brings).toContain(`${POSTER} Their words: “${SAID}”`);
    expect(next.brings).toContain('comes first');
  });

  it('is only what somebody understood, where no message says it in whole sentences or more than one does', async () => {
    const first = dispatch(front, 'Design the foyer poster');
    says(front, 'I would not say three typefaces is too busy on a poster, or that posters are bad.');
    expect(learns(first.id, 'preference', POSTER, { said: SAID, lasting: true })).toMatchObject({ said: null, lasting: false });
    says(front, 'Yes, keep one.');
    says(front, 'Yes, keep one.');
    expect(learns(first.id, 'preference', 'On the foyer poster, they kept one typeface', { said: 'Yes, keep one.' })).toMatchObject({ said: null });
    await putAway(first.id);
    expect(dispatch(front, WINTER).brings).toContain('As you understood it, ');
  });

  it('reaches another project only once they share it, and is then not called a guess', async () => {
    fs.mkdirSync(path.join(folder, '.git'));
    const first = dispatch(front, 'Design the foyer poster'), { id } = learns(first.id, 'preference', POSTER, { scope: 'repo' });
    await putAway(first.id);
    const elsewhere = conversation({ coordinator: true });
    const before = dispatch(elsewhere, WINTER);
    expect(before.brings).toBeNull();
    expect(correct(id, front, { scope: 'repo' })).toMatchObject({ ok: true });
    const { brings } = dispatch(elsewhere, WINTER);
    expect(brings).toContain('shared this from other work, of that one piece of work');
    expect(brings).not.toContain('As you understood it');
  });

  it('gives way to what they say later, and leaves other things alone', async () => {
    const { who, id } = await learnt(), first = sittingsOf(who).at(-1)!, LATER = 'Use as many typefaces as you like on a poster from now on.';
    const badge = learns(first, 'finding', 'On the staff badge, the foyer printer cuts off anything within 4mm of the edge');
    says(front, LATER);
    const newer = learns(first, 'preference', 'For the winter poster, they were glad of several typefaces, and of later posters too', { said: LATER, lasting: true, replaces: id });
    expect(newer).toMatchObject({ lasting: true, scope: 'project' });
    const known = (recall(first) as { items: { id: string }[] }).items.map((item) => item.id);
    expect(known.sort()).toEqual([newer.id, badge.id].sort());
  });

  it('is not put in front of anybody once forgotten, and cannot be kept again from the same words', async () => {
    const { who, id } = await learnt();
    forgetItem(id, front);
    const next = dispatch(front, WINTER);
    expect(next).toMatchObject({ brings: null });
    expect(next.who).not.toBe(who);
    expect(learnLesson(next.id, { kind: 'preference', text: POSTER, said: SAID })).toMatchObject({ status: 'refused' });
  });

  it('puts three at most in front of somebody who knows forty such things', async () => {
    const first = dispatch(front, 'Design the foyer poster');
    for (let i = 0; i < 40; i += 1) learns(first.id, 'finding', `The foyer poster printer needs its typefaces embedded, case ${i}`);
    await putAway(first.id);
    expect(dispatch(front, WINTER).brings!.match(/^- \[/gm)).toHaveLength(3);
  });
});

describe('what a long note comes to', () => {
  const NOTE = 'Ferry times (26 Dec 2026, ~/atlas/ferries/compare): the operator’s table matched the harbour’s on 58 of 78 sailings and missed the winter Sundays, by one reader’s count. Median lookup 165 ms. Not tried on the printed map.';
  const MISSES = 'The operator’s table misses the winter Sundays';
  const said = (finding: string, limit = 'none', quoted = 'none'): string => `Meaning: One table was held against another.\nFinding: ${finding}\nQuoted: ${quoted}\nLimit: ${limit}`;
  const answers = (...texts: string[]) => {
    const create = vi.fn(async (_request: { system: string; messages: { content: unknown }[] }) => ({ model: 'test', content: [{ type: 'text', text: texts.shift() ?? '' }], usage: {} }) as never);
    vi.spyOn(backgroundTextClient, 'getClient').mockReturnValue({ messages: { create } });
    return create;
  };
  const now = (id: string, itemId: string) => (recall(id) as { items: { id: string; text: string; gist: unknown }[] }).items.find((item) => item.id === itemId)!;
  const use = (config: object): void => { vi.spyOn(ConfigService, 'getInstance').mockReturnValue({ getConfig: () => config } as never); };
  beforeEach(() => { __setGenerationOverridesForTests({ noteGists: true }); use({}); });
  afterEach(() => { __setGenerationOverridesForTests(null); });

  it('is written once from the note, which stays as it was and is all that agents are given', async () => {
    const create = answers(said('the operator’s table misses the winter Sundays.', 'one reader’s count, not tried on the printed map', '"by one reader\'s count" / Not tried on the printed map'));
    const { id } = dispatch(front, 'Check the ferry times'), note = learns(id, 'finding', NOTE), short = learns(id, 'finding', 'The harbour prints its own table');
    await writeGists();
    expect(create).toHaveBeenCalledTimes(1);
    expect(now(id, note.id)).toMatchObject({ text: NOTE, gist: { text: 'The operator’s table misses the winter Sundays', limit: 'One reader’s count, not tried on the printed map' } });
    expect(now(id, short.id).gist).toBeNull();
    await putAway(id);
    const { brings } = dispatch(front, 'Compare the ferry sailings with the harbour table');
    expect(brings).toContain(NOTE);
    expect(brings).not.toContain('misses the winter');
  });

  it('is dropped with the words it was written from, and one for words since put right is never kept', async () => {
    let finish = (): void => {};
    const { id } = dispatch(front, 'Check the ferry times'), create = answers(said(MISSES));
    const note = learns(id, 'finding', NOTE);
    await writeGists();
    expect(now(id, note.id).gist).toEqual({ text: 'The operator’s table misses the winter Sundays', limit: null });
    correct(note.id, id, { text: `${NOTE} The Sundays were put right since.` });
    expect(now(id, note.id).gist).toBeNull();
    create.mockImplementationOnce(() => new Promise((resolve) => { finish = () => { resolve({ model: 'test', content: [{ type: 'text', text: said('The Sundays were put right') }], usage: {} } as never); }; }));
    const written = writeGists();
    await vi.waitFor(() => { expect(create).toHaveBeenCalledTimes(2); });
    correct(note.id, id, { text: 'The Sundays are still wrong' });
    finish();
    await written;
    expect(now(id, note.id)).toMatchObject({ text: 'The Sundays are still wrong', gist: null });
  });

  it('is written from the note’s own words alone, since it goes wherever they may be read', async () => {
    const create = answers(said('The Dunmore table misses the winter Sundays'), said(MISSES));
    const { id } = dispatch(front, 'Check the ferry times'), wanted = 'Leave Aunt Orla out of it.';
    says(id, wanted);
    const note = learns(id, 'preference', NOTE, { because: 'Dunmore pier has its own table', said: wanted });
    expect(note).toMatchObject({ because: 'Dunmore pier has its own table', said: wanted });
    await writeGists();
    // A name that is only in why they have it is one the note doesn't have.
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[0][0].messages[0].content).toBe(NOTE);
    expect(create.mock.calls[0][0].system).not.toMatch(/Dunmore|Orla/);
    expect(now(id, note.id).gist).toEqual({ text: 'The operator’s table misses the winter Sundays', limit: null });
  });

  it('is written by Claude Sonnet on the Anthropic API, and by nothing else a setting names', async () => {
    const create = answers(said(MISSES));
    learns(dispatch(front, 'Check the ferry times').id, 'finding', NOTE);
    for (const config of [
      { backgroundInference: { provider: 'chatgpt-plan', model: 'sol' } },
      { backgroundInference: { provider: 'endpoint', endpointId: 'mine' } },
      { backgroundInference: { provider: 'anthropic-api', jobs: { noteGists: { provider: 'endpoint', endpointId: 'mine', model: 'claude-sonnet-5' } } } },
      { anthropic: { models: { generation: 'claude-opus-5-6' } } },
    ]) {
      use(config);
      await writeGists();
    }
    expect(create).not.toHaveBeenCalled();
    // Its own route decides, whatever the others take.
    use({ backgroundInference: { provider: 'chatgpt-plan', model: 'sol', jobs: { workerReportSummary: { provider: 'anthropic-api', model: 'claude-haiku-5-5' }, noteGists: { provider: 'anthropic-api', model: 'claude-sonnet-5' } } } });
    await writeGists();
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0]).toMatchObject({ model: 'claude-sonnet-5' });
  });

  it('is off unless it is turned on, whatever the report summaries are', async () => {
    __setGenerationOverridesForTests({ workerReportSummary: true });
    const create = answers();
    learns(dispatch(front, 'Check the ferry times').id, 'finding', NOTE);
    await writeGists();
    expect(create).not.toHaveBeenCalled();
    const { isGenerationEnabled } = await import('../../src/services/infrastructure/generation-gates.js');
    expect(isGenerationEnabled('noteGists')).toBe(false);
  });

  it('looks again before each send, so what was forgotten, put right or turned off meanwhile stays here', async () => {
    const { id } = dispatch(front, 'Check the ferry times');
    __setGenerationOverridesForTests({ noteGists: false });
    const [first, forgotten, changed, last] = ['First', 'Second', 'Third', 'Fourth'].map((which) => learns(id, 'finding', `${which}. ${NOTE}`));
    __setGenerationOverridesForTests({ noteGists: true });
    const create = answers();
    // While the first is being written the others are waiting, and its own second try is still to come.
    create.mockImplementationOnce(async () => {
      forgetItem(forgotten.id, id);
      correct(changed.id, id, { text: 'The Sundays are right now' });
      correct(first.id, id, { text: 'And so are the Saturdays' });
      return { model: 'test', content: [{ type: 'text', text: 'Not four lines' }], usage: {} } as never;
    });
    create.mockImplementationOnce(async () => {
      __setGenerationOverridesForTests({ noteGists: false });
      return { model: 'test', content: [{ type: 'text', text: 'Not four lines' }], usage: {} } as never;
    });
    await writeGists();
    expect(create.mock.calls.map(([{ messages }]) => messages[0].content)).toEqual([`First. ${NOTE}`, `Fourth. ${NOTE}`]);
    expect(now(id, last.id).gist).toBeNull();
  });

  it('has nothing in it the note hasn’t, and is asked for once more before the note does without', async () => {
    expect(readGist(said('The table missed 12 sailings'), NOTE)).toEqual({ wrong: expect.stringContaining('12') });
    expect(readGist(said('The Admiralty table is best'), NOTE)).toEqual({ wrong: expect.stringContaining('Admiralty') });
    expect(readGist(said(`The table ${'often '.repeat(30)}misses`), NOTE)).toEqual({ wrong: expect.stringContaining('too long') });
    expect(readGist('Only one line', NOTE)).toEqual({ wrong: expect.stringContaining('label') });
    // A limit is one the note gives, in words that are there to be found.
    expect(readGist(said(MISSES, 'Only a small sample'), NOTE)).toEqual({ wrong: expect.stringContaining('copied exactly') });
    expect(readGist(said(MISSES, 'Only a small sample', 'a small sample'), NOTE)).toEqual({ wrong: expect.stringContaining('copied exactly') });
    const create = answers(said('The Admiralty table is best'), 'x'.repeat(200));
    const { id } = dispatch(front, 'Check the ferry times'), note = learns(id, 'finding', NOTE);
    await writeGists(note.id);
    expect(create.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(create.mock.calls[1][0].messages[2].content).toContain('Admiralty');
    expect(now(id, note.id)).toMatchObject({ text: NOTE, gist: null });
  });

  it('is written again for one note when asked, and the one it had stays until there is a better', async () => {
    const { id } = dispatch(front, 'Check the ferry times'), create = answers(said('The harbour is right'), said('The Sundays are off'), 'x', 'x', said(MISSES));
    const other = learns(id, 'finding', `Again. ${NOTE}`), note = learns(id, 'finding', NOTE);
    await writeGists();
    const [others, first] = [now(id, other.id).gist, now(id, note.id).gist];
    expect(first).not.toBeNull();
    expect(await rewriteGist(note.id)).toBe(false);
    expect(now(id, note.id).gist).toEqual(first);
    expect(await rewriteGist(note.id)).toBe(true);
    expect(now(id, note.id).gist).toEqual({ text: MISSES, limit: null });
    expect(now(id, other.id).gist).toEqual(others);
    expect(create).toHaveBeenCalledTimes(5);
    __setGenerationOverridesForTests({ noteGists: false });
    expect(await rewriteGist(note.id)).toBe(false);
    __setGenerationOverridesForTests({ noteGists: true });
    forgetItem(note.id, id);
    expect(await rewriteGist(note.id)).toBe(false);
    expect(create).toHaveBeenCalledTimes(5);
  });
});
