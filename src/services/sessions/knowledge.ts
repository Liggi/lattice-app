/**
 * What each character knows (types/character.ts), and who may be told. Every
 * read says which conversation it is for, and gets only what that one's
 * project, repository and the user's own guidance allow. It all comes from
 * these tables: nothing here reads through a conversation's log, however long
 * that is.
 *
 * What the user corrects or has forgotten is final. A correction isn't
 * reworded or retired by an agent. Something forgotten is out of every read at
 * once, its words are deleted when the time to undo it is up, and only hashes
 * stay, so that the same message or the same words don't teach it again.
 */
import type Database from 'better-sqlite3';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import type { SessionEvent } from '@liggi/agent-ui-harness/protocol';
import { getEvent, getEvents, getEventsVersion } from '../../session-history/repository.js';
import type { Candidate, CharacterItem, ItemKind, ItemMaterial, ItemScope, ItemSource, ItemState, ItemUse, Learned, Lesson, NoteGist } from '../../types/character.js';
import { ITEM_KINDS, ITEM_SCOPES } from '../../types/character.js';
import { DECISION_ANSWERED_EVENT } from '../../types/decisions.js';
import { INBOX_QUEUED_EVENT, INBOX_READ_EVENT } from '../../types/inbox.js';
import { isWorkerInput, stripContextRestore, stripPreamble } from '../../types/worker-events.js';
import { DatabaseProvider } from '../infrastructure/database-provider.js';
import { createLogger } from '../infrastructure/logger.js';
import { assignmentTitles } from './assignment-titles.js';
import { ConversationService } from './conversation-service.js';
import { parseJson } from '../../utils/json.js';
import { cameWithNothing, freeOf, personOf, projectOf } from './people.js';
import { discardPicture, fingerprint, hasSecret, isGuidance, isPicture, isSecretFile, keepPicture, keptAt, referenceTo, repoOf, titleOf, whereIs } from './reference-files.js';
import { getWorkerActivityService } from './worker-activity.js';

const logger = createLogger('Knowledge');
const db = (): Database.Database => DatabaseProvider.getInstance().getDb();
const marks = (ids: readonly unknown[]): string => ids.map(() => '?').join(',');

/** Long enough to undo a tap made by mistake. */
export const UNDO_MS = 2 * 60_000;
/** How many people `candidates` gives: a generous shortlist, since whoever asks scores the fit itself. */
const SHORTLIST = 20;
/** More of a file than this is for opening in an editor, and would hold up the page. */
const READ_BYTES = 2 * 1024 * 1024;

/**
 * `said` is `repo` for the user's exact words alone. It is stored apart so that
 * the build before there was any such thing, which would show others all of the
 * agent's account, takes the item to be for its own project.
 */
type StoredScope = ItemScope | 'said';
const scopeOf = (row: Pick<ItemRow, 'scope'>): ItemScope => (row.scope === 'said' ? 'repo' : row.scope);
export interface ItemRow {
  item_id: string; character_id: string; kind: ItemKind; text: string; said: string | null; lasting: number; because: string | null; scope: StoredScope; widened: number;
  project_id: string; repo: string | null; hidden: number; ref_path: string | null; ref_url: string | null; ref_repo: string | null; ref_within: string | null; ref_title: string | null;
  seen: string | null; corrected: number; retired_at: number | null; retired_because: string | null; replaced_by: string | null; forgotten_at: number | null;
  gist: string | null; learned_at: number; learned_in: string; learned_seq: number; updated_at: number; used_at: number | null;
}

// ---------------------------------------------------------------------------
// Who may be told

export interface Viewer { conversationId: string; project: string; repo: string | null; folder: string; hidden: number }
export function viewerOf(conversationId: string): Viewer | null {
  const service = ConversationService.getInstance(), conversation = service.getConversation(conversationId);
  if (!conversation) return null;
  return { conversationId, project: projectOf(conversationId), repo: repoOf(conversation.workingDirectory)?.common ?? null, folder: conversation.workingDirectory, hidden: service.wasCreatedHidden(conversationId) ? 1 : 0 };
}

/** The one rule for what may be read, as SQL over `character_items i`. A session made only to check something keeps to itself. */
const WITHIN = `(i.project_id = @project OR (i.hidden = @hidden AND ((i.scope IN ('repo', 'said') AND i.repo = @repo) OR i.scope = 'anywhere')))`;
export const MAY_READ = `i.forgotten_at IS NULL AND i.retired_at IS NULL AND ${WITHIN}`;
/** For a read of only some people's: left to choose, SQLite goes through everything the viewer may read instead. */
export const THEIRS = 'character_items i INDEXED BY idx_character_items_character';
export const asParams = ({ project, repo, hidden }: Viewer): { project: string; repo: string | null; hidden: number } => ({ project, repo, hidden });

function readable(itemId: string, viewer: Viewer): ItemRow | null {
  return (db().prepare(`SELECT i.* FROM character_items i WHERE i.item_id = @itemId AND ${MAY_READ}`).get({ ...asParams(viewer), itemId }) as ItemRow | undefined) ?? null;
}

