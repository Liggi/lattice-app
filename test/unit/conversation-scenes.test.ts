import { describe, expect, it } from 'vitest';
import type { SessionEvent } from '@liggi/agent-ui-harness/protocol';
import type { WorkerCardState } from '../../src/types/worker-events';
import { activityOf, settle } from '../../src/utils/work-activity';
import { standing } from '../../src/web/chat/components/Visualiser/Crew/actors';
import { hides, type Screen } from '../../src/web/chat/components/Visualiser/Crew/cast';
import { onlySentOut, turnActivity } from '../../src/web/chat/components/Visualiser/Scenes/activity';
import { doingWords } from '../../src/web/chat/components/Visualiser/Scenes/Doing';
import { bearingOf, placeWorkers } from '../../src/web/chat/components/Visualiser/Scenes/people';
import { carryCard, placeCard, type Figure } from '../../src/web/chat/components/Visualiser/Scenes/place-card';
import { groundFor } from '../../src/web/chat/components/Visualiser/Walking/ground';
import { newsFrom } from '../../src/web/chat/components/Visualiser/Together/news';
import { near } from '../../src/web/chat/components/Visualiser/Walking/route';
import { schedule } from '../../src/web/chat/components/Visualiser/Walking/trip';
import type { PendingInput, RenderItem } from '../../src/web/chat/hooks/useHarnessSession';
import type { ChatMessage } from '../../src/web/chat/types';
import { linesOf } from '../../src/web/chat/project/said';
import { clearAt, flightAt, liftsAt, rideAt } from '../../src/web/chat/components/Visualiser/Arrivals/ride';
import { createCompany, EDGE, type Company, type Member } from '../../src/web/chat/components/Visualiser/Together/company';

const worker = (n: number, over: Partial<WorkerCardState> = {}): WorkerCardState => ({
  worker: `conv-${n}`, provider: 'claude', model: null, task: `Task ${n}`, thread: null, startedAt: n, phase: 'working', question: null, since: n,
  contextTokens: null, archived: false, reportReached: true, runtime: 'working', activity: null, ...over,
});

describe('placeWorkers', () => {
  it('shows whoever the server gave a place, by who they are to look at, and counts the rest', () => {
    const workers = [worker(0, { station: { look: 1, place: 12, doing: 'make' } }), worker(1, { station: null }), worker(2, { station: null, archived: true })];
    const { at, more } = placeWorkers(workers);
    expect([...at]).toEqual([[1, { worker: workers[0], station: workers[0].station }]]);
    expect(more).toBe(1);
    expect(placeWorkers([])).toEqual({ at: new Map(), more: 0 });
  });

  it('has everyone where they start when an older server says nothing about places', () => {
    const team = Array.from({ length: 15 }, (_, n) => worker(n, n > 11 ? { activity: 'Testing the composer' } : { phase: 'reported', runtime: 'idle' }));
    const { at, more } = placeWorkers(team);
    expect([at.size, more]).toEqual([12, 3]);
    expect([...at].every(([look, { station }]) => look === station.place)).toBe(true);
    expect([...at.values()].filter(({ station }) => station.doing === 'check').map(({ worker: { worker: id } }) => id)).toEqual(['conv-12', 'conv-13', 'conv-14']);
    const [first, second] = [placeWorkers(team.slice(0, 5)), placeWorkers(team.slice(0, 5).map((each, n) => ({ ...each, archived: n === 2 })))];
    expect([...second.at.keys()]).toEqual([...first.at.keys()].filter((_, n) => n !== 2));
  });
});

describe('bearingOf', () => {
  it('shows only a running worker at work, and never an unknown one as stopped', () => {
    expect(bearingOf(worker(0))).toBe('working');
    expect(bearingOf(worker(0, { runtime: 'exited' }))).toBe('resting');
    expect(bearingOf(worker(0, { phase: 'reported', runtime: 'idle' }))).toBe('resting');
    expect(bearingOf(worker(0, { phase: 'reported', runtime: 'idle', pendingWork: 'subagent' }))).toBe('working');
    expect(bearingOf(worker(0, { phase: 'asked', runtime: 'idle' }))).toBe('waiting');
    expect(bearingOf(worker(0, { phase: 'reported', runtime: 'idle', waitingOn: 'the build' }))).toBe('waiting');
    expect(bearingOf(worker(0, { runtime: 'unknown' }))).toBe('unknown');
    expect(bearingOf(worker(0, { runtime: undefined }))).toBe('unknown');
  });
});

