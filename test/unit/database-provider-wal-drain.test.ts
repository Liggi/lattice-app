/**
 * The drain at server startup must not wait for a reader.
 *
 * Two restarts on 2026-12-24 sat in it for 10.5 seconds each, the busy
 * timeout, while something else held an old snapshot open. The server is down
 * until it listens, and the wait copied nothing more than not waiting does.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { DatabaseProvider } from '../../src/services/infrastructure/database-provider.js';

let dir: string;

beforeEach(() => {
  DatabaseProvider.resetInstance();
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-wal-drain-'));
});

afterEach(() => {
  DatabaseProvider.resetInstance();
  fs.rmSync(dir, { recursive: true, force: true });
});

it('copies what it can at once when a reader holds an old snapshot, and the rest once it is done', () => {
  const provider = DatabaseProvider.getInstance(dir);
  const db = provider.getDb();
  const fill = (rows: number) => {
    const insert = db.prepare('INSERT INTO filler VALUES (randomblob(3900))');
    db.transaction(() => { for (let i = 0; i < rows; i++) insert.run(); })();
  };
  const passive = () => (db.pragma('wal_checkpoint(PASSIVE)') as Array<{ log: number; checkpointed: number }>)[0];
  db.exec('CREATE TABLE filler (body BLOB)');
  fill(200);
  const reader = new Database(provider.getDbPath(), { readonly: true });
  reader.exec('BEGIN');
  reader.prepare('SELECT count(*) FROM filler').get();
  fill(100);

  const started = Date.now();
  provider.drainWal();
  expect(Date.now() - started).toBeLessThan(5_000);

  // The 200 rows from before the snapshot are in the database file, the later 100 are not.
  const held = passive();
  expect(held.checkpointed).toBeGreaterThanOrEqual(200);
  expect(held.log - held.checkpointed).toBeGreaterThanOrEqual(100);
  // Every other statement still waits its turn for a lock.
  expect(db.pragma('busy_timeout', { simple: true })).toBe(10_000);

  reader.close();
  const freed = passive();
  expect(freed.checkpointed).toBe(freed.log);
  provider.drainWal();
  expect(fs.statSync(`${provider.getDbPath()}-wal`).size).toBe(0);
});
