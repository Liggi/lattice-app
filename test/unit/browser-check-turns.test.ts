import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { KEPT_FOR_FOCUSED, nextTurn, SPARE_CORES, TURNS, Turns, type Claim } from '../browser/turns';

const NOW = 1_000_000;
let ids = 0;
const claim = (run: string, over: Partial<Claim> = {}): Claim => ({ id: ++ids, run, pid: 1, broad: 0, since: null, seen: NOW, ...over });
const held = (run: string, n: number, over: Partial<Claim> = {}): Claim[] => Array.from({ length: n }, () => claim(run, { since: NOW, ...over }));
const broad = { broad: 1 } as const;
const next = (claims: Claim[], spare = SPARE_CORES): string | undefined => nextTurn(claims, NOW, spare)?.run;

describe('whose browser test goes next', () => {
  it('puts a focused check before a suite that asked first', () => {
    expect(next([...held('suite', 1, broad), claim('suite', broad), claim('focused')])).toBe('focused');
  });

  it('keeps room for a focused check when suites are the only ones running', () => {
    const suites = held('suite', TURNS - KEPT_FOR_FOCUSED, broad);
    expect(next([...suites, claim('suite', broad)])).toBeUndefined();
    expect(next([...suites, claim('suite', broad), claim('focused')])).toBe('focused');
  });

  // A small machine never has a second turn for a suite.
  it.skipIf(TURNS - KEPT_FOR_FOCUSED < 2)('gives a suite one turn whatever else is waiting, and more only when there are cores to spare', () => {
    expect(next([...held('focused', TURNS - 1), claim('focused'), claim('suite', broad)], 0)).toBe('suite');
    const going = [...held('suite', 1, broad), claim('suite', broad)];
    expect(next(going, SPARE_CORES - 0.1)).toBeUndefined();
    expect(next(going, SPARE_CORES)).toBe('suite');
  });

  it('gives focused checks half the turns on a busy machine, and more only when there are cores to spare', () => {
    const half = Math.ceil(TURNS / 2);
    expect(next([...held('focused', half - 1), claim('focused')], 0)).toBe('focused');
    const going = [...held('focused', half), claim('other')];
    expect(next(going, SPARE_CORES - 0.1)).toBeUndefined();
    expect(next(going, SPARE_CORES)).toBe('other');
    // Those don't stop a suite from having its one.
    expect(next([...going, claim('suite', broad)], 0)).toBe('suite');
  });

  it('never gives out more turns than there are', () => {
    expect(next([...held('focused', TURNS), claim('other'), claim('suite', broad)], 99)).toBeUndefined();
  });

  // Two are held already, so there has to be a third.
  it.skipIf(TURNS < 3)('shares turns between runs of a kind, and passes over one that has stopped looking', () => {
    expect(next([...held('first', 2), claim('first'), claim('second')])).toBe('second');
    expect(next([claim('suspended', { seen: NOW - 10_000 }), claim('second')])).toBe('second');
  });
});

describe('the turns and runs of every checkout', () => {
  const folder = (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'turns-'));
  const start = (turns: Turns, id: string): void => { turns.startRun({ id, checkout: `/src/${id}`, what: 'a.check.ts', broad: false }); };

  it('takes back the turn of a process that was killed', async () => {
    const turns = new Turns(folder());
    start(turns, 'a');
    const gone = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)']);
    const db = (turns as unknown as { db: { prepare: (sql: string) => { run: (...values: unknown[]) => void; get: () => { n: number } } } }).db;
    for (let i = 0; i < TURNS; i++) db.prepare('INSERT INTO claims (run, pid, broad, since, seen) VALUES (?, ?, 0, ?, ?)').run('b', gone.pid, Date.now(), Date.now());
    let got = false;
    const turn = turns.take({ id: 'a', broad: false }).then((giveBack) => { got = true; return giveBack; });
    await new Promise((later) => { setTimeout(later, 600); });
    expect(got).toBe(false);
    gone.kill('SIGKILL');
    (await turn)();
    expect(db.prepare('SELECT count(*) n FROM claims').get().n).toBe(0);
  });

  it('lets a run follow the one already doing the same, and no other', () => {
    const turns = new Turns(folder());
    for (const id of ['first', 'same', 'other', 'later']) start(turns, id);
    expect(turns.shareOrLead('first', 'key')).toBeNull();
    expect(turns.shareOrLead('same', 'key')?.id).toBe('first');
    expect(turns.shareOrLead('other', 'another build')).toBeNull();
    turns.endRun('first', 0);
    expect(turns.run('first')).toMatchObject({ result: 0 });
    // What has ended is run again: only a run still going is shared.
    expect(turns.shareOrLead('later', 'key')).toBeNull();
  });
});