describe('what the bubble shows', () => {
  it('follows the verb the words open with, and shows nothing when they are unclear', () => {
    expect(['Testing the composer', 'Writing the summary', 'Trimming the copy', 'Comparing two charts', 'Tracing a crash', 'Re-reading the notes'].map(activityOf))
      .toEqual(['check', 'make', 'make', 'weigh', 'look', 'read']);
    expect(['Waiting for the build', 'Starting the server', 'Merging to main', 'Check out the main branch', '', null].map(activityOf)).toEqual(Array(6).fill(undefined));
  });

  it('changes on the second step of a new kind, so one look before an edit shows nothing new', () => {
    expect(settle(['read'])).toBeUndefined();
    expect(settle(['read', 'read', 'make'])).toBe('read');
    expect(settle(['read', 'read', 'make', undefined, 'make'])).toBe('make');
    expect(settle(['read', 'read', 'direct'])).toBe('direct');
  });

  it('takes only this turn’s own steps', () => {
    const event = (type: string, data: unknown = {}): SessionEvent => ({ type, data }) as SessionEvent;
    const uses = (name: string, input: unknown, parentToolUseId: string | null = null): SessionEvent[] =>
      [1, 2].map(() => event('content', { blocks: [{ type: 'tool_use', name, input }], parentToolUseId }));
    const reads = uses('Read', { file_path: 'a.md' });
    const edits = uses('Edit', { file_path: 'a.md' });
    expect(turnActivity([...edits, event('turn:end'), ...reads])).toBe('read');
    expect(turnActivity([...edits, event('turn:end')])).toBeUndefined();
    expect(turnActivity([...edits, event('turn:end', { compact: true })])).toBe('make');
    expect(turnActivity([...reads, ...uses('Edit', { file_path: 'a.md' }, 'a-subagent')])).toBe('read');
  });

  it('shows reading and switching branch for what they are, and a check from its second step', () => {
    const runs = (command: string, description?: string): SessionEvent => ({ type: 'content', data: { blocks: [{ type: 'tool_use', name: 'Bash', input: { command, description } }] } }) as SessionEvent;
    const reads = [runs('cat test/README.md'), runs('rg TODO test/')], branch = runs('git checkout main', 'Check out main');
    expect(turnActivity([branch, branch])).toBeUndefined();
    expect(turnActivity([...reads, branch])).toBe('read');
    expect(turnActivity([...reads, runs('pnpm test')])).toBe('read');
    expect(turnActivity([...reads, runs('sed -i "" s/a/b/ a.ts && pnpm test'), branch, runs('pnpm typecheck')])).toBe('check');
  });

  it('knows a coordinator who has only just sent somebody out from one with other work in hand', () => {
    const event = (type: string, data: unknown = {}): SessionEvent => ({ type, data }) as SessionEvent;
    const uses = (id: string, name: string, input: unknown): SessionEvent => event('content', { blocks: [{ type: 'tool_use', id, name, input }] });
    const back = (id: string): SessionEvent => event('result', { blocks: [{ type: 'tool_result', tool_use_id: id }] });
    const sends = uses('send', 'Bash', { command: 'lattice session new --project /tmp/kite "Mend the kite"' }), started = event('worker:started');
    const asked = event('input:sent'), reads = uses('read', 'Read', { file_path: 'a.md' }), tests = uses('test', 'Bash', { command: 'pnpm test' });
    expect(onlySentOut([asked, reads, back('read'), sends, started], new Map())).toBe(true);
    expect(onlySentOut([asked, sends, started, back('send'), event('content', { blocks: [{ type: 'text', text: 'It is on its way.' }] })], new Map())).toBe(true);
    expect(onlySentOut([asked, sends, started, back('send'), reads], new Map())).toBe(false);
    expect(onlySentOut([asked, tests, sends, started, back('send')], new Map())).toBe(false);
    expect(onlySentOut([sends, started, asked, event('content', { blocks: [] })], new Map())).toBe(false);
  });

  it('counts a message as sending somebody out only when it brought them back', () => {
    const event = (type: string, timestamp: number, data: unknown = {}): SessionEvent => ({ type, timestamp, data }) as SessionEvent;
    const turn = [
      event('input:sent', 100),
      event('content', 110, { blocks: [{ type: 'tool_use', id: 'send', name: 'Bash', input: { command: 'lattice session send conv-1 "Mend the kite"' } }] }),
      event('worker:answered', 121, { worker: 'conv-1' }),
    ];
    expect(onlySentOut(turn, new Map([['conv-1', 120]]))).toBe(true);
    expect(onlySentOut(turn, new Map([['conv-1', 60]]))).toBe(false);
    expect(onlySentOut(turn, new Map([['conv-2', 120]]))).toBe(false);
  });
});

