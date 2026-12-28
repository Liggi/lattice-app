/**
 * Keeps who each conversation is with. A person has one conversation at a
 * time and may have many over time; the conversation is only a sitting with
 * them. What they know is in `knowledge.ts`, and is all that goes with them:
 * a new sitting is a new agent session with none of the last one's context.
 */
import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { SLEEP_AFTER_MS } from '../../constants/session-sleep.js';
import { HABITS, type Habit } from '../../types/character.js';
import { faceFor, ORIGINALS, type Seen } from '../../utils/cast.js';
import { DatabaseProvider } from '../infrastructure/database-provider.js';
import { nameNew } from './people-names.js';

const db = (): Database.Database => DatabaseProvider.getInstance().getDb();
const marks = (ids: readonly unknown[]): string => ids.map(() => '?').join(',');
const LAST = `COALESCE((SELECT MAX(e.timestamp) FROM harness_events e WHERE e.session_id = c.conversation_id), CAST(strftime('%s', c.updated_at) AS INTEGER) * 1000)`;

export interface Person { characterId: string; name: string; habit: Habit; look: number | null; figure: number | null; metAt: number }
type Row = { character_id: string; name: string; habit: Habit; look: number | null; figure: number | null; met_at: number };
const personFrom = (row: Row): Person => ({ characterId: row.character_id, name: row.name, habit: row.habit, look: row.look, figure: row.figure, metAt: row.met_at });

/** The project a conversation belongs to: whoever it works for, and whoever they do. Somebody on their own is their own. */
export function projectOf(conversationId: string): string {
  const above = db().prepare('SELECT picked_up_from AS above FROM conversations WHERE conversation_id = ?').pluck();
  const seen = new Set<string>();
  let at = conversationId;
  while (!seen.has(at)) {
    seen.add(at);
    const next = above.get(at) as string | null | undefined;
    if (!next) break;
    at = next;
  }
  return at;
}

function begin(conversationId: string, characterId: string, at: number, awaySince: number | null, because: readonly string[] | undefined): void {
  db().prepare('INSERT INTO character_sittings (conversation_id, character_id, began_at, away_since, because) VALUES (?, ?, ?, ?, ?)')
    .run(conversationId, characterId, at, awaySince, because ? JSON.stringify(because) : null);
}

/** The user's own name for somebody. False when somebody else has it. */
export function rename(characterId: string, name: string): boolean {
  if (db().prepare('SELECT 1 FROM character_people WHERE name = ? COLLATE NOCASE AND character_id != ?').get(name, characterId)) return false;
  db().prepare('UPDATE character_people SET name = ? WHERE character_id = ?').run(name, characterId);
  return true;
}

/** Somebody new. Their habit is the one it is longest since anybody was given. */
function meet(conversationId: string, at: number): string {
  const kept = db().prepare('SELECT habit FROM characters WHERE conversation_id = ?').pluck().get(conversationId) as Habit | undefined;
  const last = new Map((db().prepare('SELECT habit, MAX(rowid) AS turn FROM character_people GROUP BY habit').all() as { habit: string; turn: number }[]).map(({ habit, turn }) => [habit, turn]));
  const characterId = `char-${randomUUID()}`, habit = kept ?? [...HABITS].sort((a, b) => (last.get(a) ?? 0) - (last.get(b) ?? 0))[0];
  db().prepare('INSERT INTO character_people (character_id, habit, look, met_at) VALUES (?, ?, NULL, ?)').run(characterId, habit, at);
  begin(conversationId, characterId, at, null, undefined);
  nameNew(db());
  return characterId;
}

/** Who each of these conversations is with. One from before anybody was kept is given somebody now. */
export function peopleIn(conversationIds: readonly string[]): Map<string, Person> {
  const read = (): Map<string, Person> => new Map((db().prepare(`SELECT s.conversation_id AS id, p.* FROM character_sittings s JOIN character_people p ON p.character_id = s.character_id WHERE s.conversation_id IN (${marks(conversationIds)})`).all(...conversationIds) as (Row & { id: string })[])
    .map((row) => [row.id, personFrom(row)]));
  if (conversationIds.length === 0) return new Map();
  const had = read();
  if (had.size === new Set(conversationIds).size) return had;
  db().transaction(() => {
    const known = read(), created = db().prepare(`SELECT conversation_id AS id, created_at AS at FROM conversations WHERE conversation_id IN (${marks(conversationIds)}) ORDER BY created_at, conversation_id`).all(...conversationIds) as { id: string; at: string }[];
    for (const { id, at } of created) if (!known.has(id)) meet(id, Date.parse(at));
  })();
  return read();
}

/** Null only when there is no such conversation. */
export const personOf = (conversationId: string): string | null => peopleIn([conversationId]).get(conversationId)?.characterId ?? null;

