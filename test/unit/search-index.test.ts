import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  conversationsBehind,
  dropDocsWithoutEvents,
  ensureSearchSchema,
  indexConversationSlice,
  invisibleIndexedConversations,
  messagesBeforeNotes,
  messagesBeforeNotesInLog,
  purgeConversation,
  readSearchNote,
  searchIndex,
  type IndexStores,
} from '@/services/search/search-index';
import { openIndexStores, openSearchReader, SEARCH_DB_FILENAME } from '@/services/search/search-store';

let db: Database.Database;
/** In memory, store and index are one connection; the two-file layout is tested at the end. */
let stores: IndexStores;
const seqs = new Map<string, number>();

function conversation(id: string, opts: { workspace?: string; hidden?: 'session' | 'conversation'; noSession?: boolean } = {}) {
  db.prepare(`INSERT INTO conversations (conversation_id, workspace) VALUES (?, ?)`).run(id, opts.workspace ?? 'main');
  if (!opts.noSession) db.prepare(`INSERT INTO sessions (session_id, workspace, created_hidden, archived) VALUES (?, ?, ?, 0)`).run(id, opts.workspace ?? 'main', opts.hidden === 'session' ? 1 : 0);
  if (opts.hidden === 'conversation') db.prepare(`INSERT INTO sessions (session_id, conversation_id, workspace, created_hidden) VALUES (?, ?, 'main', 1)`).run(`${id}-seg`, id);
}

function event(id: string, type: string, data: unknown): number {
  const seq = (seqs.get(id) ?? 0) + 1;
  seqs.set(id, seq);
  db.prepare(`INSERT INTO harness_events (session_id, seq, run_id, timestamp, type, data) VALUES (?, ?, 'r', ?, ?, ?)`).run(id, seq, seq * 1000, type, JSON.stringify(data));
  return seq;
}

const reply = (id: string, messageId: string, blocks: unknown[]) => event(id, 'content', { blocks, messageId, parentToolUseId: null });
const indexAll = (id: string) => { while (!indexConversationSlice(stores, id, 3).done) { /* next slice */ } };

function createSourceTables(target: Database.Database): void {
  target.exec(`
    CREATE TABLE harness_events (session_id TEXT, seq INTEGER, run_id TEXT, timestamp INTEGER, type TEXT, data TEXT, meta TEXT, PRIMARY KEY (session_id, seq)) WITHOUT ROWID;
    CREATE INDEX idx_harness_events_session_type_seq ON harness_events (session_id, type, seq DESC);
    CREATE TABLE conversations (conversation_id TEXT PRIMARY KEY, workspace TEXT NOT NULL DEFAULT 'main');
    CREATE TABLE sessions (session_id TEXT PRIMARY KEY, conversation_id TEXT, workspace TEXT NOT NULL DEFAULT 'main', created_hidden INTEGER, archived INTEGER NOT NULL DEFAULT 0, custom_name TEXT NOT NULL DEFAULT '', project_name TEXT);
  `);
}

beforeEach(() => {
  db = new Database(':memory:');
  seqs.clear();
  createSourceTables(db);
  ensureSearchSchema(db);
  stores = { source: db, index: db };
});

