/**
 * Whose browser test goes next, across every checkout on this machine.
 *
 * Two check runs at once took about 11 of a 15-core Mac's cores,
 * and the same Mac answers the user's sessions. So every test takes a turn before
 * it opens a page and gives it back when it ends, and all checkouts share one
 * set of turns:
 *
 * - A focused run (one file in one view) goes before a broad one (`--all`, or a
 *   folder), and never waits for a whole suite: only for a test to end.
 * - Focused runs always have four turns of seven between them, and broad runs
 *   one, however busy the machine is. Either kind gets more only while there are cores to
 *   spare, so anything that is busy counts: builds, other projects' work, and a
 *   checkout from before this file.
 * - Within a kind, the run with fewest turns goes first, then who asked first.
 *
 * There is no server to start or keep alive: the turns are rows in one SQLite
 * file, each holder says every few seconds that it is still there, and whoever
 * asks next clears away the ones whose process has gone.
 */
import Database from 'better-sqlite3';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CORES = os.availableParallelism();

/** Tests at once, all checkouts together: as many as Playwright runs for one checkout on its own. */
export const TURNS = Math.max(2, Math.floor(CORES / 2));
/** Turns broad runs leave alone, so that a focused run can start without waiting for one of their tests to end. */
export const KEPT_FOR_FOCUSED = Math.min(2, TURNS - 1);
/**
 * Turns each kind can always have between its runs, so that neither waits for the machine to go quiet.
 * With two for focused runs, a pair that takes half a minute took up to four while another project had ten cores (27 Dec 2026).
 */
const ALWAYS = { focused: Math.ceil(TURNS / 2), broad: 1 };
/** Idle cores there must be before a run gets more than that. Seven focused tests left 0 to 2 cores of 15 idle, and pages on the live Lattice took two to three times as long to open (27 Dec 2026). */
export const SPARE_CORES = CORES / 4;
/** What a test takes once its page is open: those seven took 10 to 12 cores. */
const CORES_PER_TEST = 1.7;

/** How often somebody waiting looks again. A test takes seconds, so this is lost in it. */
const LOOK_MS = 250;
const SAYS_SO_MS = 5_000;
/** A process that has gone is noticed at once. This is for when its number has been given to another since. */
const SILENT_MS = 60_000;
/** Somebody waiting who has not looked for this long is passed over, not removed: its process may only be slow or suspended. */
const NOT_LOOKING_MS = 5_000;
/** Longer than a run following another needs to read how it ended, even if the Mac slept in between. */
const KEEP_ENDED_MS = 60 * 60_000;

export interface Claim {
  id: number;
  run: string;
  pid: number;
  broad: 0 | 1;
  /** When it got its turn; null while it waits. */
  since: number | null;
  /** When its process last said it was there. */
  seen: number;
}

export interface Run {
  id: string;
  pid: number;
  checkout: string;
  /** What it checks, as it was asked for. */
  what: string;
  broad: 0 | 1;
  /** What it checks and every file that decides the result, as one hash. Null when it can't be shared. */
  key: string | null;
  seen: number;
  done: number;
  total: number;
  failed: number;
  ended: number | null;
  /** Its exit code, when that can stand for another run with the same key. Null when it was stopped or its files changed. */
  result: number | null;
}

/** The claim that gets the next turn, or null if none may have one now. */
export function nextTurn(claims: readonly Claim[], now: number, spareCores: number): Claim | null {
  const held = claims.filter((claim) => claim.since !== null);
  if (held.length >= TURNS) return null;
  const broadHeld = held.filter((claim) => claim.broad).length;
  const focusedHeld = held.length - broadHeld;
  const spare = spareCores >= SPARE_CORES;
  const may = (claim: Claim): boolean => claim.broad
    ? broadHeld < ALWAYS.broad || (spare && broadHeld < TURNS - KEPT_FOR_FOCUSED)
    : focusedHeld < ALWAYS.focused || spare;
  const heldBy = (run: string): number => held.filter((claim) => claim.run === run).length;
  const rank = (claim: Claim): number => {
    if (!claim.broad) return 1;
    return broadHeld < ALWAYS.broad ? 0 : 2;
  };
  return claims
    .filter((claim) => claim.since === null && now - claim.seen < NOT_LOOKING_MS && may(claim))
    .sort((a, b) => rank(a) - rank(b) || heldBy(a.run) - heldBy(b.run) || a.id - b.id)[0] ?? null;
}

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
};

