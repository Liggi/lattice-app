/**
 * Runs the search indexer thread for this server and answers searches through
 * a dedicated read-only connection: the index file with the store attached
 * (search-store.ts). Neither touches the server's own connection, and when the
 * index is missing or broken, search says so and nothing else is affected.
 * Nothing leaves the machine.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import type Database from 'better-sqlite3';
import { createLogger } from '../infrastructure/logger.js';
import { configDirNow } from '@/utils/constants.js';
import { ConfigService } from '../infrastructure/config-service.js';
import { DatabaseProvider } from '../infrastructure/database-provider.js';
import { isFeatureOn } from '../infrastructure/features.js';
import { messagesBeforeNotes, messagesBeforeNotesInLog, readCoverage, readSearchNote, searchIndex, type SearchCoverage, type SearchHit, type SearchNote } from './search-index.js';
import type { SearchIndexWorkerData, SearchIndexWorkerMessage, SearchIndexWorkerReport } from './search-index-worker.js';
import { openSearchReader } from './search-store.js';

const logger = createLogger('SearchIndex');

/**
 * Slice and pause sizes. A slice is one write transaction: 500 events keeps it
 * to milliseconds, so the server's own event writes never wait long on the
 * store's single writer lock. The pause leaves the disk to the live server
 * between slices. Changed conversations are indexed without the pause.
 */
const WORKER_OPTIONS = { sliceEvents: 500, pauseMs: 50, sweepMs: 60_000 };

/** Event types after which a conversation has something new to find. */
const CHANGE_EVENTS = new Set(['turn:end', 'worker:reported', 'worker:answered', 'project:noted']);

let worker: Worker | null = null;
let reader: Database.Database | null = null;

/** Coverage when the index cannot be read: nothing found, and the palette says history is still being indexed. */
const UNAVAILABLE: SearchCoverage = { behind: -1, complete: false };

function searchReader(): Database.Database | null {
  if (!reader) reader = openSearchReader(configDirNow());
  return reader;
}

/** Drop the search connection; the next search opens it again (after the indexer creates or reopens the file). */
function resetReader(): void {
  reader?.close();
  reader = null;
}

/** Run a read against the index, or return `fallback` if the index is missing or cannot be read. */
function withReader<T>(fallback: T, read: (db: Database.Database) => T): T {
  try {
    const db = searchReader();
    return db ? read(db) : fallback;
  } catch (err) {
    logger.warn('Search index unavailable', { error: err instanceof Error ? err.message : String(err) });
    resetReader();
    return fallback;
  }
}

function workerEntry(): { file: string; execArgv?: string[] } {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const built = path.join(here, 'search-index-worker.js');
  if (fs.existsSync(built)) return { file: built };
  // Running from source under tsx: the thread needs the same loader.
  return { file: path.join(here, 'search-index-worker.ts'), execArgv: ['--import', 'tsx'] };
}

/** Whether past work is indexed and searched: `features.historySearch`, unless the environment turns it off. */
export function historySearchOn(): boolean {
  return process.env.LATTICE_SEARCH_INDEX !== 'off' && isFeatureOn('historySearch');
}

/**
 * Starts the indexer when history search is on, and starts or stops it when
 * the setting changes, so turning it on in Settings needs no restart.
 */
export function startSearchIndexerWhenOn(): void {
  if (historySearchOn()) startSearchIndexer();
  ConfigService.getInstance().onChange(() => {
    if (historySearchOn()) startSearchIndexer();
    else if (worker) void stopSearchIndexer();
  });
}

export function startSearchIndexer(): void {
  if (worker || process.env.LATTICE_SEARCH_INDEX === 'off') return;
  const { file, execArgv } = workerEntry();
  const data: SearchIndexWorkerData = { configDir: configDirNow(), ...WORKER_OPTIONS };
  try {
    worker = new Worker(file, { workerData: data, execArgv });
  } catch (err) {
    logger.error('Search indexer did not start', { error: err instanceof Error ? err.message : String(err) });
    return;
  }
  worker.unref();
  worker.on('message', (message: SearchIndexWorkerReport) => {
    if (message.type === 'ready') resetReader();
    else if (message.type === 'error') logger.error('Search indexer pass failed; it retries', { error: message.message });
  });
  worker.on('error', (err) => logger.error('Search indexer thread failed', { error: err.message }));
  worker.on('exit', () => { worker = null; });
  logger.info('Search indexer started');
}

export async function stopSearchIndexer(): Promise<void> {
  resetReader();
  const running = worker;
  if (!running) return;
  running.postMessage({ type: 'stop' } satisfies SearchIndexWorkerMessage);
  // A slice in progress finishes and commits; one that does not within 2s is cut off and redone next start.
  await Promise.race([
    new Promise<void>((resolve) => running.once('exit', () => resolve())),
    new Promise<void>((resolve) => setTimeout(() => { void running.terminate().then(() => resolve()); }, 2000)),
  ]);
}

/** Tell the indexer a conversation has something new, after one of the events that matter. */
export function noteSearchableEvent(type: string, conversationId: string): void {
  if (!worker || !CHANGE_EVENTS.has(type)) return;
  worker.postMessage({ type: 'changed', conversationId } satisfies SearchIndexWorkerMessage);
}

export interface SearchResult {
  /** `target` is the message a hit opens at; null for a project note, which opens as itself. */
  hits: Array<SearchHit & { target: { messageId: string; seq: number } | null }>;
  /** Null when there is nothing in progress to report: history search is off, or the indexer is not running. */
  coverage: SearchCoverage | null;
  /** False while history search is off in Settings; past work is then not searched at all. */
  enabled: boolean;
}

/** Where in the chat each note was written, as the page names it. One with nothing before it is left out. Without history search it is read from the log. */
export function messagesBefore(conversationId: string, seqs: readonly number[]): Map<number, string> {
  if (seqs.length === 0) return new Map();
  if (!historySearchOn()) return messagesBeforeNotesInLog(DatabaseProvider.getInstance().getDb(), conversationId, seqs);
  return withReader(new Map<number, string>(), (db) => messagesBeforeNotes(db, conversationId, seqs));
}

/** A note, null once it is hidden or gone, or 'unavailable' while the index cannot be read. */
export function readNote(conversationId: string, seq: number): SearchNote | null | 'unavailable' {
  if (!historySearchOn()) return 'unavailable';
  return withReader<SearchNote | null | 'unavailable'>('unavailable', (db) => readSearchNote(db, conversationId, seq));
}

export function searchPastWork(query: string, limit: number): SearchResult {
  if (!historySearchOn()) return { hits: [], coverage: null, enabled: false };
  // An unreadable index while the indexer runs is one it is still creating; with no indexer, nothing is coming.
  return withReader<SearchResult>({ hits: [], coverage: worker ? UNAVAILABLE : null, enabled: true }, (db) => {
    const gone: number[] = [];
    const hits = searchIndex(db, query, limit, (id) => gone.push(id)).map((hit) => ({
      ...hit,
      target: hit.messageId ? { messageId: hit.messageId, seq: hit.seq } : null,
    }));
    if (gone.length > 0) worker?.postMessage({ type: 'gone', docIds: gone } satisfies SearchIndexWorkerMessage);
    // Coverage only means something while the indexer is working through it.
    return { hits, coverage: worker ? readCoverage(db) : null, enabled: true };
  });
}