describe('search index', () => {
  it('finds the message before each note in the log as it does in the index', () => {
    conversation('c1');
    const early = event('c1', 'project:noted', { kind: 'open', text: 'Before anything was said' });
    const asked = event('c1', 'input:sent', { text: 'The ferry times look wrong' });
    const first = event('c1', 'project:noted', { kind: 'open', text: 'Check the ferry times' });
    reply('c1', 'said', [{ type: 'text', text: 'I will compare them' }]);
    reply('c1', 'ran', [{ type: 'tool_use', name: 'Bash', input: {} }]);
    const second = event('c1', 'project:noted', { kind: 'open', text: 'Compare the tables' });
    indexAll('c1');
    const found = messagesBeforeNotesInLog(db, 'c1', [second, early, first]);
    expect(Object.fromEntries(found)).toEqual({ [first]: `h-${asked}`, [second]: 'h-said' });
    expect(new Map([...found].sort())).toEqual(new Map([...messagesBeforeNotes(db, 'c1', [early, first, second])].sort()));
  });

  it('finds a reply streamed one token per event, at its first event', () => {
    conversation('c1');
    const first = reply('c1', 'codex-1', [{ type: 'text', text: 'The ledger' }]);
    for (const word of [' rounds', ' half', '-cent', ' amounts']) reply('c1', 'codex-1', [{ type: 'text', text: word }]);
    indexAll('c1');
    const [hit] = searchIndex(db, 'ledger rounds half-cent');
    expect(hit).toMatchObject({ conversationId: 'c1', messageId: 'h-codex-1', seq: first, kind: 'reply' });
  });

  it('matches a screenshot caption and says which', () => {
    conversation('c1');
    reply('c1', 'm1', [{ type: 'text', text: 'Here it is:\n\n![Claude usage on its own](/tmp/a.png)' }]);
    indexAll('c1');
    expect(searchIndex(db, 'usage on its own')[0].caption).toContain('\u0001');
  });

  it('indexes what the thread shows, not tools, subagents or server notes', () => {
    conversation('c1');
    event('c1', 'input:sent', { text: '[From the server: zebra note]\n[End of server note]\n\nplease check the queue' });
    reply('c1', 'm1', [{ type: 'tool_use', id: 't', name: 'Bash', input: { command: 'echo walrus' } }]);
    event('c1', 'result', { content: 'walrus output' });
    event('c1', 'content', { blocks: [{ type: 'text', text: 'walrus subagent' }], messageId: 'sub', parentToolUseId: 't' });
    indexAll('c1');
    expect(searchIndex(db, 'walrus')).toEqual([]);
    expect(searchIndex(db, 'zebra')).toEqual([]);
    expect(searchIndex(db, 'check the queue')).toHaveLength(1);
  });

  it('never indexes or returns hidden, fixture or orphaned conversations', () => {
    conversation('hidden-s', { hidden: 'session' });
    conversation('hidden-c', { hidden: 'conversation' });
    conversation('fixture', { workspace: 'fixture-verify' });
    conversation('orphan', { noSession: true });
    for (const id of ['hidden-s', 'hidden-c', 'fixture', 'orphan']) {
      event(id, 'input:sent', { text: 'okapi secret' });
      indexAll(id);
    }
    expect(searchIndex(db, 'okapi')).toEqual([]);
    expect(db.prepare('SELECT COUNT(*) AS n FROM search_docs').get()).toEqual({ n: 0 });
  });

  it('stops returning a conversation hidden after indexing, and purges it', () => {
    conversation('c1');
    event('c1', 'input:sent', { text: 'okapi plan' });
    indexAll('c1');
    expect(searchIndex(db, 'okapi')).toHaveLength(1);
    db.prepare('UPDATE sessions SET created_hidden = 1 WHERE session_id = ?').run('c1');
    expect(searchIndex(db, 'okapi')).toEqual([]);
    expect(invisibleIndexedConversations(stores)).toEqual(['c1']);
    purgeConversation(db, 'c1');
    expect(db.prepare('SELECT COUNT(*) AS n FROM search_docs').get()).toEqual({ n: 0 });
  });

  it('drops a hit whose event was deleted', () => {
    conversation('c1');
    const seq = event('c1', 'input:sent', { text: 'okapi plan' });
    indexAll('c1');
    db.prepare('DELETE FROM harness_events WHERE session_id = ? AND seq = ?').run('c1', seq);
    const gone: number[] = [];
    expect(searchIndex(db, 'okapi', 20, (id) => gone.push(id))).toEqual([]);
    expect(dropDocsWithoutEvents(stores, gone)).toBe(1);
    expect(db.prepare('SELECT COUNT(*) AS n FROM search_docs').get()).toEqual({ n: 0 });
  });

  it('resumes from its cursor and picks up events written between slices', () => {
    conversation('c1');
    reply('c1', 'm1', [{ type: 'text', text: 'first' }]);
    for (let i = 0; i < 5; i++) event('c1', 'input:sent', { text: `step ${i}` });
    expect(indexConversationSlice(stores, 'c1', 3).done).toBe(false);
    reply('c1', 'm1', [{ type: 'text', text: ' heron' }]);
    expect(conversationsBehind(stores)).toEqual(['c1']);
    indexAll('c1');
    expect(conversationsBehind(stores)).toEqual([]);
    expect(searchIndex(db, 'first heron')[0].messageId).toBe('h-m1');
  });

  it('records decisions and findings from the project record', () => {
    conversation('c1');
    event('c1', 'project:noted', { kind: 'decision', text: 'Refunds settle through the ledger export', by: 'coordinator' });
    event('c1', 'project:noted', { kind: 'update', name: 'Retry backoff', text: '', nextAction: 'Ship the capped queue', by: 'coordinator' });
    indexAll('c1');
    expect(searchIndex(db, 'refunds settle')[0]).toMatchObject({ kind: 'decision', messageId: null });
    expect(searchIndex(db, 'capped queue')[0].kind).toBe('finding');
  });
});

