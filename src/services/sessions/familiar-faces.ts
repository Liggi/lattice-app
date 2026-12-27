/**
 * Who takes a new session: somebody who has done work like it, if they are
 * free and it suits, and otherwise somebody new.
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
import { weighFrom, whoSuits, workOf, type Familiar, type Learned, type Weigh } from '../../utils/familiar-fit.js';
import { DatabaseProvider } from '../infrastructure/database-provider.js';
import { createLogger } from '../infrastructure/logger.js';
import { asParams, candidates, MAY_READ, toItems, viewerOf, type ItemRow } from './knowledge.js';
import { assignPerson, sittingsOf } from './people.js';
import { readWorkerRuntime } from './worker-runtime.js';

const logger = createLogger('FamiliarFaces');

/** An item as the fit reads it. */
export type Weighed = Learned & { item: CharacterItem };
export const weighed = (item: CharacterItem): Weighed =>
  ({ id: item.id, text: item.text, because: item.because, on: item.on?.title ?? null, reference: item.reference?.path ?? item.reference?.url ?? null, updatedAt: item.updatedAt, item });

/** Recent pieces of work, to tell a common word from a rare one. Enough that no one project is most of them. */
const RECENT_WORK = 300;
const WEIGHED_FOR_MS = 10 * 60_000;
let recent: { weigh: Weigh; at: number } | null = null;
export function weighByRecentWork(now = Date.now()): Weigh {
  if (recent && now - recent.at < WEIGHED_FOR_MS) return recent.weigh;
  const rows = DatabaseProvider.getInstance().getDb()
    .prepare('SELECT substr(initial_prompt, 1, 200) AS opening FROM conversations WHERE initial_prompt IS NOT NULL ORDER BY created_at DESC LIMIT ?')
    .all(RECENT_WORK) as { opening: string }[];
  recent = { weigh: weighFrom(rows.map(({ opening }) => opening)), at: now };
  return recent.weigh;
}
/** Test seam: each test has its own database. */
export function forgetRecentWork(): void { recent = null; }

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
      const wanted = workOf(work.task, work.brief), weigh = weighByRecentWork(), away = new Set<string>();
      const people: Familiar<Weighed>[] = candidates(conversationId, { about: `${work.task ?? ''}\n${work.brief}`, limit: 20 })
        .filter(({ free }) => free)
        .map(({ characterId, items }) => ({ characterId, items: items.map(({ item }) => weighed(item)) }));
      for (;;) {
        const fit = whoSuits(people.map((person) => ({ ...person, away: away.has(person.characterId) })), wanted, weigh);
        if (!fit) break;
        // Asked of the few who would come rather than of everybody.
        if (!isAway(fit.characterId)) {
          const because = fit.because.map(({ item }) => item);
          const placed = assignPerson(conversationId, fit.characterId, { returnedBecause: because.map(({ id }) => id) });
          if (placed.ok) {
            logger.info('Somebody familiar took a new session', { conversationId, characterId: fit.characterId, because: because.map(({ id }) => id), score: Number(fit.score.toFixed(2)) });
            return { characterId: fit.characterId, because };
          }
          if (placed.code !== 'busy') break;
        }
        away.add(fit.characterId);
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
