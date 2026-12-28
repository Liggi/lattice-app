/**
 * Keeps where each worker of a project is in the harbour and on the Moon, so
 * that every device finds it at the same place, whether or not anyone was
 * there to see it go.
 *
 * The rule is `utils/worker-stations.ts`. It runs on the times in the workers'
 * own logs, so this only has to save how far it has got: a visit takes in
 * whatever was logged since the last one, however long ago and through any
 * restart, and comes to the same answer as if somebody had been watching all
 * along. The logs are the one record of what a worker did that is always
 * written. The line on its card isn't: that is written only while a page is
 * open.
 *
 * Once a project has been looked at, its workers' steps are also taken in as
 * they happen, so that an open page can show somebody walking.
 */
import type Database from 'better-sqlite3';
import type { SessionEvent } from '@liggi/agent-ui-harness/protocol';
import { getEvents } from '../../session-history/repository.js';
import type { WorkerCardState } from '../../types/worker-events.js';
import { stepActivity, type Activity } from '../../utils/work-activity.js';
import { blocksOf, meantBy, type Gestured } from '../../utils/work-gestures.js';
import { follow, PLACES, seat, shown, type Post, type Station, type Step } from '../../utils/worker-stations.js';
import { DatabaseProvider } from '../infrastructure/database-provider.js';
import { createLogger } from '../infrastructure/logger.js';
import { SessionInfoService } from './session-info-service.js';
import { lookKnownIn } from './people.js';
import { getWorkerActivityService } from './worker-activity.js';
import { foldedWorkerStates } from './worker-events.js';

const logger = createLogger('WorkerStations');

/** What a turn's steps and its ends are read from. */
const STEP_TYPES = ['content', 'input:sent', 'turn:end', 'run:end', 'run:error'] as const;
/** One reply's tool calls arrive together, and one look takes them all in. */
const TOGETHER_MS = 250;

const db = (): Database.Database => DatabaseProvider.getInstance().getDb();

type Row = Omit<Post, 'here' | 'doingSince'> & { coordinator: string; here: number; doing_since: number };

function readPosts(coordinator: string): Post[] {
  const rows = db().prepare('SELECT * FROM worker_stations WHERE coordinator = ? ORDER BY look, worker').all(coordinator) as Row[];
  return rows.map(({ coordinator: _coordinator, here, doing_since, ...row }) => ({ ...row, here: here === 1, doingSince: doing_since }));
}

function writePosts(coordinator: string, posts: readonly Post[]): void {
  const write = db().prepare(
    `INSERT INTO worker_stations (worker, coordinator, look, place, here, since, step, doing, doing_since, seq)
     VALUES (@worker, @coordinator, @look, @place, @here, @since, @step, @doing, @doingSince, @seq)
     ON CONFLICT(worker) DO UPDATE SET
       coordinator = excluded.coordinator, look = excluded.look, place = excluded.place, here = excluded.here, since = excluded.since,
       step = excluded.step, doing = excluded.doing, doing_since = excluded.doing_since, seq = excluded.seq`,
  );
  db().transaction(() => { for (const post of posts) write.run({ ...post, here: post.here ? 1 : 0, coordinator }); })();
}

type Block = { type: string; name?: string; input?: unknown };
/** The kinds of work in one event, or null where a turn starts or ends. */
function stepsIn({ type, data }: Pick<SessionEvent, 'type' | 'data'>): (Activity | null)[] {
  if (type !== 'content') return type === 'turn:end' && (data as { compact?: boolean } | null)?.compact ? [] : [null];
  const { blocks, parentToolUseId } = data as { blocks?: Block[]; parentToolUseId?: string | null };
  // A subagent's steps are its own.
  if (parentToolUseId) return [];
  return (blocks ?? []).flatMap((block) => (block.type === 'tool_use' ? stepActivity(block.name ?? '', block.input) ?? [] : []));
}

/**
 * When an event happened. An end that was written for a process which went
 * with the last server is dated when the next one started, however much later
 * that was. The process ended after the last thing it logged.
 */
function timeOf(worker: string, { seq, timestamp, meta }: { seq: number; timestamp: number; meta: unknown }): number {
  if (!(meta as { inferred?: boolean } | null)?.inferred) return timestamp;
  const last = db().prepare('SELECT timestamp FROM harness_events WHERE session_id = ? AND seq < ? ORDER BY seq DESC LIMIT 1').get(worker, seq) as { timestamp: number } | undefined;
  return last?.timestamp ?? timestamp;
}

/** Takes in what the workers have logged since the last time. */
function catchUp(posts: readonly Post[], now: number): { posts: Post[]; next: number | null } {
  const steps: Step[] = [], read = posts.map((post) => {
    if (!post.here) return post;
    const events = getEvents(post.worker, { fromSeq: post.seq + 1, types: STEP_TYPES });
    for (const event of events) for (const activity of stepsIn(event as Pick<SessionEvent, 'type' | 'data'>)) steps.push({ worker: post.worker, at: timeOf(post.worker, event), activity });
    return events.length > 0 ? { ...post, seq: events[events.length - 1].seq } : post;
  });
  return follow(read, steps.sort((a, b) => a.at - b.at), now);
}

/**
 * What each worker was last seen doing with its hands. Only which it was and
 * when is kept, and only here: an open page shows it once, and there is nothing to catch up on.
 */