describe('linesOf', () => {
  const message = (id: string, type: 'user' | 'assistant', more: Partial<ChatMessage> = {}): RenderItem => ({ kind: 'message', message: { id, messageId: id, type, content: id, timestamp: '', ...more } }) as RenderItem;
  const pending = (seq: number, more: Partial<PendingInput> = {}): PendingInput => ({ inputEvent: { seq, timestamp: 0 }, text: `m${seq}`, undeliverable: null, ...more }) as PendingInput;

  it('has what the two of them said, and leaves out other agents, subagents and steps', () => {
    const steps = [{ type: 'tool_use', id: 't', name: 'Read', input: {} }] as unknown as ChatMessage['content'];
    const items = [message('h-1', 'user'), message('steps', 'assistant', { content: steps }), message('sub', 'assistant', { parentToolUseId: 't' }), message('h-2', 'user', { attribution: { sender: 'a worker', passedOn: false } }), message('a', 'assistant')];
    expect(linesOf(items, []).map(({ id, by }) => [id, by])).toEqual([['h-1', 'you'], ['a', 'them']]);
  });

  it('marks the user’s own that nobody has read, with why if it couldn’t be handed over', () => {
    const lines = linesOf([], [pending(4), pending(5, { undeliverable: 'It stopped' }), pending(6, { attribution: { sender: 'a worker', passedOn: false } }), pending(7, { unsettled: 'x' })]);
    expect(lines.map(({ id, waits }) => [id, waits])).toEqual([['h-4', { why: null }], ['h-5', { why: 'It stopped' }]]);
  });

  it('shows an answer once while it is handed over in Lattice’s words', () => {
    const answer = message('h-1', 'user', { content: 'Leave them off', decisionAnswer: { decisionId: 'times', inboxId: 'x' } });
    const handed = 'Sam answered your question "Which times?": Leave them off';
    expect(linesOf([answer, message('a', 'assistant'), message('h-2', 'user', { content: handed })], [pending(3, { text: handed })]).map(({ id }) => id)).toEqual(['h-1', 'a']);
  });
});

