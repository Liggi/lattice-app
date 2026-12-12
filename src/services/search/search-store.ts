/**
 * Where the search index lives and how each side opens it.
 *
 * The index is its own file, `search.db`, next to the Lattice store in the
 * same configuration folder, created with the store's file mode. The indexer
 * opens the store read-only and is the only writer of the index, so the
 * server's connection stays the store's only writer and an index write can
 * never make one of the server's transactions fail. The server searches
 * through its own read-only connection to the index with the store attached,
 * so every hit is checked against the live store on the way out.
 *
 * The index is derived: when the file is missing the indexer creates it and
 * rebuilds from the start.
 */

import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { ensureSearchSchema, type IndexStores } from './search-index.js';

export const SEARCH_DB_FILENAME = 'search.db';
const STORE_FILENAME = 'session-info.db';

/**
 * How long a statement waits for a file another connection is writing. The
 * longest writes either side waits on are one index slice or one server event
 * transaction, both milliseconds; this only rides out a checkpoint.
 */
const BUSY_TIMEOUT_MS = 5000;

/** The indexer's connections: the store read-only, the index for writing (created when missing). */
export function openIndexStores(configDir: string): IndexStores {
  const storePath = path.join(configDir, STORE_FILENAME);
  const source = new Database(storePath, { readonly: true, fileMustExist: true });
  try {
    source.pragma(`busy_timeout = ${BUSY_TIMEOUT_MS}`);
    const indexPath = path.join(configDir, SEARCH_DB_FILENAME);
    if (!fs.existsSync(indexPath)) {
      // Readable by exactly whom the store is; SQLite gives the -wal and -shm files the same mode.
      const mode = fs.statSync(storePath).mode & 0o777;
      fs.writeFileSync(indexPath, '', { mode, flag: 'wx' });
      fs.chmodSync(indexPath, mode);
    }
    const index = new Database(indexPath, { fileMustExist: true });
    index.pragma('journal_mode = WAL');
    index.pragma(`busy_timeout = ${BUSY_TIMEOUT_MS}`);
    ensureSearchSchema(index);
    return { source, index };
  } catch (err) {
    source.close();
    throw err;
  }
}

/**
 * The server's search connection: the index read-only with the store
 * attached, which a read-only connection opens read-only too. The index is
 * the main database so the `search_*` names always mean the index file, even
 * if a store carries tables of the same name; the store's tables, which the
 * index never has, resolve to the store. Null while the index file does not
 * exist yet.
 */
export function openSearchReader(configDir: string): Database.Database | null {
  const indexPath = path.join(configDir, SEARCH_DB_FILENAME);
  if (!fs.existsSync(indexPath)) return null;
  const db = new Database(indexPath, { readonly: true, fileMustExist: true });
  try {
    db.pragma(`busy_timeout = ${BUSY_TIMEOUT_MS}`);
    db.prepare('ATTACH DATABASE ? AS store').run(path.join(configDir, STORE_FILENAME));
    return db;
  } catch (err) {
    db.close();
    throw err;
  }
}