const LOAD_WINDOW_MS = 2_000;
const loads: { at: number; idle: number }[] = [];
function watchLoad(): void {
  if (loads.length > 0) return;
  const read = (): void => {
    loads.push({ at: Date.now(), idle: os.cpus().reduce((sum, cpu) => sum + cpu.times.idle, 0) });
    if (loads.length > 5) loads.shift();
  };
  read();
  setInterval(read, LOAD_WINDOW_MS / 4).unref();
}
/** Cores that were idle over the last two seconds, less what the tests that started in them will take. Nothing until there are two seconds to go by. */
function spareCores(held: readonly Claim[]): number {
  const first = loads[0], last = loads.at(-1)!;
  if (last.at - first.at < LOAD_WINDOW_MS * 0.75) return 0;
  return (last.idle - first.idle) / (last.at - first.at) - CORES_PER_TEST * held.filter((claim) => claim.since! > first.at).length;
}

/** Adds a line for `lattice run`, when it started this. */
export function tellJob(news: Record<string, string | number>): void {
  if (process.env.LATTICE_JOB_EVENTS) fs.appendFileSync(process.env.LATTICE_JOB_EVENTS, `${JSON.stringify(news)}\n`);
}

export class Turns {
  readonly folder: string;
  private readonly db: Database.Database;

