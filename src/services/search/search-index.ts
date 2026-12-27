/**
 * The search index behind the palette's "past work" results: one row per thing
 * the reader can see in a conversation — their messages, the agent's replies
 * (with any screenshot captions), worker reports and answers, and a project's
 * decisions and findings — derived from `harness_events` and kept in the same
 * store. Tool calls, tool output, thinking, subagent traffic and server-written
 * preambles are never indexed.
 *
 * Plain functions over a Database, so the background indexer (a worker thread
 * with its own connection) and the read path (the server's shared connection)
 * use the same rules, and tests can drive both on an in-memory store.
 *
 * Visibility is checked twice: the indexer skips and purges conversations the
 * reader's lists never show (created hidden, another workspace, deleted), and
 * every read re-checks it and that the source event still exists, so a
 * conversation hidden or deleted after it was indexed never comes back.
 */

import type Database from 'better-sqlite3';
import { isWorkerInput, stripContextRestore, stripPreamble } from '../../types/worker-events.js';
import { PROJECT_NOTED_EVENT } from '../../types/project-state.js';
import { parseJson } from '../../utils/json.js';
import { SESSION_TYPE_INDEX } from '../../harness/sqlite-event-storage.js';

/** The event types the index reads; everything else in a conversation is skipped by index. */
export const INDEXED_EVENT_TYPES = ['input:sent', 'content', 'worker:reported', 'worker:answered', PROJECT_NOTED_EVENT] as const;

export type SearchDocKind = 'message' | 'reply' | 'report' | 'decision' | 'finding';

/**
 * The indexer's two connections. `source` is the Lattice store, opened
 * read-only: the indexer never writes it, so the server stays its only writer.
 * `index` is the separate search file, written only by the indexer. Reads that
 * need both (searching, opening a note) go through one read-only connection
 * to the index with the store attached; see search-store.ts.
 */
export interface IndexStores {
  source: Database.Database;
  index: Database.Database;
}

export function ensureSearchSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS search_docs (
      id INTEGER PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      message_id TEXT NOT NULL,
      first_seq INTEGER NOT NULL,
      last_seq INTEGER NOT NULL,
      kind TEXT NOT NULL,
      ts INTEGER NOT NULL,
      body TEXT NOT NULL,
      caption TEXT NOT NULL DEFAULT '',
      ends_in_text INTEGER NOT NULL DEFAULT 0,
      UNIQUE (conversation_id, message_id)
    );
    CREATE VIRTUAL TABLE IF NOT EXISTS search_fts USING fts5(
      body, caption,
      content = 'search_docs', content_rowid = 'id',
      tokenize = 'unicode61 remove_diacritics 2',
      prefix = '2 3'
    );
    CREATE TABLE IF NOT EXISTS search_index_state (
      conversation_id TEXT PRIMARY KEY,
      indexed_through INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS search_index_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);
}

/**
 * The conversations the reader's own lists can show: a sessions row, the main
 * workspace, and never created hidden — checked on either id, as
 * ConversationService.getCreatedHidden does. Archived ones count: the palette
 * already lists them, under Archived.
 */
const VISIBLE = `
  EXISTS (SELECT 1 FROM sessions vs WHERE vs.session_id = c.conversation_id AND COALESCE(vs.workspace, 'main') = 'main')
  AND c.workspace = 'main'
  AND NOT EXISTS (
    SELECT 1 FROM sessions h
    WHERE (h.session_id = c.conversation_id OR h.conversation_id = c.conversation_id) AND h.created_hidden = 1
  )`;

export function isVisibleConversation(db: Database.Database, conversationId: string): boolean {
  return db.prepare(`SELECT 1 FROM conversations c WHERE c.conversation_id = ? AND ${VISIBLE}`).get(conversationId) !== undefined;
}

// ---------------------------------------------------------------------------
// Writing

interface Piece {
  messageId: string;
  seq: number;
  ts: number;
  kind: SearchDocKind;
  text: string;
  /** For replies: whether this fragment is a text block that continues a text block (joined with no gap). */
  textBlock?: boolean;
  /** Replace the doc's body instead of appending (a note or report is whole). */
  whole?: boolean;
}

const CAPTION = /!\[([^\]\n]+)\]\(([^)\s]+)\)/g;

function captionsOf(body: string): string {
  return [...body.matchAll(CAPTION)].map((m) => m[1].trim()).filter(Boolean).join('\n');
}