const placeOf = (row: ItemRow, viewer: Viewer): string | null => (row.ref_path === null ? null : whereIs({ path: row.ref_path, repo: row.ref_repo, within: row.ref_within }, viewer.folder));
export function stateOf(row: ItemRow, viewer: Viewer): ItemState {
  if (row.ref_url !== null) return 'unchecked';
  if (row.ref_path === null) return 'current';
  const at = placeOf(row, viewer);
  return at === null ? 'missing' : fingerprint(at) === row.seen ? 'current' : 'changed';
}
/**
 * What an agent wrote is for its own project. Others are told only what a file
 * is called, or what the user said, unless the user has let them have the rest.
 */
const shares = (row: ItemRow): CharacterItem['othersSee'] => (row.scope === 'project' ? 'nothing' : row.scope === 'said' ? 'said' : row.kind === 'reference' && !row.widened ? 'name' : 'words');
const wordsOf = (row: ItemRow, viewer: Viewer): string => {
  if (row.project_id === viewer.project) return row.text;
  const shared = shares(row);
  return shared === 'name' ? row.ref_title! : shared === 'said' ? row.said! : row.text;
};
/** Whether its words may be read from here, and so changed or forgotten. It may be retired or forgotten already. */
const wordsReadable = (row: ItemRow, viewer: Viewer): boolean => row.project_id === viewer.project
  || (row.hidden === viewer.hidden && shares(row) === 'words' && (row.scope === 'anywhere' || (row.scope === 'repo' && row.repo === viewer.repo)));

const ESTABLISHED = `(EXISTS (SELECT 1 FROM character_item_uses u WHERE u.item_id = i.item_id AND u.later = 1) OR (i.kind = 'preference' AND (SELECT COUNT(*) FROM character_item_sources s WHERE s.item_id = i.item_id AND s.by_user = 1) > 1))`;

export function toItems(rows: readonly ItemRow[], viewer: Viewer): CharacterItem[] {
  if (rows.length === 0) return [];
  const ids = rows.map((row) => row.item_id);
  const sources = new Map<string, ItemSource[]>(), projects = new Map<string, string>();
  for (const { item_id, conversation_id, seq, by_user } of db().prepare(`SELECT * FROM character_item_sources WHERE item_id IN (${marks(ids)}) ORDER BY rowid`).all(...ids) as { item_id: string; conversation_id: string; seq: number; by_user: number }[]) {
    if (!projects.has(conversation_id)) projects.set(conversation_id, projectOf(conversation_id));
    if (projects.get(conversation_id) !== viewer.project) continue;
    sources.set(item_id, [...(sources.get(item_id) ?? []), { conversationId: conversation_id, seq, messageId: `h-${seq}`, byUser: by_user === 1 }]);
  }
  const titles = assignmentTitles();
  const established = new Set(db().prepare(`SELECT i.item_id FROM character_items i WHERE i.item_id IN (${marks(ids)}) AND ${ESTABLISHED}`).pluck().all(...ids) as string[]);
  return rows.map((row) => ({
    id: row.item_id,
    characterId: row.character_id,
    kind: row.kind,
    text: wordsOf(row, viewer),
    gist: row.gist !== null && wordsReadable(row, viewer) ? parseJson(row.gist) as NoteGist : null,
    // Leave to read what was written isn't leave to read what the user said.
    said: row.project_id === viewer.project || shares(row) === 'said' ? row.said : null,
    lasting: row.lasting === 1,
    because: row.project_id === viewer.project ? row.because : null,
    on: row.project_id === viewer.project ? { conversationId: row.learned_in, title: titles(row.learned_in, row.learned_at) } : null,
    scope: scopeOf(row),
    home: row.project_id === viewer.project,
    othersSee: shares(row),
    state: stateOf(row, viewer),
    reference: row.ref_path !== null ? { path: placeOf(row, viewer) ?? row.ref_path, title: row.ref_title!, image: isPicture(row.ref_path) }
      : row.ref_url !== null ? { url: row.ref_url, title: row.ref_title!, image: false } : null,
    sources: sources.get(row.item_id) ?? [],
    corrected: row.corrected === 1,
    established: established.has(row.item_id),
    learnedAt: row.learned_at,
    updatedAt: row.updated_at,
    usedAt: row.used_at,
  }));
}

// ---------------------------------------------------------------------------
// Finding what suits