describe('createCompany', () => {
  const harbour = groundFor(false, false);
  const working: Member = { who: 1, place: 1, bearing: 'working', activity: 'read' };
  const only = (company: Company, sec: number | null) => company.parts(sec)[0];
  const at = (ground: typeof harbour, { place, ...how }: Member): { x: number; y: number } => {
    const [x, y] = ground.spots[place], [dx, dy] = standing({ place, ...how }, ground.phone, ground.moon);
    return { x: x + dx, y: y + dy };
  };

  it('walks someone to a new place, and has them at work there', () => {
    const company = createCompany(harbour), moved: Member = { ...working, place: 12, activity: 'make' };
    company.update([working], 0, true);
    expect(only(company, 0)).toMatchObject({ ...at(harbour, working), tool: 'ledger', activity: 'read' });
    company.update([moved], 2, false);
    expect(only(company, 2)).toMatchObject(at(harbour, working));
    expect(only(company, 6)).toMatchObject({ place: -1, activity: undefined, tool: undefined });
    expect(only(company, 6).step).toBeDefined();
    expect(only(company, 24)).toMatchObject({ ...at(harbour, moved), place: 12, activity: 'make' });
    expect(only(company, 24).step).toBeUndefined();
  });

  it('steps back from the work at once when it ends', () => {
    const company = createCompany(harbour), done: Member = { who: 5, place: 5, bearing: 'resting' };
    company.update([{ who: 5, place: 5, bearing: 'working', activity: 'make' }], 0, true);
    company.update([done], 10, false);
    expect(only(company, 10.3)).toMatchObject({ activity: undefined, tool: undefined });
    expect(only(company, 10.3).step).toBeDefined();
    expect(only(company, 12)).toMatchObject(at(harbour, done));
    expect(only(company, 12).step).toBeUndefined();
  });

  it('shows a change nobody watched as already over', () => {
    const company = createCompany(harbour), moved: Member = { ...working, place: 12 };
    company.update([working], 0, true);
    company.update([moved], 10, true);
    expect(only(company, 10)).toMatchObject(at(harbour, moved));
    expect(only(company, 10).step).toBeUndefined();
    expect(only(company, null)).toMatchObject(at(harbour, moved));
  });

  it.each([['harbour', false, false], ['harbour on a phone', false, true], ['Moon', true, false], ['Moon on a phone', true, true]])('brings the coordinator over to talk and back to their work in the %s', (_, moon, phone) => {
    const { spots } = groundFor(moon, phone), company = createCompany(groundFor(moon, phone));
    const host: Member = { who: 0, place: 0, bearing: 'working', activity: 'direct' }, over: Member = { ...host, place: EDGE };
    company.update([host], 0, true);
    company.update([{ ...over, talk: 'hear' }], 10, false);
    // Hearing something on the way raises a hand. Saying something waits until they are there.
    expect(only(company, 12)).toMatchObject({ place: -1, back: 0, act: { kind: 'hear' } });
    company.update([{ ...over, talk: 'speak' }], 12, false);
    expect(only(company, 12).act).toBeUndefined();
    expect(only(company, 20)).toMatchObject({ x: spots[EDGE][0], place: EDGE, back: 0, act: { kind: 'speak' } });
    company.update([host], 20, false);
    expect(only(company, 22)).toMatchObject({ place: -1, back: 0 });
    expect(only(company, 30)).toMatchObject({ x: spots[0][0], place: 0, activity: 'direct' });
  });

  it.each([['harbour', false, false], ['harbour on a phone', false, true], ['Moon', true, false], ['Moon on a phone', true, true]])('has someone in front of the bench at their own place before they stop there in the %s', (_, moon, phone) => {
    const ground = groundFor(moon, phone), company = createCompany(ground), there: Member = { ...working, place: 4 };
    const { x0, x1, y1 } = ground.things.find(({ name }) => name === 'bench')!, bench = { y: y1, x0, y0: y1 - 15, shape: { w: x1 - x0, h: 15 } } as Screen;
    company.update([working], 0, true);
    company.update([there], 2, false);
    const walk = Array.from({ length: 30 * 15 }, (__, i) => only(company, 2 + i / 15)).filter(({ place }) => place < 0), last = walk.at(-1)!;
    expect(last).toMatchObject(at(ground, there));
    expect(walk.filter((part) => part.y >= last.y && hides(bench, part))).toEqual([]);
    // It is in front of anybody else there, and of them further back.
    expect(hides(bench, { ...last, own: undefined })).toBe(true);
    expect(hides(bench, { ...last, y: last.y - 1 })).toBe(true);
  });

  it('keeps clear of somebody standing in the way, whenever they set off', () => {
    const company = createCompany(harbour), ways = company.way(1, 12), stands = ways[0].at[4][Math.round(ways[0].steps / 2)];
    const passing = { who: 2, at: [0, 0] as const, trip: schedule(company.way(5, 7), [], 0) };
    for (const from of [0, 0.5]) for (const { at } of [schedule(ways, [{ who: 3, at: stands, trip: null }, passing], from)].flatMap((trip) => trip ?? [])) expect(at.filter(([x, y]) => near(x, y, ...stands))).toEqual([]);
  });

  it.each([['harbour', false, false], ['harbour on a phone', false, true], ['Moon', true, false], ['Moon on a phone', true, true]])('has a clear way between any two places in the %s, with everyone else at theirs', (_, moon, phone) => {
    const { spots } = groundFor(moon, phone), company = createCompany(groundFor(moon, phone));
    const blocked = spots.flatMap((__, from) => spots.map((___, to) => [from, to])).filter(([from, to]) => {
      const others = spots.map(([x, y], who) => ({ who, at: [x, y] as const, trip: null })).filter(({ who }) => who !== from && who !== to);
      const trip = from === to || schedule(company.way(from, to), others, 0);
      return trip !== true && (!trip || trip.held > 0 || trip.stood > 0);
    });
    expect(blocked).toEqual([]);
    // Every pair takes three seconds alone, and has taken more than ten with the whole suite running beside it.
  }, 30_000);
});