describe('search ranking', () => {
  it('takes at most two hits from one conversation', () => {
    conversation('busy');
    conversation('quiet');
    Array.from({ length: 10 }).forEach(() => event('busy', 'input:sent', { text: 'what about the ledger export?' }));
    reply('quiet', 'm1', [{ type: 'text', text: 'The ledger export rounds half-cent amounts toward zero.' }]);
    indexAll('busy');
    indexAll('quiet');
    const hits = searchIndex(db, 'ledger export');
    expect(hits.filter((h) => h.conversationId === 'busy')).toHaveLength(2);
    expect(hits.some((h) => h.conversationId === 'quiet')).toBe(true);
  });
});

describe('search phrase ranking', () => {
  it('puts the exact phrase ahead of the same words scattered', () => {
    conversation('scattered');
    conversation('exact');
    reply('scattered', 'm1', [{ type: 'text', text: 'Codex usage on its own branch, and its usage is on target.' }]);
    reply('exact', 'm2', [{ type: 'text', text: '![Claude usage on its own](/tmp/a.png)' }]);
    indexAll('scattered');
    indexAll('exact');
    expect(searchIndex(db, 'claude usage on its own').map((h) => h.conversationId)).toEqual(['exact']);
    expect(searchIndex(db, 'usage on its')[0].conversationId).toBe('exact');
  });
});

describe('reading a project note', () => {
  it('returns the note itself, with the nearest message only as context, and nothing once hidden', () => {
    conversation('c1');
    reply('c1', 'm1', [{ type: 'text', text: 'Unrelated reply' }]);
    const seq = event('c1', 'project:noted', { kind: 'park', name: 'Heron dashboard', text: 'Parked until next week', by: 'coordinator' });
    indexAll('c1');
    expect(searchIndex(db, 'heron')[0]).toMatchObject({ kind: 'finding', messageId: null, seq });
    expect(readSearchNote(db, 'c1', seq)).toMatchObject({ noteKind: 'park', name: 'Heron dashboard', text: 'Parked until next week', context: { messageId: 'h-m1' } });
    expect(readSearchNote(db, 'c1', seq - 1)).toBeNull();
    db.prepare('UPDATE sessions SET created_hidden = 1 WHERE session_id = ?').run('c1');
    expect(readSearchNote(db, 'c1', seq)).toBeNull();
  });
});