const COMMON = new Set('about after again against all also and any are because been before being but can could did does done for from had has have how into its just like make more most need needs new not now off one only other our out over own same should some such than that the their them then there these they this those through too under until use using very was were what when where which while who why will with work would you your'.split(' '));
/** The words of a text that say what it is about, with the commonest endings off so that `checks` is `check`. */
export function subjectWords(text: string): Set<string> {
  return new Set((text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
    .filter((word) => (word.length > 2 || /[^\p{ASCII}]/u.test(word)) && !COMMON.has(word))
    .map((word) => (word.length > 4 ? word.replace(/(?:ing|ed|es|s)$/, '') : word)));
}

/** The items that share words with the work, best first. A word most items have counts for little. */
function byFit(rows: readonly ItemRow[], viewer: Viewer, about: string): { row: ItemRow; words: string[]; score: number }[] {
  const wanted = subjectWords(about), shared = rows.map((row) => ({ row, words: [...subjectWords(`${wordsOf(row, viewer)} ${row.ref_title ?? ''}`)].filter((word) => wanted.has(word)) }));
  const having = new Map<string, number>();
  for (const { words } of shared) for (const word of words) having.set(word, (having.get(word) ?? 0) + 1);
  return shared.filter(({ words }) => words.length > 0)
    .map((each) => ({ ...each, score: each.words.reduce((sum, word) => sum + Math.log(1 + rows.length / having.get(word)!), 0) }))
    .sort((a, b) => b.score - a.score || b.row.updated_at - a.row.updated_at || (a.row.item_id < b.row.item_id ? -1 : 1));
}

/** What somebody knows that may be read here: the items `about` something, `ids` of them, or the newest. `learnedIn` is only what they learned in that conversation. */
export function itemsFor(characterId: string, viewerId: string, { limit, about, ids, kind, learnedIn, offset = 0 }: { limit: number; about?: string; ids?: readonly string[]; learnedIn?: string; kind?: readonly ItemKind[]; offset?: number }): CharacterItem[] {
  const viewer = viewerOf(viewerId);
  if (!viewer || ids?.length === 0) return [];
  const where = `i.character_id = @characterId AND ${MAY_READ}${ids ? ' AND i.item_id IN (SELECT value FROM json_each(@ids))' : ''}${kind ? ' AND i.kind IN (SELECT value FROM json_each(@kind))' : ''}${learnedIn === undefined ? '' : ' AND i.learned_in = @learnedIn'}`;
  const params = { ...asParams(viewer), characterId, ...(ids && { ids: JSON.stringify(ids) }), ...(kind && { kind: JSON.stringify(kind) }), ...(learnedIn !== undefined && { learnedIn }) };
  const newest = `SELECT i.* FROM ${THEIRS} WHERE ${where} ORDER BY i.updated_at DESC, i.rowid DESC`;
  if (about === undefined) return toItems(db().prepare(`${newest} LIMIT @limit OFFSET @offset`).all({ ...params, limit, offset }) as ItemRow[], viewer);
  return toItems(byFit(db().prepare(newest).all(params) as ItemRow[], viewer, about).slice(offset, offset + limit).map(({ row }) => row), viewer);
}

/**
 * Who has something to go by for this work, best first; the same every time
 * for the same work. Something whose file is gone, and a conclusion whose file
 * has changed, say nothing for them.
 */
export function candidates(viewerId: string, { about, limit = SHORTLIST }: { about: string; limit?: number }): Candidate[] {
  const viewer = viewerOf(viewerId);
  if (!viewer) return [];
  const own = db().prepare('SELECT character_id FROM character_sittings WHERE conversation_id IN (?, ?)').pluck().all(viewerId, viewer.project) as string[];
  const fits = byFit(db().prepare(`SELECT i.* FROM character_items i WHERE ${MAY_READ}`).all(asParams(viewer)) as ItemRow[], viewer, about).filter(({ row }) => !own.includes(row.character_id));
  const people = new Map<string, { score: Map<string, number>; items: typeof fits }>();
  for (const fit of fits) {
    const person = people.get(fit.row.character_id) ?? { score: new Map<string, number>(), items: [] };
    // Knowing one thing ten times over is worth no more than knowing it.
    for (const word of fit.words) person.score.set(word, Math.max(person.score.get(word) ?? 0, fit.score / fit.words.length));
    person.items.push(fit);
    people.set(fit.row.character_id, person);
  }
  const ids = [...people.keys()], free = freeOf(ids);
  const known = new Map((db().prepare('SELECT character_id AS id, name, look FROM character_people WHERE character_id IN (SELECT value FROM json_each(?))').all(JSON.stringify(ids)) as { id: string; name: string; look: number | null }[]).map((each) => [each.id, each]));
  const sittings = db().prepare('SELECT s.conversation_id AS id, s.began_at AS at FROM character_sittings s WHERE s.character_id = ? ORDER BY s.began_at DESC, s.rowid DESC');
  const ranked = [...people].map(([characterId, { score, items }]) => ({ characterId, items, score: [...score.values()].reduce((sum, each) => sum + each, 0) }))
    .sort((a, b) => b.score - a.score || b.items[0].row.updated_at - a.items[0].row.updated_at || (a.characterId < b.characterId ? -1 : 1));
  const found: Candidate[] = [];
  for (const { characterId, items } of ranked) {
    if (found.length === limit) break;
    const read = toItems(items.slice(0, SHORTLIST).map(({ row }) => row), viewer);
    const good = read.flatMap((item, i) => (item.state === 'missing' || (item.state === 'changed' && item.kind !== 'reference') ? [] : [{ item, words: items[i].words }]));
    if (good.length === 0) continue;
    const here = (sittings.all(characterId) as { id: string; at: number }[]).find(({ id }) => projectOf(id) === viewer.project);
    found.push({ characterId, name: known.get(characterId)!.name, look: known.get(characterId)!.look, free: free.has(characterId), lastConversationId: here?.id ?? null, lastHereAt: here?.at ?? null, items: good });
  }
  return found;
}

// ---------------------------------------------------------------------------
// Learning

const hash = (...parts: (string | number)[]): string => createHash('sha256').update(parts.join('\0')).digest('hex');
const plain = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const refName = (row: Pick<ItemRow, 'ref_repo' | 'ref_within' | 'ref_path' | 'ref_url'>): string | null => (row.ref_url ?? (row.ref_repo !== null ? `${row.ref_repo} ${row.ref_within}` : row.ref_path));
/** Everyone the words could have been read by is who mustn't learn them again. */
const domains = (row: Pick<ItemRow, 'project_id' | 'repo' | 'scope' | 'hidden'>): string[] => [row.project_id, ...(row.scope !== 'project' && row.repo ? [`${row.hidden} ${row.repo}`] : []), ...(row.scope === 'anywhere' ? [`${row.hidden} *`] : [])];
/** A preference was called a check once, and what was forgotten as one stays forgotten. */
const calledOnce = (kind: ItemKind): string[] => (kind === 'preference' ? [kind, 'check'] : [kind]);
const textKeys = (within: readonly string[], kind: ItemKind, text: string): string[] => within.flatMap((domain) => calledOnce(kind).map((called) => hash('text', domain, called, plain(text))));
/** `Yes, do that.` is said of many things, so having it forgotten once can't bar it for good. */
const saidKeys = (within: readonly string[], kind: ItemKind, said: string | null): string[] => (said !== null && subjectWords(said).size > 1 ? textKeys(within, kind, said) : []);
const refKeys = (within: readonly string[], kind: ItemKind, ref: string | null): string[] => (ref === null || kind !== 'reference' ? [] : within.map((domain) => hash('ref', domain, ref)));
const sourceKeys = (kind: ItemKind, conversationId: string, seq: number): string[] => calledOnce(kind).map((called) => hash('source', conversationId, seq, called));
/** Every way something could be learned again, but for what it was corrected from. */
function keysOf(row: ItemRow): string[] {
  const within = domains(row), sources = db().prepare('SELECT conversation_id, seq FROM character_item_sources WHERE item_id = ?').all(row.item_id) as { conversation_id: string; seq: number }[];
  return [...textKeys(within, row.kind, row.text), ...saidKeys(within, row.kind, row.said), ...refKeys(within, row.kind, refName(row)), ...sources.flatMap((each) => sourceKeys(row.kind, each.conversation_id, each.seq))];
}

/** Whether this is one or more whole sentences of what they said. Part of one can say the opposite: `don't use blue` has `use blue` in it. */
export function quotes(words: string, text: string): boolean {
  const same = (part: string): string => part.toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').replace(/[\s.!?]+$/, '').trim();
  const parts = words.split(/(?<=[.!?])\s+|\n+/).filter((part) => same(part)), wanted = same(text);
  return parts.some((_, from) => parts.slice(from).some((__, more) => same(parts.slice(from, from + more + 1).join(' ')) === wanted));
}

/** The user's own words in this event, or null when it isn't a message of theirs. */
function usersWords(conversationId: string, seq: number): string | null {
  const event = getEvent(conversationId, seq) as SessionEvent | null;
  const data = (event?.data ?? {}) as { text?: string; source?: string; answer?: string };
  const type = event?.type as string | undefined;
  if (type === DECISION_ANSWERED_EVENT) return data.answer ?? null;
  if (type === INBOX_QUEUED_EVENT) return data.source === 'user' ? data.text ?? null : null;
  if (type !== 'input:sent' || data.source === 'command' || typeof data.text !== 'string') return null;
  // A worker's first input is its brief, and one that carries the inbox repeats what was queued there.
  if (ConversationService.getInstance().getConversation(conversationId)?.pickedUpFrom && getEvents(conversationId, { toSeq: seq - 1, types: ['input:sent'] }).length === 0) return null;
  if (getEvents(conversationId, { fromSeq: seq, types: [INBOX_READ_EVENT] }).some((read) => (read.data as { sentSeq?: number }).sentSeq === seq)) return null;
  const text = stripPreamble(stripContextRestore(data.text));
  return !text || isWorkerInput(text) ? null : text;
}

function sourceIn(viewer: Viewer, source: Lesson['source']): { conversationId: string; seq: number; at: number; words: string | null } | null {
  const conversationId = source.conversationId ?? viewer.conversationId;
  const event = Number.isInteger(source.seq) && projectOf(conversationId) === viewer.project ? getEvent(conversationId, source.seq) : null;
  return event && { conversationId, seq: source.seq, at: event.timestamp, words: source.byUser ? usersWords(conversationId, source.seq) : null };
}

const addSource = (itemId: string, { conversationId, seq, words }: NonNullable<ReturnType<typeof sourceIn>>): boolean => db()
  .prepare('INSERT OR IGNORE INTO character_item_sources (item_id, conversation_id, seq, by_user) VALUES (?, ?, ?, ?)').run(itemId, conversationId, seq, words === null ? 0 : 1).changes > 0;
const rowOf = (itemId: string): ItemRow | undefined => db().prepare('SELECT * FROM character_items WHERE item_id = ?').get(itemId) as ItemRow | undefined;

/** Open pages ask again for who is here. */
export function tell({ project, conversationId }: Pick<Viewer, 'project' | 'conversationId'>): void {
  getWorkerActivityService().emit('changed', { coordinator: project, worker: conversationId });
  if (conversationId !== project) getWorkerActivityService().emit('changed', { coordinator: conversationId, worker: conversationId });
}

const refused = (code: Extract<Learned, { status: 'refused' }>['code'], reason: string): Learned => ({ status: 'refused', code, reason });

/** Keeps something whoever this conversation is with has learned in it. The same evidence again changes nothing. */
export function learn(conversationId: string, lesson: Lesson): Learned {
  sweep();
  const viewer = viewerOf(conversationId), characterId = viewer && personOf(conversationId);
  if (!viewer || !characterId) return refused('not-found', 'There is no such conversation.');
  const text = lesson.text.trim(), quoted = lesson.said?.trim() || null, because = lesson.because?.trim() || null, { kind } = lesson;
  if (!text || !ITEM_KINDS.includes(kind)) return refused('empty', 'It needs a kind and something to say.');
  const source = sourceIn(viewer, lesson.source);
  if (!source) return refused('not-found', 'What it came from isn’t in this project.');

  const file = lesson.reference && 'path' in lesson.reference ? referenceTo(lesson.reference.path, viewer.folder) : null;
  const url = lesson.reference && 'url' in lesson.reference ? lesson.reference.url : null;
  if ([text, quoted ?? '', because ?? '', url ?? ''].some(hasSecret) || (file && isSecretFile(file.path))) return refused('secret', 'It looks like it has a key, a password or a token in it.');
  if (kind === 'reference' && !file && !url) return refused('no-reference', 'A reference needs the file or address it is.');
  if (url !== null && !/^https?:\/\//.test(url)) return refused('no-reference', `${url} isn’t a web address.`);
  if (file && !fs.existsSync(file.path)) return refused('no-reference', `There is nothing at ${file.path}.`);

  const about = file?.repo && file.within !== null && !file.within.startsWith('..') ? file.repo : null;
  const repo = about ?? viewer.repo;
  const said = quoted !== null && source.words !== null && quotes(source.words, quoted) ? quoted : null;
  // Naming a file or a message of the user's doesn't make an agent's own account of a project fit for others. Only the file itself is, or what
  // the user said holds from then on, if their words still say what it is about when read alone.
  const subject = subjectWords(text), clear = said !== null && [...subjectWords(said)].filter((word) => subject.has(word)).length > 1;
  const inRepo = repo !== null && (kind === 'reference' ? about !== null : kind === 'preference' && lesson.lasting === true && clear);
  const wanted = lesson.scope ?? 'project';
  const scope: StoredScope = wanted === 'anywhere' && kind === 'reference' && file && isGuidance(file.path) ? 'anywhere' : wanted !== 'project' && inRepo ? (kind === 'preference' ? 'said' : 'repo') : 'project';
  const lasting = kind === 'preference' && lesson.lasting === true && said !== null;
  const title = file ? titleOf(file.path) : url;
  const path = file && (file.repo === null ? keptAt(file.path) : file.path);
  const ref = { ref_repo: file?.repo ?? null, ref_within: file?.within ?? null, ref_path: path, ref_url: url }, name = refName(ref);

  const old = lesson.replaces ? readable(lesson.replaces, viewer) : null;
  const saidSince = (row: ItemRow): boolean => source.words !== null && (db().prepare('SELECT conversation_id, seq FROM character_item_sources WHERE item_id = ? AND by_user = 1').all(row.item_id) as { conversation_id: string; seq: number }[])
    .every((each) => (each.conversation_id === source.conversationId ? each.seq < source.seq : (getEvent(each.conversation_id, each.seq)?.timestamp ?? 0) < source.at));
  const supersede = (by: string): boolean => {
    if (!old || old.item_id === by || old.project_id !== viewer.project || old.kind !== kind || old.corrected || (old.said !== null && !saidSince(old))) return false;
    db().prepare('UPDATE character_items SET retired_at = ?, retired_because = ?, replaced_by = ? WHERE item_id = ?').run(Date.now(), because, by, old.item_id);
    return true;
  };

  // Somebody who came with nothing isn't handed what they once kept for saying the same again: it is kept a second time.
  const apart = cameWithNothing(conversationId), theirsHere = (row: ItemRow): boolean => !apart || row.learned_in === conversationId;
  const result = db().transaction((): Learned => {
    // Forgotten here, or anywhere that what was forgotten could be read.
    const within = [viewer.project, ...[...new Set([viewer.repo, repo])].flatMap((each) => (each ? [`${viewer.hidden} ${each}`] : [])), `${viewer.hidden} *`];
    const barred = db().prepare(`SELECT DISTINCT f.key, i.item_id, i.character_id, i.forgotten_at FROM character_forgotten f LEFT JOIN character_items i ON i.item_id = f.item_id WHERE f.key IN (SELECT value FROM json_each(?))`);
    const words = barred.all(JSON.stringify([...textKeys(within, kind, text), ...saidKeys(within, kind, said), ...sourceKeys(kind, source.conversationId, source.seq)])) as { item_id: string | null; character_id: string | null; forgotten_at: number | null }[];
    // Asking for it by name is a new wish, unlike an agent opening it again.
    const askedFor = source.words !== null && title !== null && source.words.toLowerCase().includes(title.toLowerCase());
    const refs = askedFor ? [] : barred.all(JSON.stringify(refKeys(within, kind, name))) as typeof words;
    const put = words.find((each) => each.item_id !== null && each.forgotten_at === null);
    // Words the user has since corrected.
    if (put?.character_id === characterId && readable(put.item_id!, viewer) && theirsHere(rowOf(put.item_id!)!)) return { status: 'known', item: toItems([rowOf(put.item_id!)!], viewer)[0], replaced: false };
    if (words.length + refs.length > 0) return refused('forgotten', 'The user had this forgotten or put it right.');

    const mine = db().prepare(`SELECT i.* FROM ${THEIRS} WHERE i.character_id = @characterId AND i.kind = @kind AND i.forgotten_at IS NULL AND ${WITHIN} ORDER BY i.project_id = @project DESC, i.retired_at IS NULL DESC, i.rowid`).all({ ...asParams(viewer), characterId, kind }) as ItemRow[];
    const known = mine.find((row) => theirsHere(row) && (kind === 'reference' ? refName(row) === name : plain(row.text) === plain(text)));
    const seen = file && fingerprint(file.path), now = Date.now();
    if (known) {
      if (!addSource(known.item_id, source)) return { status: 'known', item: toItems([known], viewer)[0], replaced: supersede(known.item_id) };
      db().prepare(`UPDATE character_items SET text = CASE WHEN kind = 'reference' AND corrected = 0 AND widened = 0 AND project_id = @project THEN @text ELSE text END,
          gist = CASE WHEN kind = 'reference' AND corrected = 0 AND widened = 0 AND project_id = @project AND text != @text THEN NULL ELSE gist END, seen = @seen, updated_at = @now, retired_at = NULL, retired_because = NULL, replaced_by = NULL,
          said = CASE WHEN @firm THEN @said ELSE said END, lasting = CASE WHEN @firm THEN @lasting ELSE lasting END WHERE item_id = @id`)
        // Hearing it again adds what the user said when there was nothing of theirs, or when now they say it holds from then on.
        .run({ firm: said !== null && known.project_id === viewer.project && known.corrected === 0 && known.scope === 'project' && (known.said === null || (lasting && known.lasting === 0)) ? 1 : 0, said, lasting: lasting ? 1 : 0, project: viewer.project, text, seen: known.ref_path === null ? null : file ? seen : fingerprint(placeOf(known, viewer) ?? '') ?? known.seen, now, id: known.item_id });
      return { status: 'known', item: toItems([rowOf(known.item_id)!], viewer)[0], replaced: supersede(known.item_id) };
    }
    const itemId = `item-${randomUUID()}`;
    if (file && path) keepPicture(file.path, path);
    db().prepare(
      `INSERT INTO character_items (item_id, character_id, kind, text, said, lasting, because, scope, project_id, repo, hidden, ref_path, ref_url, ref_repo, ref_within, ref_title, seen, learned_at, learned_in, learned_seq, updated_at)
       VALUES (@itemId, @characterId, @kind, @text, @said, @lasting, @because, @scope, @project, @repo, @hidden, @path, @url, @refRepo, @refWithin, @title, @seen, @now, @conversationId, @seq, @now)`,
    ).run({ itemId, characterId, kind, text, said, lasting: lasting ? 1 : 0, because, scope, project: viewer.project, repo, hidden: viewer.hidden, path, url, refRepo: ref.ref_repo, refWithin: ref.ref_within, title, seen, now, conversationId, seq: Math.max(source.conversationId === conversationId ? source.seq : 0, latestSeq(conversationId)) });
    addSource(itemId, source);
    return { status: 'learned', item: toItems([rowOf(itemId)!], viewer)[0], replaced: supersede(itemId) };
  }).immediate();
  if (result.status !== 'refused') tell(viewer);
  return result;
}

const TURNS = ['input:sent', 'turn:end', 'run:end'] as const;
const latestSeq = (conversationId: string): number => getEventsVersion(conversationId, TURNS).maxSeq;

/** The same thing asked for or found true again. What it rests on has been looked at, so it is current. */
export function reinforce(itemId: string, viewerId: string, given: Lesson['source']): CharacterItem | null {
  const viewer = viewerOf(viewerId), row = viewer && readable(itemId, viewer), source = viewer && sourceIn(viewer, given);
  if (!viewer || !row || !source) return null;
  if (addSource(itemId, source)) {
    const at = placeOf(row, viewer);
    db().prepare('UPDATE character_items SET seen = COALESCE(?, seen), updated_at = ? WHERE item_id = ?').run(at && fingerprint(at), Date.now(), itemId);
    tell(viewer);
  }
  return toItems([rowOf(itemId)!], viewer)[0];
}

/** An agent's own second thoughts. False when it isn't theirs to change, because the user put it right or it is known here only by name. */
export function retire(itemId: string, viewerId: string, because: string, replacedBy?: string): boolean {
  const viewer = viewerOf(viewerId), row = viewer && readable(itemId, viewer);
  if (!viewer || !row || row.corrected || !wordsReadable(row, viewer) || hasSecret(because) || replacedBy === itemId || (replacedBy !== undefined && !readable(replacedBy, viewer))) return false;
  db().prepare('UPDATE character_items SET retired_at = ?, retired_because = ?, replaced_by = ? WHERE item_id = ?').run(Date.now(), because.trim(), replacedBy ?? null, itemId);
  tell(viewer);
  return true;
}

/** Whether something was put to use. `offered` is not, and leaves no trace. */
export function recordUse(itemId: string, conversationId: string, seq: number, how: ItemUse): boolean {
  const viewer = viewerOf(conversationId), row = viewer && readable(itemId, viewer);
  if (!viewer || !row) return false;
  if (how === 'offered') return true;
  const changed = row.kind === 'reference' && how === 'opened' && stateOf(row, viewer) === 'changed';
  // Going by it in the turn it was learned in is that same piece of work.
  const later = conversationId !== row.learned_in || getEvents(conversationId, { fromSeq: row.learned_seq + 1, toSeq: seq, types: ['turn:end', 'run:end'] }).length > 0;
  const now = Date.now(), at = changed ? placeOf(row, viewer) : null;
  db().transaction(() => {
    db().prepare(`INSERT INTO character_item_uses (item_id, conversation_id, how, seq, later, changed, at) VALUES (@itemId, @conversationId, @how, @seq, @later, @changed, @now)
      ON CONFLICT (item_id, conversation_id, how) DO UPDATE SET seq = MAX(seq, excluded.seq), later = MAX(later, excluded.later), changed = MAX(changed, excluded.changed), at = excluded.at`)
      .run({ itemId, conversationId, how, seq, later: later ? 1 : 0, changed: changed ? 1 : 0, now });
    db().prepare('UPDATE character_items SET used_at = ?, seen = COALESCE(?, seen) WHERE item_id = ?').run(now, at && fingerprint(at), itemId);
  })();
  tell(viewer);
  return true;
}

// ---------------------------------------------------------------------------
// Putting right and forgetting

export type Corrected = { ok: true; item: CharacterItem } | { ok: false; code: 'not-found' | 'invalid'; reason: string };

/**
 * The user's own words for it, and who may be told. Neither has the limits an
 * agent's have, but for secrets. Sharing it lets out all its words, so it is
 * done only from the project it is from, where they can be read, and only by
 * choosing more people than before: saving what was already chosen does nothing.
 * How long it holds is apart from that, and changes nothing about who may be told.
 *
 * Once they put it in other words, what they said before no longer stands for
 * it. If that was all the others could read, there is nothing left to share
 * until they share the new words.
 */
export function correct(itemId: string, viewerId: string, { text, scope, lasting }: { text?: string; scope?: ItemScope; lasting?: boolean }): Corrected {
  const viewer = viewerOf(viewerId), row = viewer && readable(itemId, viewer);
  if (!viewer || !row) return { ok: false, code: 'not-found', reason: 'It isn’t here any more.' };
  const home = row.project_id === viewer.project, from = ITEM_SCOPES.indexOf(scopeOf(row)), to = scope === undefined ? from : ITEM_SCOPES.indexOf(scope);
  if (!home && to !== from) return { ok: false, code: 'invalid', reason: 'Who may see this can only be changed in the project it is from.' };
  if (text !== undefined && !wordsReadable(row, viewer)) return { ok: false, code: 'invalid', reason: 'What was written about this can only be changed in the project it is from.' };
  const holds = lasting ?? row.lasting === 1, longer = holds !== (row.lasting === 1);
  if (longer && !home) return { ok: false, code: 'invalid', reason: 'How long this holds can only be changed in the project it is from.' };
  if (longer && row.kind !== 'preference') return { ok: false, code: 'invalid', reason: 'Only something you wanted can hold from then on.' };
  const words = text?.trim() ?? row.text;
  if (!words || (scope !== undefined && !ITEM_SCOPES.includes(scope))) return { ok: false, code: 'invalid', reason: 'It needs some words.' };
  if (hasSecret(words)) return { ok: false, code: 'invalid', reason: 'It looks like it has a key, a password or a token in it.' };
  if (scope === 'repo' && row.repo === null) return { ok: false, code: 'invalid', reason: 'This didn’t come from a git repository.' };
  if (words === row.text && to === from && !longer) return { ok: true, item: toItems([row], viewer)[0] };
  const reworded = plain(words) !== plain(row.text), widened = to > from ? 1 : to === 0 ? 0 : row.widened;
  const reach: StoredScope = to !== from ? ITEM_SCOPES[to] : reworded && row.scope === 'said' ? 'project' : row.scope;
  db().transaction(() => {
    if (reworded) for (const key of [...textKeys(domains(row), row.kind, row.text), ...saidKeys(domains(row), row.kind, row.said)]) db().prepare('INSERT OR IGNORE INTO character_forgotten (item_id, key) VALUES (?, ?)').run(itemId, key);
    for (const key of textKeys(domains(row), row.kind, words)) db().prepare('DELETE FROM character_forgotten WHERE item_id = ? AND key = ?').run(itemId, key);
    // Saying what is so now is as good as looking again. Saying who may be told is not.
    const at = reworded ? placeOf(row, viewer) : null;
    db().prepare('UPDATE character_items SET text = ?, gist = CASE WHEN text = ? THEN gist END, said = CASE WHEN ? THEN NULL ELSE said END, lasting = ?, corrected = CASE WHEN ? THEN 1 ELSE corrected END, scope = ?, widened = ?, seen = COALESCE(?, seen), updated_at = ? WHERE item_id = ?')
      .run(words, words, reworded ? 1 : 0, holds ? 1 : 0, words !== row.text || longer ? 1 : 0, reach, widened, at && fingerprint(at), Date.now(), itemId);
  })();
  tell(viewer);
  return { ok: true, item: toItems([rowOf(itemId)!], viewer)[0] };
}

/** `elsewhere` is something known here only by name, which is for the project it is from to forget. */
export type Forgotten = 'forgotten' | 'elsewhere' | 'not-found';

/**
 * Takes something out of every read, and what it took the place of with it,
 * as far as that could be read from here.
 */
export function forgetItem(itemId: string, viewerId: string): Forgotten {
  sweep();
  const viewer = viewerOf(viewerId), found = viewer && readable(itemId, viewer);
  if (!viewer || !found) return 'not-found';
  if (!wordsReadable(found, viewer)) return 'elsewhere';
  const now = Date.now();
  db().transaction(() => {
    const chain = (db().prepare(`WITH RECURSIVE chain(id) AS (SELECT ? UNION SELECT i.item_id FROM character_items i JOIN chain ON i.replaced_by = chain.id) SELECT i.* FROM character_items i JOIN chain ON chain.id = i.item_id WHERE i.forgotten_at IS NULL`).all(itemId) as ItemRow[]).filter((row) => wordsReadable(row, viewer));
    const bar = db().prepare('INSERT OR IGNORE INTO character_forgotten (item_id, key) VALUES (?, ?)');
    for (const row of chain) {
      for (const key of keysOf(row)) bar.run(row.item_id, key);
      db().prepare('UPDATE character_items SET forgotten_at = ? WHERE item_id = ?').run(now, row.item_id);
    }
  })();
  setTimeout(() => {
    try { sweep(); } catch (err) { logger.warn('Could not delete what was forgotten', { error: err instanceof Error ? err.message : String(err) }); }
  }, UNDO_MS + 1_000).unref();
  tell(viewer);
  return 'forgotten';
}

/** Undoes `forgetItem`, for as long as the words are still there. */
export function restoreItem(itemId: string, viewerId: string): boolean {
  sweep();
  const viewer = viewerOf(viewerId), row = rowOf(itemId);
  if (!viewer || !row?.forgotten_at || !wordsReadable(row, viewer)) return false;
  db().transaction(() => {
    const chain = (db().prepare(`WITH RECURSIVE chain(id) AS (SELECT ? UNION SELECT i.item_id FROM character_items i JOIN chain ON i.replaced_by = chain.id) SELECT i.* FROM character_items i JOIN chain ON chain.id = i.item_id WHERE i.forgotten_at = ?`).all(itemId, row.forgotten_at) as ItemRow[]).filter((each) => wordsReadable(each, viewer));
    for (const each of chain) {
      // Words it was corrected from stay forgotten.
      for (const key of keysOf(each)) db().prepare('DELETE FROM character_forgotten WHERE item_id = ? AND key = ?').run(each.item_id, key);
      db().prepare('UPDATE character_items SET forgotten_at = NULL WHERE item_id = ?').run(each.item_id);
    }
  })();
  tell(viewer);
  return true;
}

/** Deletes what was forgotten too long ago to undo. Also run on the way into other calls, for any a restart left. */
export function sweep(now = Date.now()): void {
  const over = db().prepare('SELECT item_id AS id, ref_path AS at FROM character_items WHERE forgotten_at IS NOT NULL AND forgotten_at <= ?').all(now - UNDO_MS) as { id: string; at: string | null }[];
  if (over.length === 0) return;
  db().transaction(() => {
    for (const { id } of over) for (const table of ['character_item_sources', 'character_item_uses', 'character_items']) db().prepare(`DELETE FROM ${table} WHERE item_id = ?`).run(id);
  })();
  for (const { at } of over) if (at !== null && !db().prepare('SELECT 1 FROM character_items WHERE ref_path = ?').get(at)) discardPicture(at);
}

// ---------------------------------------------------------------------------

/** What an item's reference holds at this moment. */
export function material(itemId: string, viewerId: string): ItemMaterial | null {
  const viewer = viewerOf(viewerId), row = viewer && readable(itemId, viewer);
  if (!viewer || !row) return null;
  const [{ state, reference }] = toItems([row], viewer);
  if (!reference) return null;
  if (!reference.path || state === 'missing') return { state, reference, modifiedAt: null };
  const stat = fs.statSync(reference.path), modifiedAt = stat.mtimeMs;
  if (stat.isDirectory()) return { state, reference, modifiedAt, names: fs.readdirSync(reference.path).filter((name) => !name.startsWith('.')).sort() };
  if (reference.image || stat.size > READ_BYTES || isSecretFile(reference.path)) return { state, reference, modifiedAt };
  const held = fs.readFileSync(reference.path);
  return { state, reference, modifiedAt, ...(held.includes(0) ? {} : { text: held.toString('utf8') }) };
}