describe('somebody new', () => {
  const host: Member = { who: 0, place: 0, bearing: 'waiting', free: true }, busy: Member = { who: 0, place: 0, bearing: 'working', activity: 'direct' };
  const fresh = (who: number): Member => ({ who, place: who, bearing: 'working', activity: 'read', fresh: true });
  /** Everything from one moment to another, at the rate it is painted. */
  const watch = (company: Company, from: number, to: number) => Array.from({ length: Math.round((to - from) * 12) }, (_, n) => from + n / 12)
    .map((sec) => ({ sec, parts: new Map(company.parts(sec).map((part) => [part.id, part])), ride: company.ride(sec) }));
  const grounds = [['harbour', false, false], ['harbour on a phone', false, true], ['Moon', true, false], ['Moon on a phone', true, true]] as const;

  it.each(grounds)('is met on the way in and goes on to their work in the %s', (_, moon, phone) => {
    const { spots } = groundFor(moon, phone), company = createCompany(groundFor(moon, phone));
    company.update([host], 0, true);
    company.update([host, fresh(5)], 1, false);
    const seen = watch(company, 1, 45), last = seen.at(-1)!;
    expect(seen[6].parts.get(0)!.act?.kind).toBe(moon ? 'radio' : 'lamp');
    expect(seen.some(({ parts }) => parts.get(0)!.act?.kind === 'host' && parts.get(0)!.place === -1 && parts.get(5)?.act?.kind === 'guest')).toBe(true);
    expect([last.parts.get(0)!.place, last.parts.get(5)!.place, last.ride]).toEqual([0, 5, undefined]);
    expect(Math.abs(last.parts.get(5)!.x - spots[5][0])).toBeLessThan(20);
  });

  it.each(grounds)('comes with everybody else sent out then, past a coordinator who is busy, in the %s', (_, moon, phone) => {
    const company = createCompany(groundFor(moon, phone));
    company.update([busy], 0, true);
    company.update([busy, fresh(5)], 1, false);
    company.update([busy, { ...fresh(5), fresh: undefined }, fresh(3), fresh(7)], 1.8, false);
    const seen = watch(company, 1.8, 60), { parts } = seen.at(-1)!;
    expect(new Set(seen.flatMap(({ ride }) => ride ?? [])).size).toBe(1);
    expect(new Set(seen.map(({ parts: now }) => [now.get(0)!.x, now.get(0)!.y].join())).size).toBe(1);
    expect(seen.filter(({ parts: now }) => now.get(0)!.act?.kind === 'host').length).toBeGreaterThan(0);
    expect([3, 5, 7].map((who) => parts.get(who)!.place)).toEqual([3, 5, 7]);
  });

  it('is left to it when a question comes up, which can be answered at the table straight away', () => {
    const { spots } = groundFor(false, false), company = createCompany(groundFor(false, false)), asking: Member = { who: 0, place: 0, bearing: 'asking' };
    company.update([host], 0, true);
    company.update([host, fresh(5)], 1, false);
    expect(watch(company, 1, 6).at(-1)!.parts.get(0)).toMatchObject({ place: -1, asksAt: undefined });
    company.update([asking, { ...fresh(5), fresh: undefined }], 6, false);
    expect(company.parts(6)[0]).toMatchObject({ bearing: 'asking', asksAt: [spots[0][0], spots[0][1]] });
    const seen = watch(company, 6, 45);
    expect(seen.every(({ parts }) => parts.get(0)!.bearing === 'asking' && parts.get(0)!.act?.kind !== 'host')).toBe(true);
    expect([seen.at(-1)!.parts.get(0)!.place, seen.at(-1)!.parts.get(5)!.place]).toEqual([0, 5]);
  });

  /** The shuttle's trips: how each began and ended, in the order they were seen. */
  const trips = (seen: ReturnType<typeof watch>) => [...new Set(seen.flatMap(({ ride }) => ride ?? []))].map((ride) => {
    const during = seen.filter((now) => now.ride === ride).map(({ sec }) => flightAt(ride, sec)), stood = during.findIndex((at) => at?.standing);
    return { lands: during.slice(0, stood).some((at) => at && Math.hypot(at.x, at.y) > 100), lifts: during.slice(stood).some((at) => at && Math.hypot(at.x, at.y) > 100) };
  });
  const flies = { lands: true, lifts: true }, here = (who: number): Member => ({ ...fresh(who), fresh: undefined });

  it.each(grounds.slice(2))('stands level where it touched down, and leaves from there, on the %s', (_, moon, phone) => {
    const ride = rideAt({ moon, phone }, 1);
    clearAt(ride, ride.ready + 1);
    const over = (from: number, to: number) => Array.from({ length: Math.round((to - from) * 60) }, (_, i) => flightAt(ride, from + i / 60)!);
    for (const near of [over(ride.docks - 0.25, ride.docks + 0.5), over(liftsAt(ride) - 0.15, liftsAt(ride) + 0.8)]) {
      expect(near.every(({ x, turn, legs }) => Math.abs(x) < 0.5 && Math.abs(turn) < 1 && legs === 1)).toBe(true);
      expect(Math.max(...near.slice(1).map(({ y }, i) => Math.abs(y - near[i].y)))).toBeLessThanOrEqual(1);
    }
  });

  it.each(grounds.slice(2))('is flown in each time, and the shuttle goes off again, on the %s', (_, moon, phone) => {
    const company = createCompany(groundFor(moon, phone));
    company.update([host, here(9)], 0, true);
    expect(company.ride(0)).toBeUndefined();
    company.update([host, here(9), fresh(5)], 1, false);
    const first = watch(company, 1, 40);
    company.update([host, here(9), here(5), fresh(3)], 40, false);
    const second = watch(company, 40, 80);
    expect([...trips(first), ...trips(second)]).toEqual([flies, flies]);
    expect([first.at(-1)!.ride, second.at(-1)!.ride, second.at(-1)!.parts.get(3)!.place]).toEqual([undefined, undefined, 3]);
  });

  it.each(grounds.slice(2))('comes on the shuttle that takes others away, all of them together, on the %s', (_, moon, phone) => {
    const company = createCompany(groundFor(moon, phone));
    company.update([host, here(9), here(11), here(3), here(7)], 0, true);
    company.update([host, here(9), here(11), here(3), here(7), fresh(5), fresh(1)], 1, false);
    company.update([host, here(5), here(1)], 1.5, false);
    const seen = watch(company, 1.5, 60), last = seen.at(-1)!;
    expect(trips(seen)).toEqual([flies]);
    expect([...last.parts.keys()].sort()).toEqual([0, 1, 5]);
    // Everybody is seen to go up the steps.
    for (const who of [3, 7, 9, 11]) expect(seen.findLast(({ parts }) => parts.has(who))!.parts.get(who)!.aboard?.in).toBe(true);
  });

  it.each(grounds)('goes the way they came when their part is done, and comes that way again, in the %s', (_, moon, phone) => {
    const company = createCompany(groundFor(moon, phone)), here: Member = { ...fresh(5), fresh: undefined };
    company.update([host, here], 0, true);
    company.update([host, { ...here, activity: 'make' }], 3, false);
    expect(watch(company, 3, 6).every(({ ride, parts }) => !ride && parts.has(5))).toBe(true);
    company.update([host], 6, false);
    const goes = watch(company, 6, 50), gone = goes.findIndex(({ parts }) => !parts.has(5));
    expect([goes[gone - 1].parts.get(5)!.aboard?.in, goes[gone - 1].ride?.leaving, goes.at(-1)!.ride]).toEqual([true, true, undefined]);
    expect(goes.some(({ parts }) => ['lamp', 'radio', 'host'].includes(parts.get(0)!.act?.kind ?? ''))).toBe(false);
    company.update([host, fresh(5)], 50, false);
    const seen = watch(company, 50, 95);
    expect(seen.some(({ parts }) => parts.get(0)!.act?.kind === 'host' && parts.get(5)?.act?.kind === 'guest')).toBe(true);
    expect([seen.at(-1)!.parts.get(5)!.place, seen.at(-1)!.ride]).toEqual([5, undefined]);
  });

  it('turns back if they are wanted again on the way to the boat', () => {
    const company = createCompany(groundFor(false, false)), here: Member = { ...fresh(5), fresh: undefined };
    company.update([host, here], 0, true);
    company.update([host], 2, false);
    expect(watch(company, 2, 3.5).at(-1)!.parts.get(5)).toMatchObject({ place: -1, bearing: 'resting' });
    company.update([host, fresh(5)], 3.5, false);
    const seen = watch(company, 3.5, 7.5);
    expect([seen.every(({ parts }) => parts.has(5)), seen.some(({ parts }) => parts.get(0)!.act), seen.at(-1)!.parts.get(5)!.place]).toEqual([true, false, 5]);
  });

  it('is at work already if nobody was watching when they were sent', () => {
    const company = createCompany(groundFor(true, false));
    company.update([host, fresh(5)], 0, true);
    expect([company.ride(0), company.parts(0).map(({ place }) => place)]).toEqual([undefined, [0, 5]]);
  });
});

