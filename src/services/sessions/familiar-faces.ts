/**
 * Who takes a new session: somebody who kept something from work like it, if
 * they are free and it suits; then somebody who did work like it in the same
 * project on the same model; and otherwise somebody new.
 *
 * Whoever comes only for the work they did brings nothing: neither they nor
 * whoever dispatched them is told, and what they once kept stays out of the
 * session (`cameWithNothing` in people.ts).
 *
 * The user is never asked. Whoever dispatches is told who came and why, and can ask
 * for somebody new, which is what a second opinion needs. The fit goes by words,
 * so whoever dispatches can also see what earlier work has in common with this
 * under other names, and name what was kept from it. It chooses only the
 * person: the model, the folder and the permissions stay as they were asked
 * for, and the session is a new one with none of the old one's context.
 */
import { getHarnessSessionManager } from '../../harness/setup.js';
import { appendCustomHarnessEvent } from '../../harness/harness-custom-events.js';
import type { CharacterItem } from '../../types/character.js';
import { CHARACTER_RETURNED_EVENT, type CharacterReturnedData } from '../../types/practice.js';
import { ALIKE, FRESH_EYES, weighFrom, whoSuits, workOf, type Familiar, type Fit, type Learned, type Weigh, type Work } from '../../utils/familiar-fit.js';
import { DatabaseProvider } from '../infrastructure/database-provider.js';
import { createLogger } from '../infrastructure/logger.js';
import { asParams, candidates, MAY_READ, toItems, viewerOf, type ItemRow } from './knowledge.js';
import { assignPerson, freeOf, projectOf, sittingsOf } from './people.js';
import { dispatchedTasksOf } from './sender-identity.js';
import { readWorkerRuntime } from './worker-runtime.js';

const logger = createLogger('FamiliarFaces');

/** An item as the fit reads it. */
export type Weighed = Learned & { item: CharacterItem };
export const weighed = (item: CharacterItem): Weighed =>
  ({ id: item.id, text: item.text, because: item.because, on: item.on?.title ?? null, reference: item.reference?.path ?? item.reference?.url ?? null, updatedAt: item.updatedAt, item });

/** Recent pieces of work, to tell a common word from a rare one. Enough that no one project is most of them. */
const RECENT_WORK = 300;
const WEIGHED_FOR_MS = 10 * 60_000;
/** As much of a brief as is compared, so that a pasted log can't hold up a dispatch. 289 of the last 300 were shorter (28 December 2026). */
const BRIEF = 4000;
type Weighing = { weigh: Weigh; at: number } | null;
let recent: Weighing = null, recentBriefs: Weighing = null;
const weighed300 = (had: Weighing, now: number, sql: string): NonNullable<Weighing> => (had && now - had.at < WEIGHED_FOR_MS ? had
  : { weigh: weighFrom(DatabaseProvider.getInstance().getDb().prepare(sql).pluck().all(RECENT_WORK) as string[]), at: now });
export function weighByRecentWork(now = Date.now()): Weigh {
  recent = weighed300(recent, now, 'SELECT substr(initial_prompt, 1, 200) FROM conversations WHERE initial_prompt IS NOT NULL ORDER BY created_at DESC LIMIT ?');
  return recent.weigh;
}
/** By the whole of what workers were asked and not how it opens, so that what every brief ends on (commit nothing, send screenshots) counts for little. */
function weighByRecentBriefs(now = Date.now()): Weigh {
  recentBriefs = weighed300(recentBriefs, now, `SELECT substr(initial_prompt, 1, ${BRIEF}) FROM conversations WHERE initial_prompt IS NOT NULL AND picked_up_from IS NOT NULL ORDER BY created_at DESC LIMIT ?`);
  return recentBriefs.weigh;
}
/** Test seam: each test has its own database. */
export function forgetRecentWork(): void { recent = null; recentBriefs = null; }

const BUSY = new Set(['working', 'starting', 'stopping']);
/** At work in a session that has been put away, which `free` can't see. One the user stopped stays out until it is put away, so isn't free. */
export const isAway = (characterId: string): boolean => sittingsOf(characterId).some((id) => BUSY.has(readWorkerRuntime(id)));

/** What anybody has kept that may be read from this conversation, the newest first; or the one with this id. */
export function keptHere(conversationId: string, { id, limit = 1 }: { id?: string; limit?: number }): CharacterItem[] {
  const viewer = viewerOf(conversationId);
  if (!viewer) return [];
  const rows = DatabaseProvider.getInstance().getDb()
    .prepare(`SELECT i.* FROM character_items i WHERE ${MAY_READ}${id === undefined ? '' : ' AND i.item_id = @id'} ORDER BY i.updated_at DESC, i.rowid DESC LIMIT @limit`)
    .all({ ...asParams(viewer), limit, ...(id === undefined ? {} : { id }) }) as ItemRow[];
  return toItems(rows, viewer);
}

/** A task that wants somebody who hasn't been at it before, in the words such tasks are given in here. A miss only means that somebody new comes. */
const ALONE = /\b(?:independent(?:ly)?|blind(?:ly|ed)?|fresh|unspoiled|without (?:earlier|spoilers))\b/i;
const OPENING = 1500;

/**
 * Everybody free who was a worker in this project on just this provider and
 * model, with each thing they were asked as something to go by. Nobody for a
 * session made only to check something, and none of the work of one. Nor for a
 * Claude session given no model, which is `unknown` until it says what it runs.
 */