const gestures = new Map<string, Gestured>();
/** The projects with one to tell their pages of, by who did it last. */
const untold = new Map<string, string>();

/** What an event shows a session doing, if anything. */
function gestureIn(event: SessionEvent): Gestured | undefined {
  const { timestamp } = event;
  let found: Gestured | undefined;
  for (const block of blocksOf(event)) {
    const kind = block.type === 'tool_use' ? meantBy(block.name ?? '', block.input) : undefined;
    if (kind) found = { kind, at: timestamp };
  }
  return found;
}

const timers = new Map<string, { timer: ReturnType<typeof setTimeout>; at: number }>();
/** Looks again at `at`, or sooner if that was already meant to happen. */
function lookAgain(coordinator: string, at: number): void {
  const set = timers.get(coordinator);
  if (set && set.at <= at) return;
  if (set) clearTimeout(set.timer);
  const timer = setTimeout(() => {
    timers.delete(coordinator);
    try {
      advance(coordinator);
    } catch (err) {
      logger.warn('Could not work out where the workers are', { coordinator, error: err instanceof Error ? err.message : String(err) });
    }
  }, Math.max(0, at - Date.now()));
  timer.unref?.();
  timers.set(coordinator, { timer, at });
}

function advance(coordinator: string): void {
  const before = readPosts(coordinator), { posts, next } = catchUp(before, Date.now());
  writePosts(coordinator, posts);
  if (next !== null) lookAgain(coordinator, next);
  const changed = posts.find((post, i) => post.place !== before[i].place || post.doing !== before[i].doing)?.worker ?? untold.get(coordinator);
  untold.delete(coordinator);
  if (changed) getWorkerActivityService().emit('changed', { coordinator, worker: changed });
}

/** The look that makes somebody known from before the same person here, whose crew is turned round by their project's own amount. Nobody has the coordinator's. */
function ownLook(coordinator: string, worker: string): number | undefined {
  const person = lookKnownIn(worker);
  if (person === null) return undefined;
  const crew = db().prepare('SELECT crew FROM project_places WHERE conversation_id = ?').pluck().get(coordinator) as number | undefined;
  return crew === undefined ? undefined : ((person - crew + 13) % 13) || undefined;
}

/** Where each of a project's workers is now. `workers` is all of them, in the order they were sent out. */
export function placeInScenes(coordinator: string, workers: readonly WorkerCardState[]): Map<string, Station> {
  const now = Date.now(), before = readPosts(coordinator), known = new Set(before.map((post) => post.worker));
  const here = shown(workers).map(({ worker: { worker, startedAt }, turn }) => ({ worker, turn, at: known.has(worker) ? now : startedAt, ...(known.has(worker) ? {} : { own: ownLook(coordinator, worker) }) }));
  const { posts, next } = catchUp(seat(before, here), now);
  if (JSON.stringify(posts) !== JSON.stringify(before)) writePosts(coordinator, posts);
  if (next !== null) lookAgain(coordinator, next);
  return new Map(posts.filter((post) => post.here).map(({ worker, look, place, doing }) => [worker, { look, place, doing, gesture: gestures.get(worker) }]));
}

/**
 * Who a worker is drawn as and where it is in its project, for its own chat.
 * One whose project nobody has looked at yet is null, unless `take` gives it a
 * station there now, to keep.
 */
export function stationOf(coordinator: string, worker: string, take: boolean): Pick<Station, 'look' | 'place'> | null {
  const row = db().prepare('SELECT look, place FROM worker_stations WHERE worker = ? AND coordinator = ?').get(worker, coordinator) as Pick<Station, 'look' | 'place'> | undefined;
  if (row || !take) return row ?? null;
  const states = foldedWorkerStates(coordinator), turn = Math.max(0, states.findIndex((state) => state.worker === worker));
  const here = readPosts(coordinator).filter((post) => post.here);
  // Somebody who has been put away takes nobody's place, and nor does anybody once they are all taken.
  if (here.length >= PLACES.length || SessionInfoService.getInstance().getSessionInfoSync(worker)?.archived) { const own = PLACES[turn % PLACES.length]; return { look: own, place: own }; }
  const post = seat(here, [{ worker, turn, at: states[turn]?.startedAt ?? Date.now(), own: ownLook(coordinator, worker) }]).find((each) => each.worker === worker)!;
  writePosts(coordinator, [post]);
  return { look: post.look, place: post.place };
}

/** Called with every event of every session. Does nothing unless it is a step of a worker whose project has been looked at. */
export function noteWorkerStep(event: SessionEvent): void {
  if (!(STEP_TYPES as readonly string[]).includes(event.type)) return;
  try {
    const gesture = gestureIn(event);
    if (!gesture && stepsIn(event).length === 0) return;
    const row = db().prepare('SELECT coordinator FROM worker_stations WHERE worker = ? AND here = 1').get(event.sessionId) as { coordinator: string } | undefined;
    if (!row) return;
    if (gesture) {
      gestures.set(event.sessionId, gesture);
      untold.set(row.coordinator, event.sessionId);
    }
    lookAgain(row.coordinator, Date.now() + TOGETHER_MS);
  } catch (err) {
    logger.debug('Worker step not noted', { worker: event.sessionId, error: err instanceof Error ? err.message : String(err) });
  }
}