/** What one event contributes to the index, as the thread shows it; null for anything the reader never sees. */
function piecesOf(event: { seq: number; timestamp: number; type: string; data: string }): Piece[] {
  const parsed = parseJson(event.data);
  if (!parsed || typeof parsed !== 'object') return [];
  const data = parsed as Record<string, unknown>;
  const base = { seq: event.seq, ts: event.timestamp };
  switch (event.type) {
    case 'input:sent': {
      if (data.source === 'command' || typeof data.text !== 'string') return [];
      const text = stripPreamble(stripContextRestore(data.text)).trim();
      if (!text || isWorkerInput(text)) return [];
      return [{ ...base, messageId: `h-${event.seq}`, kind: 'message', text, whole: true }];
    }
    case 'content': {
      // A subagent's traffic sits under its tool call, not in the thread.
      if (data.parentToolUseId) return [];
      const blocks = Array.isArray(data.blocks) ? data.blocks as Array<Record<string, unknown>> : [];
      const messageId = typeof data.messageId === 'string' && data.messageId ? `h-${data.messageId}` : `h-${event.seq}`;
      const out: Piece[] = [];
      for (const block of blocks) {
        if (block.type === 'text' && typeof block.text === 'string') out.push({ ...base, messageId, kind: 'reply', text: block.text, textBlock: true });
        else out.push({ ...base, messageId, kind: 'reply', text: '', textBlock: false });
      }
      return out;
    }
    case 'worker:reported':
    case 'worker:answered': {
      const text = typeof data.text === 'string' ? data.text.trim() : '';
      return text ? [{ ...base, messageId: `h-${event.seq}`, kind: event.type === 'worker:reported' ? 'report' : 'message', text, whole: true }] : [];
    }
    case PROJECT_NOTED_EVENT: {
      const text = [data.name, data.label, data.text, data.nextAction].filter((v): v is string => typeof v === 'string' && v.trim() !== '').join('\n');
      if (!text) return [];
      return [{ ...base, messageId: `note-${event.seq}`, kind: data.kind === 'decision' ? 'decision' : 'finding', text, whole: true }];
    }
    default:
      return [];
  }
}

interface DocRow {
  id: number;
  first_seq: number;
  body: string;
  caption: string;
  ends_in_text: number;
}

interface DocState {
  id: number | null;
  messageId: string;
  kind: SearchDocKind;
  firstSeq: number;
  lastSeq: number;
  ts: number;
  body: string;
  /** What the index holds now, to remove before writing the new text. */
  storedBody: string;
  storedCaption: string;
  endsInText: boolean;
}

/** Fold one piece into a doc's text the way the thread joins it. */
function apply(doc: DocState, piece: Piece): void {
  doc.lastSeq = piece.seq;
  doc.ts = piece.ts;
  if (piece.whole) {
    doc.body = piece.text;
    doc.endsInText = false;
    return;
  }
  // Text blocks that follow one another are one block in the thread, joined
  // as they stream; a text block after a tool call starts a new paragraph.
  if (piece.textBlock) doc.body += (doc.endsInText || !doc.body ? '' : '\n\n') + piece.text;
  doc.endsInText = piece.textBlock === true;
}

/**
 * Collects a slice's pieces per doc and writes each doc once, so a reply
 * streamed as hundreds of token events is tokenised once, not once per token.
 */
