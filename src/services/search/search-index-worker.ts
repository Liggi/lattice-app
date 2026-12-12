/**
 * The search indexer, on its own thread, so reading years of history never
 * runs on the server's event loop. It reads the store through a read-only
 * connection and is the only writer of the separate index file (see
 * search-store.ts).
 *
 * Conversations the server reports as changed are indexed first; otherwise it
 * works through the backlog, most recently active conversation first, one small
 * slice at a time with a pause between slices. Each slice commits with its
 * cursor, so stopping at any point (a restart, `stop`) loses nothing, and the
 * next start resumes where it was.
 */

import { parentPort, workerData } from 'node:worker_threads';
import {
  conversationsBehind,
  dropDocsWithoutEvents,
  indexConversationSlice,
  invisibleIndexedConversations,
  isBusyError,
  purgeConversation,
  recordCoverage,
} from './search-index.js';
import { openIndexStores } from './search-store.js';

export interface SearchIndexWorkerData {
  /** The configuration folder holding the store and the search index. */
  configDir: string;
  /** Events read per slice (one write transaction). */
  sliceEvents: number;
  /** Pause after each backfill slice, ms. */
  pauseMs: number;
  /** How often to look for work nobody reported, ms. */
  sweepMs: number;
}

export type SearchIndexWorkerMessage =
  | { type: 'changed'; conversationId: string }
  /** Docs a search found with their source event gone. */
  | { type: 'gone'; docIds: number[] }
  | { type: 'stop' };

/** From the thread: `ready` once the index file is open and its schema in place. */
export type SearchIndexWorkerReport = { type: 'ready' } | { type: 'error'; message: string };

const options = workerData as SearchIndexWorkerData;
const stores = openIndexStores(options.configDir);
parentPort?.postMessage({ type: 'ready' } satisfies SearchIndexWorkerReport);

const changed = new Set<string>();
const gone = new Set<number>();
let stopping = false;
let wake: (() => void) | null = null;

parentPort?.on('message', (message: SearchIndexWorkerMessage) => {
  if (message.type === 'changed') changed.add(message.conversationId);
  else if (message.type === 'gone') for (const id of message.docIds) gone.add(id);
  else stopping = true;
  wake?.();
});

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms);
    function done() { clearTimeout(timer); wake = null; resolve(); }
    wake = done;
  });
}

/** Wait after a busy store before retrying: long enough not to add to the contention. */
const BUSY_RETRY_MS = 1000;

/** Index one conversation to its newest event, yielding between slices. */
async function catchUp(conversationId: string, pauseMs: number): Promise<void> {
  while (!stopping) {
    let done: boolean;
    try {
      done = indexConversationSlice(stores, conversationId, options.sliceEvents).done;
    } catch (err) {
      if (!isBusyError(err)) throw err;
      await sleep(BUSY_RETRY_MS);
      continue;
    }
    if (done) return;
    await sleep(pauseMs);
  }
}

function report(err: unknown): void {
  parentPort?.postMessage({ type: 'error', message: err instanceof Error ? err.message : String(err) } satisfies SearchIndexWorkerReport);
}

/**
 * Index one conversation; an error other than a busy store is reported and the
 * conversation left behind its cursor, so one bad conversation cannot hold up
 * the rest and coverage keeps counting it as not yet indexed.
 */
async function catchUpOrReport(conversationId: string, pauseMs: number): Promise<boolean> {
  try {
    await catchUp(conversationId, pauseMs);
    return true;
  } catch (err) {
    report(err);
    return false;
  }
}

async function pass(): Promise<void> {
  if (gone.size > 0) {
    const ids = [...gone];
    gone.clear();
    dropDocsWithoutEvents(stores, ids);
  }
  if (changed.size > 0) {
    const ids = [...changed];
    changed.clear();
    for (const id of ids) await catchUpOrReport(id, 0);
    return;
  }
  for (const id of invisibleIndexedConversations(stores)) purgeConversation(stores.index, id);
  const behind = conversationsBehind(stores);
  recordCoverage(stores.index, behind.length);
  if (behind.length === 0) {
    await sleep(options.sweepMs);
    return;
  }
  let failed = 0;
  for (let i = 0; i < behind.length && !stopping && changed.size === 0 && gone.size === 0; i++) {
    if (!(await catchUpOrReport(behind[i], options.pauseMs))) failed++;
    if (!stopping) recordCoverage(stores.index, behind.length - i - 1 + failed);
    await sleep(options.pauseMs);
  }
}

/**
 * The loop never stops on an error: unfinished work stays behind its cursor,
 * so the next pass picks it up, and coverage says the index is incomplete
 * until it does.
 */
async function run(): Promise<void> {
  while (!stopping) {
    try {
      await pass();
    } catch (err) {
      // The sweep's own reads and purges: report, then try again.
      if (!isBusyError(err)) report(err);
      await sleep(isBusyError(err) ? BUSY_RETRY_MS : options.sweepMs);
    }
  }
  stores.index.close();
  stores.source.close();
  parentPort?.close();
}

void run();