  constructor(folder = process.env.LATTICE_CHECKS_DIR ?? path.join(process.platform === 'win32' ? os.tmpdir() : '/tmp', `lattice-checks-${os.userInfo().uid}`)) {
    this.folder = folder;
    fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
    // A checkout that needs other columns takes another number, and a set of turns of its own.
    // The server reads the claims as well (`checksTakingTurns` in usage-record.ts), to leave these browsers at full speed.
    this.db = new Database(path.join(folder, 'turns-1.db'), { timeout: 10_000 });
    this.db.pragma('journal_mode = WAL');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, pid INTEGER, checkout TEXT, what TEXT, broad INTEGER, key TEXT, seen INTEGER,
        done INTEGER DEFAULT 0, total INTEGER DEFAULT 0, failed INTEGER DEFAULT 0, ended INTEGER, result INTEGER);
      CREATE TABLE IF NOT EXISTS claims (id INTEGER PRIMARY KEY AUTOINCREMENT, run TEXT, pid INTEGER, broad INTEGER, since INTEGER, seen INTEGER);`);
  }

  private atomically<T>(work: () => T): T {
    return this.db.transaction(work).immediate();
  }

  /** What a run printed. */
  log(run: string): string { return path.join(this.folder, `${run}.log`); }

  run(id: string): Run | undefined { return this.db.prepare('SELECT * FROM runs WHERE id = ?').get(id) as Run | undefined; }

  isRunning(run: Run | undefined): boolean {
    return run !== undefined && run.ended === null && alive(run.pid) && Date.now() - run.seen < SILENT_MS;
  }

  /** Whether nobody is left to give a run's result to. Its own processes ask this; one that is only slow to say it is there has not gone. */
  hasGone(id: string): boolean {
    const run = this.run(id);
    return !run || run.ended !== null || !alive(run.pid);
  }

  /** Adds a run by this process, and says it is there until it ends. */
  startRun(run: Pick<Run, 'id' | 'checkout' | 'what'> & { broad: boolean }): void {
    this.atomically(() => {
      for (const old of this.db.prepare('SELECT * FROM runs').all() as Run[]) {
        if (this.isRunning(old) || Date.now() - (old.ended ?? old.seen) < KEEP_ENDED_MS) continue;
        this.db.prepare('DELETE FROM runs WHERE id = ?').run(old.id);
        fs.rmSync(this.log(old.id), { force: true });
      }
      this.db.prepare('INSERT INTO runs (id, pid, checkout, what, broad, seen) VALUES (?, ?, ?, ?, ?, ?)')
        .run(run.id, process.pid, run.checkout, run.what, Number(run.broad), Date.now());
    });
    setInterval(() => { this.db.prepare('UPDATE runs SET seen = ? WHERE id = ?').run(Date.now(), run.id); }, SAYS_SO_MS).unref();
  }

  /** The run already checking exactly this, or null, in which case `id` is now the one that others will follow. */
  shareOrLead(id: string, key: string): Run | null {
    return this.atomically(() => {
      const others = this.db.prepare('SELECT * FROM runs WHERE key = ? AND id != ? AND ended IS NULL').all(key, id) as Run[];
      const running = others.find((run) => this.isRunning(run));
      if (!running) this.db.prepare('UPDATE runs SET key = ? WHERE id = ?').run(key, id);
      return running ?? null;
    });
  }

  count(id: string, { done, total, failed }: Pick<Run, 'done' | 'total' | 'failed'>): void {
    this.db.prepare('UPDATE runs SET done = ?, total = ?, failed = ? WHERE id = ?').run(done, total, failed, id);
  }

  endRun(id: string, result: number | null): void {
    this.db.prepare('UPDATE runs SET ended = ?, result = ? WHERE id = ?').run(Date.now(), result, id);
  }

  /** Everyone with a turn or waiting for one, once those whose process has gone are cleared away. */
  private claims(): Claim[] {
    const now = Date.now();
    return (this.db.prepare('SELECT * FROM claims').all() as Claim[]).filter((claim) => {
      if (alive(claim.pid) && now - claim.seen < SILENT_MS) return true;
      this.db.prepare('DELETE FROM claims WHERE id = ?').run(claim.id);
      return false;
    });
  }

  /** Whether a run has only been waiting, and for whose tests. */
  waitingFor(id: string): string | null {
    const claims = this.atomically(() => this.claims());
    const own = claims.filter((claim) => claim.run === id);
    if (own.length === 0 || own.some((claim) => claim.since !== null)) return null;
    const others = new Set(claims.filter((claim) => claim.since !== null).map((claim) => claim.run));
    return [...others].flatMap((other) => this.run(other) ?? []).map((run) => `${run.what} in ${path.basename(run.checkout)}`).join(', ') || 'a turn';
  }

  /** Waits for a turn, and resolves with what gives it back. Rejects if the run it is for has gone. */
  async take(run: Pick<Run, 'id'> & { broad: boolean }): Promise<() => void> {
    watchLoad();
    const { lastInsertRowid: id } = this.db.prepare('INSERT INTO claims (run, pid, broad, seen) VALUES (?, ?, ?, ?)').run(run.id, process.pid, Number(run.broad), Date.now());
    const giveBack = (): void => { this.db.prepare('DELETE FROM claims WHERE id = ?').run(id); };
    const look = (): boolean => this.atomically(() => {
      // Says it is there, or asks again if the Mac slept long enough for its row to have been cleared away.
      this.db.prepare('INSERT INTO claims (id, run, pid, broad, seen) VALUES (?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET seen = excluded.seen').run(id, run.id, process.pid, Number(run.broad), Date.now());
      const claims = this.claims();
      if (nextTurn(claims, Date.now(), spareCores(claims.filter((claim) => claim.since !== null)))?.id !== id) return false;
      this.db.prepare('UPDATE claims SET since = ? WHERE id = ?').run(Date.now(), id);
      return true;
    });
    while (!look()) {
      if (this.hasGone(run.id)) {
        giveBack();
        throw new Error('This check was stopped while it waited for a turn.');
      }
      await new Promise((again) => { setTimeout(again, LOOK_MS); });
    }
    const saysSo = setInterval(() => { this.db.prepare('UPDATE claims SET seen = ? WHERE id = ?').run(Date.now(), id); }, SAYS_SO_MS);
    saysSo.unref();
    return () => {
      clearInterval(saysSo);
      giveBack();
    };
  }
}

let turns: Turns | undefined;
let holding = false;

/**
 * Waits for this process's turn to use a browser or start a server, and
 * resolves with what gives it back. A worker process runs one test at a time,
 * so what it does during its turn, such as starting another server, needs no
 * second one.
 */
export async function takeTurn(): Promise<() => void> {
  const id = process.env.CHECK_RUN;
  if (!id) throw new Error('Run browser checks with `pnpm check:browser <file>`; test/browser/README.md says how.');
  if (holding) return () => {};
  holding = true;
  try {
    turns ??= new Turns();
    const giveBack = await turns.take({ id, broad: process.env.CHECK_BROAD === '1' });
    return () => {
      holding = false;
      giveBack();
    };
  } catch (error) {
    holding = false;
    throw error;
  }
}