function writer(db: Database.Database, conversationId: string) {
  const find = db.prepare('SELECT id, first_seq, body, caption, ends_in_text FROM search_docs WHERE conversation_id = ? AND message_id = ?');
  const insert = db.prepare(`INSERT INTO search_docs (conversation_id, message_id, first_seq, last_seq, kind, ts, body, caption, ends_in_text)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const update = db.prepare('UPDATE search_docs SET last_seq = ?, ts = ?, body = ?, caption = ?, ends_in_text = ? WHERE id = ?');
  const ftsInsert = db.prepare('INSERT INTO search_fts (rowid, body, caption) VALUES (?, ?, ?)');
  const ftsDelete = db.prepare(`INSERT INTO search_fts (search_fts, rowid, body, caption) VALUES ('delete', ?, ?, ?)`);
  const docs = new Map<string, DocState>();
  return {
    add(piece: Piece): void {
      let doc = docs.get(piece.messageId);
      if (!doc) {
        const row = find.get(conversationId, piece.messageId) as DocRow | undefined;
        doc = row
          ? { id: row.id, messageId: piece.messageId, kind: piece.kind, firstSeq: row.first_seq, lastSeq: piece.seq, ts: piece.ts, body: row.body, storedBody: row.body, storedCaption: row.caption, endsInText: row.ends_in_text === 1 }
          : { id: null, messageId: piece.messageId, kind: piece.kind, firstSeq: piece.seq, lastSeq: piece.seq, ts: piece.ts, body: '', storedBody: '', storedCaption: '', endsInText: false };
        docs.set(piece.messageId, doc);
      }
      apply(doc, piece);
    },
    flush(): void {
      for (const doc of docs.values()) {
        const caption = captionsOf(doc.body);
        if (doc.id === null) {
          const id = Number(insert.run(conversationId, doc.messageId, doc.firstSeq, doc.lastSeq, doc.kind, doc.ts, doc.body, caption, doc.endsInText ? 1 : 0).lastInsertRowid);
          if (doc.body.trim()) ftsInsert.run(id, doc.body, caption);
          continue;
        }
        const changed = doc.body !== doc.storedBody;
        if (changed && doc.storedBody.trim()) ftsDelete.run(doc.id, doc.storedBody, doc.storedCaption);
        update.run(doc.lastSeq, doc.ts, doc.body, caption, doc.endsInText ? 1 : 0, doc.id);
        if (changed && doc.body.trim()) ftsInsert.run(doc.id, doc.body, caption);
      }
    },
  };
}

/**
 * A file was busy past busy_timeout. Nothing was written (a slice commits
 * whole with its cursor), so the same work can simply be tried again.
 */
export function isBusyError(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === 'string' && (code.startsWith('SQLITE_BUSY') || code.startsWith('SQLITE_LOCKED'));
}

export interface SliceResult {
  /** Whether the conversation is indexed up to its newest event. */
  done: boolean;
  events: number;
}

/**
 * Index up to `maxEvents` of one conversation's not-yet-indexed events, oldest
 * first, in one transaction with the cursor that records how far it got, so an
 * interrupted pass resumes exactly where it stopped. A conversation the reader
 * cannot see is purged instead.
 */
export function indexConversationSlice({ source, index }: IndexStores, conversationId: string, maxEvents: number): SliceResult {
  if (!isVisibleConversation(source, conversationId)) {
    purgeConversation(index, conversationId);
    return { done: true, events: 0 };
  }
  const cursor = (index.prepare('SELECT indexed_through FROM search_index_state WHERE conversation_id = ?').get(conversationId) as { indexed_through: number } | undefined)?.indexed_through ?? 0;
  const newest = (source.prepare('SELECT MAX(seq) AS seq FROM harness_events WHERE session_id = ?').get(conversationId) as { seq: number | null }).seq ?? 0;
  if (newest <= cursor) return { done: true, events: 0 };

  const types = INDEXED_EVENT_TYPES as readonly string[];
  // The seqs come from the (session, type, seq) index, so the bulky rows the
  // index never reads (tool output is most of the store) are never loaded.
  const rows = source.prepare(`
    SELECT seq, timestamp, type, data FROM harness_events
    WHERE session_id = ? AND seq IN (
      SELECT seq FROM harness_events INDEXED BY ${SESSION_TYPE_INDEX}
      WHERE session_id = ? AND type IN (${types.map(() => '?').join(',')}) AND seq > ? AND seq <= ?
      ORDER BY seq LIMIT ?)
    ORDER BY seq`).all(conversationId, conversationId, ...types, cursor, newest, maxEvents) as Array<{ seq: number; timestamp: number; type: string; data: string }>;
  // A full slice stops at its last row; a short one has read everything up to `newest`.
  const through = rows.length === maxEvents ? rows[rows.length - 1].seq : newest;

  // Parse first, then read the stored docs and write them in one IMMEDIATE
  // transaction on the index, which takes its write lock before reading, so the
  // docs it rewrites cannot change underneath it and the lock is held only for
  // the writes.
  const pieces = rows.flatMap((row) => piecesOf(row));
  const write = writer(index, conversationId);
  index.transaction(() => {
    for (const piece of pieces) write.add(piece);
    write.flush();
    index.prepare(`INSERT INTO search_index_state (conversation_id, indexed_through) VALUES (?, ?)
      ON CONFLICT(conversation_id) DO UPDATE SET indexed_through = excluded.indexed_through`).run(conversationId, through);
  }).immediate();
  return { done: through >= newest, events: rows.length };
}

/** Drop everything indexed for a conversation (hidden, moved out of the workspace, or deleted). */
export function purgeConversation(db: Database.Database, conversationId: string): void {
  db.transaction(() => {
    const docs = db.prepare('SELECT id, body, caption FROM search_docs WHERE conversation_id = ?').all(conversationId) as Array<{ id: number; body: string; caption: string }>;
    const ftsDelete = db.prepare(`INSERT INTO search_fts (search_fts, rowid, body, caption) VALUES ('delete', ?, ?, ?)`);
    for (const doc of docs) if (doc.body.trim()) ftsDelete.run(doc.id, doc.body, doc.caption);
    db.prepare('DELETE FROM search_docs WHERE conversation_id = ?').run(conversationId);
    db.prepare('DELETE FROM search_index_state WHERE conversation_id = ?').run(conversationId);
  }).immediate();
}

function visibleConversationIds(source: Database.Database): Set<string> {
  return new Set((source.prepare(`SELECT c.conversation_id AS id FROM conversations c WHERE ${VISIBLE}`).all() as Array<{ id: string }>).map((r) => r.id));
}

function indexedThrough(index: Database.Database): Map<string, number> {
  return new Map((index.prepare('SELECT conversation_id AS id, indexed_through AS seq FROM search_index_state').all() as Array<{ id: string; seq: number }>).map((r) => [r.id, r.seq]));
}

/** Indexed conversations the reader can no longer see, or that no longer exist. */
export function invisibleIndexedConversations({ source, index }: IndexStores): string[] {
  const visible = visibleConversationIds(source);
  return [...indexedThrough(index).keys()].filter((id) => !visible.has(id));
}

/**
 * Visible conversations with events the index has not read yet, most recently
 * active first, so recent work is searchable before old work. Each newest
 * event is one primary-key lookup.
 */
export function conversationsBehind({ source, index }: IndexStores): string[] {
  const latest = source.prepare(`
    WITH latest AS (
      SELECT c.conversation_id AS id,
             (SELECT MAX(seq) FROM harness_events e WHERE e.session_id = c.conversation_id) AS newest
      FROM conversations c
      WHERE ${VISIBLE}
    )
    SELECT id, newest, (SELECT timestamp FROM harness_events e WHERE e.session_id = latest.id AND e.seq = latest.newest) AS ts
    FROM latest WHERE newest IS NOT NULL`).all() as Array<{ id: string; newest: number; ts: number | null }>;
  const through = indexedThrough(index);
  return latest
    .filter((row) => row.newest > (through.get(row.id) ?? 0))
    .sort((a, b) => (b.ts ?? 0) - (a.ts ?? 0))
    .map((row) => row.id);
}

/**
 * Drop docs a search found with their source event gone. The search reports
 * them; the indexer, the index's only writer, checks each against the store
 * again before dropping it, so a late report cannot remove a live doc.
 */
export function dropDocsWithoutEvents({ source, index }: IndexStores, ids: number[]): number {
  const read = index.prepare('SELECT id, conversation_id, first_seq, body, caption FROM search_docs WHERE id = ?');
  const exists = source.prepare('SELECT 1 FROM harness_events WHERE session_id = ? AND seq = ?');
  const gone = ids
    .map((id) => read.get(id) as { id: number; conversation_id: string; first_seq: number; body: string; caption: string } | undefined)
    .filter((doc): doc is NonNullable<typeof doc> => doc !== undefined && !exists.get(doc.conversation_id, doc.first_seq));
  if (gone.length === 0) return 0;
  index.transaction(() => {
    const ftsDelete = index.prepare(`INSERT INTO search_fts (search_fts, rowid, body, caption) VALUES ('delete', ?, ?, ?)`);
    const remove = index.prepare('DELETE FROM search_docs WHERE id = ?');
    for (const doc of gone) {
      if (doc.body.trim()) ftsDelete.run(doc.id, doc.body, doc.caption);
      remove.run(doc.id);
    }
  }).immediate();
  return gone.length;
}

export interface SearchCoverage {
  /** Visible conversations with events not yet indexed, when the indexer last looked. */
  behind: number;
  /** Whether the indexer has finished at least one full pass. */
  complete: boolean;
}

/** Recorded by the indexer after each look at what is left. */
export function recordCoverage(db: Database.Database, behind: number): void {
  db.prepare(`INSERT INTO search_index_meta (key, value) VALUES ('behind', ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(String(behind));
}

export function readCoverage(db: Database.Database): SearchCoverage {
  const row = db.prepare(`SELECT value FROM search_index_meta WHERE key = 'behind'`).get() as { value: string } | undefined;
  if (!row) return { behind: -1, complete: false };
  const behind = Number(row.value);
  return { behind, complete: behind === 0 };
}

// ---------------------------------------------------------------------------
// Reading

export interface SearchHit {
  conversationId: string;
  /** The id the thread renders as `data-message-id`, or null for a project note, which has no row of its own. */
  messageId: string | null;
  /** Seq of the hit's first event: where history must reach to show it. */
  seq: number;
  kind: SearchDocKind;
  at: number;
  /** Text around the match, with the matched words between \u0001 and \u0002. */
  excerpt: string;
  /** The screenshot caption that matched, when the match was a caption. */
  caption: string | null;
  archived: boolean;
  /** The conversation's name, when it has one; the palette prefers the name its own lists show. */
  title: string | null;
}

/**
 * Turn what the reader typed into FTS queries, tried in order: the words as a
 * phrase, then every word anywhere. The last word may be a prefix in both.
 */
export function toFtsQueries(input: string): string[] {
  const words = input.toLowerCase().match(/[\p{L}\p{N}_]+/gu);
  if (!words || words.length === 0) return [];
  const anywhere = words.map((w, i) => `"${w}"${i === words.length - 1 ? '*' : ''}`).join(' ');
  return words.length > 1 ? [`"${words.join(' ')}"*`, anywhere] : [anywhere];
}

/**
 * At most this many hits from one conversation, so a conversation that says
 * the same thing a hundred times does not fill the list (on the synthetic
 * corpus, one conversation's repeated "What about the ledger export?" took all
 * twelve rows and hid the one reply that answered it).
 */
const PER_CONVERSATION = 2;
/** Candidates read per hit wanted, to fill the list after the per-conversation cap. */
const CANDIDATES_PER_HIT = 8;

/**
 * Exact phrase matches first, then matches with every word anywhere; within
 * each, best first (bm25, captions weighted above body text), newest first
 * among equals, and at most PER_CONVERSATION from each conversation. Each
 * hit is re-checked against the store: its conversation must still be visible
 * and its source event must still exist. A hit whose event is gone is left out
 * and reported through `onGone`, for the indexer to drop; this read never
 * writes.
 *
 * `db` is the search connection: the index with the store attached.
 */
export function searchIndex(db: Database.Database, input: string, limit = 20, onGone?: (docId: number) => void): SearchHit[] {
  const queries = toFtsQueries(input);
  if (queries.length === 0) return [];
  const select = db.prepare(`
    SELECT d.id, d.conversation_id, d.message_id, d.first_seq, d.kind, d.ts,
           snippet(search_fts, 0, char(1), char(2), '…', 18) AS body_snip,
           highlight(search_fts, 1, char(1), char(2)) AS caption_hl,
           bm25(search_fts, 1.0, 4.0) AS score,
           COALESCE(s.archived, 0) AS archived,
           COALESCE(NULLIF(s.custom_name, ''), s.project_name) AS title
    FROM search_fts
    JOIN search_docs d ON d.id = search_fts.rowid
    JOIN conversations c ON c.conversation_id = d.conversation_id
    LEFT JOIN sessions s ON s.session_id = c.conversation_id
    WHERE search_fts MATCH ? AND ${VISIBLE}
    ORDER BY score, d.ts DESC
    LIMIT ?`);
  type Row = {
    id: number; conversation_id: string; message_id: string; first_seq: number; kind: SearchDocKind; ts: number;
    body_snip: string; caption_hl: string; score: number; archived: number; title: string | null;
  };
  const seen = new Set<number>();
  const rows: Row[] = [];
  for (const query of queries) {
    for (const row of select.all(query, limit * CANDIDATES_PER_HIT) as Row[]) {
      if (!seen.has(row.id)) { seen.add(row.id); rows.push(row); }
    }
  }

  const eventExists = db.prepare('SELECT 1 FROM harness_events WHERE session_id = ? AND seq = ?');
  const hits: SearchHit[] = [];
  const perConversation = new Map<string, number>();
  for (const row of rows) {
    if ((perConversation.get(row.conversation_id) ?? 0) >= PER_CONVERSATION) continue;
    if (!eventExists.get(row.conversation_id, row.first_seq)) {
      onGone?.(row.id);
      continue;
    }
    const captionLine = row.caption_hl.split('\n').find((line) => line.includes('\u0001')) ?? null;
    hits.push({
      conversationId: row.conversation_id,
      messageId: row.message_id.startsWith('note-') ? null : row.message_id,
      seq: row.first_seq,
      kind: row.kind,
      at: row.ts,
      excerpt: row.body_snip,
      caption: captionLine,
      archived: row.archived === 1,
      title: row.title,
    });
    perConversation.set(row.conversation_id, (perConversation.get(row.conversation_id) ?? 0) + 1);
    if (hits.length >= limit) break;
  }
  return hits;
}

const DRAWN = `kind IN ('reply', 'message', 'report') AND body != ''`;
/**
 * The thread row a project note was written beside: the last reply or message
 * at or before it, so opening a decision lands on the conversation where it was
 * taken rather than at the bottom of the chat.
 */
export function messageBeforeNote(db: Database.Database, conversationId: string, seq: number): { messageId: string; seq: number } | null {
  const row = db.prepare(`
    SELECT message_id, first_seq FROM search_docs
    WHERE conversation_id = ? AND first_seq <= ? AND ${DRAWN}
    ORDER BY first_seq DESC LIMIT 1`).get(conversationId, seq) as { message_id: string; first_seq: number } | undefined;
  return row ? { messageId: row.message_id, seq: row.first_seq } : null;
}

/** The same for several notes of one conversation, in one reading of it: a long one takes 5 ms to go through. */
export function messagesBeforeNotes(db: Database.Database, conversationId: string, seqs: readonly number[]): Map<number, string> {
  const rows = db.prepare(`SELECT message_id, first_seq FROM search_docs WHERE conversation_id = ? AND first_seq <= ? AND ${DRAWN} ORDER BY first_seq`).all(conversationId, Math.max(...seqs)) as { message_id: string; first_seq: number }[];
  const found = new Map<number, string>();
  let i = 0;
  for (const seq of [...seqs].sort((a, b) => a - b)) {
    while (i < rows.length && rows[i].first_seq <= seq) i++;
    if (i > 0) found.set(seq, rows[i - 1].message_id);
  }
  return found;
}

/** The same, read from the conversation's own log for when there is no index: back from each note to the nearest message before it. */
export function messagesBeforeNotesInLog(source: Database.Database, conversationId: string, seqs: readonly number[]): Map<number, string> {
  const back = source.prepare(`SELECT seq, timestamp, type, data FROM harness_events WHERE session_id = ? AND seq <= ? AND type IN ('input:sent', 'content', 'worker:reported', 'worker:answered') ORDER BY seq DESC`);
  const found = new Map<number, string>();
  for (const seq of seqs) {
    for (const event of back.iterate(conversationId, seq) as IterableIterator<{ seq: number; timestamp: number; type: string; data: string }>) {
      const drawn = piecesOf(event).find(({ text }) => text.trim());
      if (drawn) { found.set(seq, drawn.messageId); break; }
    }
  }
  return found;
}

export interface SearchNote {
  conversationId: string;
  seq: number;
  kind: 'decision' | 'finding';
  /** The note's own kind as the project record wrote it (decision, update, close, park…). */
  noteKind: string;
  at: number;
  name: string | null;
  label: string | null;
  text: string | null;
  nextAction: string | null;
  /** The thread message written nearest before the note: context, not the note. */
  context: { messageId: string; seq: number } | null;
}

/**
 * One project note, read from its own event, for the palette's detail view.
 * Null when the conversation is not visible or the event is gone or is not a note.
 */
export function readSearchNote(db: Database.Database, conversationId: string, seq: number): SearchNote | null {
  if (!isVisibleConversation(db, conversationId)) return null;
  const row = db.prepare('SELECT timestamp, type, data FROM harness_events WHERE session_id = ? AND seq = ?').get(conversationId, seq) as { timestamp: number; type: string; data: string } | undefined;
  if (!row || row.type !== PROJECT_NOTED_EVENT) return null;
  const parsed = parseJson(row.data);
  if (!parsed || typeof parsed !== 'object') return null;
  const data = parsed as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null);
  return {
    conversationId,
    seq,
    kind: data.kind === 'decision' ? 'decision' : 'finding',
    noteKind: str(data.kind) ?? 'note',
    at: row.timestamp,
    name: str(data.name),
    label: str(data.label),
    text: str(data.text),
    nextAction: str(data.nextAction),
    context: messageBeforeNote(db, conversationId, seq),
  };
}