function whoWorkedHere(conversationId: string): Familiar[] {
  const rows = DatabaseProvider.getInstance().getDb().prepare(
    `WITH RECURSIVE here(id) AS (SELECT @project UNION SELECT c.conversation_id FROM conversations c JOIN here ON c.picked_up_from = here.id),
       ran(provider, model) AS (SELECT provider, model FROM conversation_segments WHERE conversation_id = @conversationId ORDER BY sequence_number DESC LIMIT 1)
     SELECT k.character_id AS who, c.conversation_id AS id, k.began_at AS at, substr(c.initial_prompt, 1, ${BRIEF}) AS brief
       FROM here JOIN conversations c ON c.conversation_id = here.id JOIN character_sittings k ON k.conversation_id = c.conversation_id LEFT JOIN sessions i ON i.session_id = c.conversation_id
      WHERE c.conversation_id != @conversationId AND c.picked_up_from IS NOT NULL AND c.coordinator = 0 AND c.worker_role IS NULL AND COALESCE(i.created_hidden, 0) = 0
        AND NOT EXISTS (SELECT 1 FROM sessions s WHERE s.session_id = @conversationId AND s.created_hidden = 1)
        AND (SELECT COUNT(*) = SUM(g.provider = ran.provider AND g.model = ran.model AND g.model != 'unknown') FROM conversation_segments g, ran WHERE g.conversation_id = c.conversation_id)`,
  ).all({ conversationId, project: projectOf(conversationId) }) as { who: string; id: string; at: number; brief: string | null }[];
  const free = freeOf([...new Set(rows.map(({ who }) => who))]), people = new Map<string, Learned[]>();
  for (const { who, id, at, brief } of rows) {
    if (!free.has(who)) continue;
    const asked = dispatchedTasksOf(id).map((given, i): Learned => ({ id: `${id} ${i}`, text: given.task, because: i === 0 ? brief : null, updatedAt: given.at }));
    people.set(who, [...(people.get(who) ?? []), ...(asked.length ? asked : [{ id, text: '', because: brief, updatedAt: at }])]);
  }
  return [...people].map(([characterId, items]) => ({ characterId, items }));
}

/** Has whoever suits it best come, and the next best when they turn out to be at work. */
function seat<T extends Learned>(conversationId: string, people: readonly Familiar<T>[], wanted: Work, weigh: Weigh, least: number | undefined, because: (items: T[]) => string[]): Fit<T> | null {
  const away = new Set<string>();
  for (;;) {
    const fit = whoSuits(people.map((person) => ({ ...person, away: away.has(person.characterId) })), wanted, weigh, least);
    if (!fit) return null;
    // Asked of the few who would come rather than of everybody.
    if (!isAway(fit.characterId)) {
      const placed = assignPerson(conversationId, fit.characterId, { returnedBecause: because(fit.because) });
      if (placed.ok) return fit;
      if (placed.code !== 'busy') return null;
    }
    away.add(fit.characterId);
  }
}

/** `because` is what they had kept that brought them, and empty when it was only work they had done. */
export interface Arrival { characterId: string; because: CharacterItem[] }

/**
 * Settles who is in a session that was just created, and returns them if they
 * are familiar. A failure means somebody new comes: the work goes ahead either way.
 */
export function whoComes(conversationId: string, work: { task?: string | null; brief: string; somebodyNew?: boolean; like?: string }): Arrival | null {
  try {
    const [named] = work.like && !work.somebodyNew ? keptHere(conversationId, { id: work.like }) : [];
    if (named && !isAway(named.characterId) && assignPerson(conversationId, named.characterId, { returnedBecause: [named.id] }).ok) {
      logger.info('Whoever kept something took a new session like it', { conversationId, characterId: named.characterId, because: named.id });
      return { characterId: named.characterId, because: [named] };
    }
    if (!work.somebodyNew) {
      const wanted = workOf(work.task, work.brief);
      const people: Familiar<Weighed>[] = candidates(conversationId, { about: `${work.task ?? ''}\n${work.brief}`, limit: 20 })
        .filter(({ free }) => free)
        .map(({ characterId, items }) => ({ characterId, items: items.map(({ item }) => weighed(item)) }));
      const knows = seat(conversationId, people, wanted, weighByRecentWork(), undefined, (items) => items.map(({ id }) => id));
      if (knows) {
        logger.info('Somebody familiar took a new session', { conversationId, characterId: knows.characterId, because: knows.because.map(({ id }) => id), score: Number(knows.score.toFixed(2)) });
        return { characterId: knows.characterId, because: knows.because.map(({ item }) => item) };
      }
      // Whoever was asked for by name isn't swapped for somebody else who has only been here before.
      if (!work.like && !ALONE.test(work.task ?? '') && !FRESH_EYES.test(`${work.task ?? ''}\n${work.brief.slice(0, OPENING)}`)) {
        const did = seat(conversationId, whoWorkedHere(conversationId), wanted, weighByRecentBriefs(), ALIKE, () => []);
        if (did) {
          logger.info('Somebody who did work like it took a new session, with nothing from it', { conversationId, characterId: did.characterId, score: Number(did.score.toFixed(2)) });
          return { characterId: did.characterId, because: [] };
        }
      }
    }
    assignPerson(conversationId, 'new');
  } catch (err) {
    logger.warn('Could not look for somebody familiar', { conversationId, error: err instanceof Error ? err.message : String(err) });
  }
  return null;
}

/** Written once the session has a log to write in. */
export function noteReturn(conversationId: string, { characterId, because }: Arrival): void {
  const manager = getHarnessSessionManager();
  if (manager) appendCustomHarnessEvent(manager, conversationId, CHARACTER_RETURNED_EVENT, { characterId, because: because.map(({ id }) => id) } satisfies CharacterReturnedData);
}