describe('newsFrom', () => {
  it('has the reports and directions since somebody began to watch, for whoever is in the picture', () => {
    const said = (seq: number, type: string, who: string): SessionEvent => ({ seq, timestamp: seq * 1000, type, data: { worker: who } }) as unknown as SessionEvent;
    const events = [said(1, 'worker:reported', 'a'), said(2, 'worker:reported', 'b'), said(3, 'worker:started', 'a'), said(4, 'worker:reassigned', 'a'), said(5, 'worker:answered', 'gone')];
    expect(newsFrom(events, new Map([['a', 5], ['b', 9]]), 1500)).toEqual([{ seq: 2, kind: 'report', who: 9 }, { seq: 4, kind: 'brief', who: 5 }]);
  });
});

describe('going to one another', () => {
  const host: Member = { who: 0, place: 0, bearing: 'waiting', free: true }, over: Member = { who: 0, place: EDGE, bearing: 'waiting' };
  const crew: Member[] = [{ who: 5, place: 5, bearing: 'working', activity: 'make' }, { who: 9, place: 9, bearing: 'working', activity: 'look' }];
  const done: Member[] = [{ who: 5, place: 5, bearing: 'resting' }, crew[1]];
  const grounds = [['harbour', false, false], ['harbour on a phone', false, true], ['Moon', true, false], ['Moon on a phone', true, true]] as const;
  /** What each of them does from one moment to another, in order. Time only goes forward. */
  const play = (company: Company, from: number, to: number): string[][] => {
    const seen = Array.from({ length: Math.round((to - from) * 15) }, (_, n) => company.parts(from + n / 15));
    return Array.from({ length: 10 }, (_, who) => seen.map((parts) => parts.find(({ id }) => id === who)).map((it) => it?.doing?.kind ?? it?.act?.kind ?? '').filter((kind, i, all) => kind && kind !== all[i - 1]));
  };
  const find = (company: Company, sec: number, who: number) => company.parts(sec).find(({ id }) => id === who);

  it.each(grounds)('brings a report to the table, where it lies until it is seen to, in the %s', (_, moon, phone) => {
    const company = createCompany(groundFor(moon, phone));
    company.update([host, ...crew], 0, true);
    company.update([{ who: 0, place: 0, bearing: 'working', activity: 'direct' }, ...done], 2, false, [{ seq: 1, kind: 'report', who: 5 }], 1);
    expect(company.tray(2)).toEqual([]);
    const seen = play(company, 2, 25);
    expect([seen[0], seen[5], company.tray(25)]).toEqual([['expect', 'receive'], ['finish', 'hand'], [true]]);
    expect(find(company, 25, 5)).toMatchObject({ place: 5, bearing: 'resting' });
    company.update([host, ...done], 26, false, [{ seq: 1, kind: 'report', who: 5 }], 0);
    expect(company.tray(26)).toEqual([]);
  });

  it.each(grounds)('takes a new direction to them, and only then has their work change, in the %s', (_, moon, phone) => {
    const company = createCompany(groundFor(moon, phone));
    company.update([host, ...crew], 0, true);
    company.update([host, { ...crew[0], activity: 'check' }, crew[1]], 2, false, [{ seq: 1, kind: 'brief', who: 5 }]);
    let sec = 2;
    while (find(company, sec, 5)!.doing?.kind !== 'briefed' && sec < 20) { expect(find(company, sec, 5)!.activity).not.toBe('check'); sec += 1 / 15; }
    expect(sec).toBeLessThan(15);
    expect(find(company, sec, 0)!.doing?.kind).toBe('direct');
    play(company, sec, sec + 9);
    expect(find(company, sec + 9, 5)).toMatchObject({ place: 5, bearing: 'working', activity: 'check' });
  });

  it('plays out nothing from before anybody watched, and nothing twice', () => {
    const company = createCompany(groundFor(false, false)), told = [{ seq: 1, kind: 'report', who: 5 }] as const;
    company.update([host, ...done], 0, true, told, 1);
    expect(company.tray(0)).toEqual([false]);
    company.update([host, ...done], 1, false, told, 1);
    expect(play(company, 1, 12)[5]).toEqual([]);
  });

  it('starts afresh in another project', () => {
    const company = createCompany(groundFor(false, false)), told = [{ seq: 40, kind: 'report', who: 5 }] as const;
    company.update([host, ...crew], 0, true);
    company.update([host, ...done], 2, false, told, 1);
    play(company, 2, 25);
    expect(company.tray(25)).toEqual([true]);
    company.update([host, ...crew], 26, true, [], 1);
    expect(company.tray(26)).toEqual([false]);
    company.update([host, ...done], 27, false, [{ seq: 3, kind: 'report', who: 5 }], 2);
    expect(play(company, 27, 50)[5]).toEqual(['finish', 'hand']);
  });

  it('leaves a report on the table for a coordinator who is over with the user', () => {
    const company = createCompany(groundFor(false, false));
    company.update([over, ...crew], 0, true);
    company.update([over, ...done], 2, false, [{ seq: 1, kind: 'report', who: 5 }], 1);
    const seen = play(company, 2, 25);
    expect([seen[0], seen[5], company.tray(25)]).toEqual([[], ['finish', 'leave'], [false]]);
    expect(find(company, 25, 0)).toMatchObject({ place: EDGE });
  });

  it('goes on from the table, empty-handed, if somebody has their old place by then', () => {
    const company = createCompany(groundFor(false, true)), at3: Member = { who: 5, place: 3, bearing: 'working', activity: 'check' }, told = [{ seq: 1, kind: 'report', who: 5 }] as const;
    company.update([over, at3], 0, true);
    company.update([over, { who: 5, place: 3, bearing: 'resting' }], 2, false, told, 1);
    play(company, 2, 6);
    company.update([over, { who: 5, place: 1, bearing: 'resting' }, { who: 9, place: 3, bearing: 'working', activity: 'check' }], 6, false, told, 1);
    const seen = Array.from({ length: 14 * 15 }, (_, n) => find(company, 6 + n / 15, 5)!), left = seen.slice(seen.findLastIndex(({ doing }) => doing?.kind === 'leave') + 1);
    expect(left.at(-1)).toMatchObject({ place: 1, bearing: 'resting' });
    expect(left.filter(({ holds }) => holds)).toEqual([]);
  });

  it('comes to the user from wherever it is, once anything it is handing over is handed over', () => {
    const company = createCompany(groundFor(false, false)), told = [{ seq: 1, kind: 'brief', who: 5 }] as const;
    company.update([host, ...crew], 0, true);
    play(company, 0, 9);
    // On its way round with nothing to say, it stops and comes.
    expect(find(company, 9, 0)).toMatchObject({ place: -1 });
    company.update([{ ...over, talk: 'speak' }, ...crew], 9, false);
    expect(play(company, 9, 19)[0]).toEqual(['speak']);
    company.update([host, ...crew], 19, false);
    play(company, 19, 27);
    company.update([host, ...crew], 27, false, told);
    let sec = 27;
    while (find(company, sec, 0)!.doing?.kind !== 'direct' && sec < 45) sec += 1 / 15;
    company.update([{ ...over, talk: 'speak' }, ...crew], sec, false, told);
    expect(play(company, sec, sec + 14)[0]).toEqual(['direct', 'speak']);
  });
});