describe('the index in its own file', () => {
  let dir: string;
  let server: Database.Database;
  let reader: Database.Database | null = null;
  const storePath = () => path.join(dir, 'session-info.db');

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'search-index-'));
    server = new Database(storePath());
    server.pragma('journal_mode = WAL');
    // No waiting: a server statement that would have to wait on the indexer fails here.
    server.pragma('busy_timeout = 0');
    createSourceTables(server);
    fs.chmodSync(storePath(), 0o600);
    db = server;
    stores = openIndexStores(dir);
  });

  afterEach(() => {
    reader?.close();
    reader = null;
    stores.index.close();
    stores.source.close();
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const openReader = () => { reader = openSearchReader(dir); return reader!; };

  it('is created beside the store with its mode, and nothing writes the store but the server', () => {
    conversation('c1');
    event('c1', 'input:sent', { text: 'lantern' });
    indexAll('c1');
    for (const file of [SEARCH_DB_FILENAME, `${SEARCH_DB_FILENAME}-wal`]) {
      expect(fs.statSync(path.join(dir, file)).mode & 0o777).toBe(0o600);
    }
    expect(server.prepare(`SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE 'search_%'`).get()).toEqual({ n: 0 });
    expect(() => stores.source.exec(`DELETE FROM harness_events`)).toThrow(/readonly/);
    expect(() => openReader().exec(`DELETE FROM search_docs`)).toThrow(/readonly/);
  });

  it('never makes a server transaction fail or wait, whatever the indexer is doing', () => {
    conversation('c1');
    reply('c1', 'm1', [{ type: 'text', text: 'first lantern reply' }]);
    indexAll('c1');
    reply('c1', 'm1', [{ type: 'text', text: ' continues' }]);
    const readMax = server.prepare('SELECT MAX(seq) AS m FROM harness_events WHERE session_id = ?');
    const insert = server.prepare(`INSERT INTO harness_events (session_id, seq, run_id, timestamp, type, data) VALUES ('c1', ?, 'r', 0, 'input:sent', ?)`);
    const serverAppend = server.transaction((text: string) => {
      const seq = (readMax.get('c1') as { m: number }).m + 1;
      insert.run(seq, JSON.stringify({ text }));
    });

    // The server writes while a slice holds the index's write lock.
    const prepare = stores.index.prepare.bind(stores.index);
    let during: unknown = 'not run';
    stores.index.prepare = ((sql: string) => {
      const statement = prepare(sql);
      if (sql.includes('SELECT id, first_seq')) {
        const get = statement.get.bind(statement);
        statement.get = ((...args: unknown[]) => {
          const row = get(...args);
          if (during === 'not run') { try { serverAppend('kingfisher during the slice'); during = null; } catch (err) { during = err; } }
          return row;
        }) as typeof statement.get;
      }
      return statement;
    }) as typeof stores.index.prepare;
    indexConversationSlice(stores, 'c1', 500);
    stores.index.prepare = prepare;
    expect(during).toBeNull();

    // A slice commits between the server's read and its write: the case that failed with one file.
    const appendAroundSlice = server.transaction(() => {
      const seq = (readMax.get('c1') as { m: number }).m + 1;
      indexConversationSlice(stores, 'c1', 500);
      insert.run(seq, JSON.stringify({ text: 'osprey around the slice' }));
    });
    expect(() => appendAroundSlice()).not.toThrow();

    indexAll('c1');
    const search = openReader();
    for (const word of ['lantern continues', 'kingfisher', 'osprey']) expect(searchIndex(search, word)).toHaveLength(1);
  });

  it('checks visibility and deletion against the live store on every search', () => {
    conversation('c1');
    const seq = event('c1', 'input:sent', { text: 'heron plan' });
    event('c1', 'input:sent', { text: 'heron again' });
    indexAll('c1');
    const search = openReader();
    expect(searchIndex(search, 'heron')).toHaveLength(2);
    server.prepare('UPDATE sessions SET created_hidden = 1 WHERE session_id = ?').run('c1');
    expect(searchIndex(search, 'heron')).toEqual([]);
    server.prepare('UPDATE sessions SET created_hidden = 0 WHERE session_id = ?').run('c1');
    server.prepare('DELETE FROM harness_events WHERE session_id = ? AND seq = ?').run('c1', seq);
    const gone: number[] = [];
    expect(searchIndex(search, 'heron', 20, (id) => gone.push(id))).toHaveLength(1);
    // The indexer re-checks before dropping, so a report naming a live doc drops nothing.
    const live = (stores.index.prepare(`SELECT id FROM search_docs WHERE body = 'heron again'`).get() as { id: number }).id;
    expect(dropDocsWithoutEvents(stores, [...gone, live])).toBe(1);
    expect(stores.index.prepare('SELECT COUNT(*) AS n FROM search_docs').get()).toEqual({ n: 1 });
  });

  it('reads the index file even when the store has tables of the same name', () => {
    ensureSearchSchema(server);
    conversation('c1');
    event('c1', 'input:sent', { text: 'grebe rollout' });
    indexAll('c1');
    expect(searchIndex(openReader(), 'grebe')).toHaveLength(1);
  });

  it('rebuilds from the start when the index file is missing', () => {
    conversation('c1');
    event('c1', 'input:sent', { text: 'plover note' });
    indexAll('c1');
    stores.index.close();
    stores.source.close();
    for (const suffix of ['', '-wal', '-shm']) fs.rmSync(path.join(dir, SEARCH_DB_FILENAME + suffix), { force: true });
    expect(openSearchReader(dir)).toBeNull();
    stores = openIndexStores(dir);
    expect(conversationsBehind(stores)).toEqual(['c1']);
    indexAll('c1');
    expect(searchIndex(openReader(), 'plover')).toHaveLength(1);
  });
});
