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