describe('placeCard', () => {
  const cardOf = (offsetWidth: number, offsetHeight: number): HTMLElement => (
    { style: { setProperty: () => {} }, dataset: {}, offsetWidth, offsetHeight, querySelector: () => null } as unknown as HTMLElement
  );

  it('stays next to the person it is about, in view and off them, when nowhere is clear of the others', () => {
    const room = { x: 100, y: 280, width: 390, height: 640 };
    const crowd: Figure[] = Array.from({ length: 80 }, (_, n) => ({ who: n + 1, left: 100 + (n % 8) * 54, top: 280 + Math.floor(n / 8) * 64, width: 50, height: 60 }));
    for (const top of [700, 345]) {
      const card = cardOf(264, 110);
      placeCard(room, card, { who: 0, left: 300, top, width: 50, height: 60 }, crowd);
      const at = parseFloat(card.style.top);
      expect(at).toBeGreaterThanOrEqual(room.y + 6);
      const gap = card.dataset.side === 'above' ? top - 60 - (at + 110) : at - top;
      expect(['above', 'below']).toContain(card.dataset.side);
      expect(gap).toBeGreaterThanOrEqual(7);
      expect(gap).toBeLessThanOrEqual(67);
    }
  });

  it('goes narrower only where nothing wider fits beside its worker', () => {
    const card = cardOf(0, 111), room = { x: 0, y: 0, width: 320, height: 272 };
    Object.defineProperty(card, 'offsetWidth', { get: () => Math.min(206, parseFloat(card.style.maxWidth)) });
    const at = (left: number, top: number): string | undefined => {
      const worker = { who: 1, left, top, width: 30, height: 60 };
      placeCard(room, card, worker, [worker]);
      return card.dataset.side;
    };
    expect(at(110, 161)).toBe('right');
    expect(card.style.maxWidth).toBe('166px');
    expect(at(110, 240)).toBe('above');
    expect(parseFloat(card.style.maxWidth)).toBeGreaterThanOrEqual(220);
  });

  it('is laid out low and wide in what a phone held sideways leaves', () => {
    const card = cardOf(320, 60), worker = { who: 1, left: 300, top: 70, width: 30, height: 44 };
    placeCard({ x: 0, y: 0, width: 844, height: 96 }, card, worker, [worker]);
    expect(card.dataset).toMatchObject({ side: 'right' });
    placeCard({ x: 0, y: 0, width: 844, height: 500 }, card, { ...worker, top: 300 }, [worker]);
    expect(card.dataset).toMatchObject({ side: 'above' });
  });

  it('keeps a job’s name and count together on the card of someone walking', () => {
    const card = { ...cardOf(264, 180), querySelector: () => ({}) } as unknown as HTMLElement;
    carryCard({ x: 0, y: 0, width: 390, height: 450 }, card, { who: 1, left: 200, top: 300, width: 30, height: 44, walking: true });
    expect(parseFloat(card.style.minWidth)).toBeGreaterThanOrEqual(240);
    expect(card.style.maxWidth).toBe(card.style.minWidth);
  });

  it('keeps the card of someone walking whole for as long as any of them is in view', () => {
    const room = { x: 0, y: 0, width: 435, height: 185 }, card = cardOf(264, 130);
    const end = (top: number): number => {
      carryCard(room, card, { who: 1, left: 200, top, width: 30, height: 44, walking: true });
      return parseFloat(card.style.top) + 130;
    };
    for (const top of [60, 110, 150, 185, 225]) expect(end(top)).toBeLessThanOrEqual(room.height - 6);
    expect(end(300)).toBeGreaterThan(room.height);
  });
});

describe('doingWords', () => {
  it('is the worker’s own line, or the activity’s name where that says no more', () => {
    expect(doingWords('look', 'Tracing last week’s import')).toBe('Tracing last week’s import');
    expect(doingWords('read', 'Checking the April refunds')).toBe('Checking the April refunds');
    expect(doingWords('make', 'Writing it up')).toBe('Writing it up');
    for (const line of [null, 'Starting up', 'Starting the review', 'Investigating']) expect(doingWords('read', line)).toBe('Researching');
  });
});