/** Somebody who has never been in a picture, on a page about them. It is always the same, and isn't kept: who they look like is settled when they are first drawn in one. */
export const passingLook = (characterId: string): number => [...characterId].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 9973, 7) % ORIGINALS;

/**
 * What somebody is drawn as is settled the first time they are drawn, and then
 * is theirs everywhere. `look` is the one of the first thirteen that goes with
 * their place, which is all an older version knows them by.
 */
export function settleLook(characterId: string, project: string, look: number): { look: number; figure: number | null } {
  return db().transaction(() => {
    const seen = db().prepare(
      `SELECT COALESCE(p.figure, p.look) AS who, COUNT(*) AS visits, MAX(s.began_at) AS last, MAX(s.conversation_id = @project OR c.picked_up_from = @project) AS here
         FROM character_people p JOIN character_sittings s ON s.character_id = p.character_id LEFT JOIN conversations c ON c.conversation_id = s.conversation_id
        WHERE p.look IS NOT NULL GROUP BY p.character_id`,
    ).all({ project }) as Seen[];
    db().prepare('UPDATE character_people SET look = ?, figure = ? WHERE character_id = ? AND look IS NULL').run(look, faceFor(seen), characterId);
    return db().prepare('SELECT look, figure FROM character_people WHERE character_id = ?').get(characterId) as { look: number; figure: number | null };
  }).immediate();
}
export function lookKnownIn(conversationId: string): number | null {
  return (db().prepare('SELECT p.look FROM character_sittings s JOIN character_people p ON p.character_id = s.character_id WHERE s.conversation_id = ?').pluck().get(conversationId) as number | null | undefined) ?? null;
}

/** Every conversation they have had, newest first, in any project: for the server's own checks, and never to be shown. */
export function sittingsOf(characterId: string): string[] {
  return db().prepare('SELECT conversation_id FROM character_sittings WHERE character_id = ? ORDER BY began_at DESC, rowid DESC').pluck().all(characterId) as string[];
}

/**
 * Which of these people are in no session that is still out. Somebody's own
 * solo session is over once it has gone to sleep, because nothing puts it away
 * for another week.
 */
export function freeOf(characterIds: readonly string[], now = Date.now()): Set<string> {
  if (characterIds.length === 0) return new Set();
  const out = db().prepare(
    `SELECT s.character_id AS id, c.picked_up_from IS NULL AND c.coordinator = 0 AS solo, ${LAST} AS last FROM character_sittings s
       JOIN conversations c ON c.conversation_id = s.conversation_id
       LEFT JOIN sessions i ON i.session_id = s.conversation_id
      WHERE s.character_id IN (${marks(characterIds)}) AND COALESCE(i.archived, 0) = 0`,
  ).all(...characterIds) as { id: string; solo: number; last: number }[];
  const busy = new Set(out.filter(({ solo, last }) => !solo || now - last <= SLEEP_AFTER_MS).map(({ id }) => id));
  return new Set(characterIds.filter((id) => !busy.has(id)));
}

/**
 * They came back only because they had done work like it, and with nothing they
 * had kept. In this conversation they have what they learn in it and no more,
 * as somebody new would (`goesBy` in practice.ts, and `learn`).
 */
export function cameWithNothing(conversationId: string): boolean {
  return db().prepare(`SELECT 1 FROM character_sittings WHERE conversation_id = ? AND because = '[]'`).get(conversationId) !== undefined;
}

export type Assigned = { ok: true; characterId: string } | { ok: false; code: 'busy' | 'already-somebody' | 'not-found' };

/** Says who a new conversation is with, before anybody has asked. `new` is somebody nobody has met. `returnedBecause` is which of their notes brought them back, and with an empty list none come with them. */
export function assignPerson(conversationId: string, who: string, { returnedBecause }: { returnedBecause?: readonly string[] } = {}): Assigned {
  return db().transaction((): Assigned => {
    const exists = db().prepare('SELECT 1 FROM conversations WHERE conversation_id = ?').get(conversationId);
    const has = db().prepare('SELECT character_id FROM character_sittings WHERE conversation_id = ?').pluck().get(conversationId) as string | undefined;
    if (!exists) return { ok: false, code: 'not-found' };
    if (has) return has === who ? { ok: true, characterId: has } : { ok: false, code: 'already-somebody' };
    if (who === 'new') return { ok: true, characterId: meet(conversationId, Date.now()) };
    if (!db().prepare('SELECT 1 FROM character_people WHERE character_id = ?').get(who)) return { ok: false, code: 'not-found' };
    if (!freeOf([who]).has(who)) return { ok: false, code: 'busy' };
    const last = db().prepare(`SELECT MAX(${LAST}) FROM character_sittings s JOIN conversations c ON c.conversation_id = s.conversation_id WHERE s.character_id = ?`).pluck().get(who) as number | null;
    begin(conversationId, who, Date.now(), last ?? Date.now(), returnedBecause);
    return { ok: true, characterId: who };
  }).immediate();
}
