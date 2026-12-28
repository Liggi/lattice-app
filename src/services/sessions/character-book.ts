/**
 * What the pictures and the page show of each character (types/character.ts):
 * a short account of everybody in a project, read with its scene, and all
 * there is to say of one of them, read when somebody opens it.
 */
import type Database from 'better-sqlite3';
import { BELONGINGS, BELONGING_FOR, FIRST_TRAITS, type BelongingKind, type CharacterBook, type PersonBrief, type Trait } from '../../types/character.js';
import { personIn } from '../../utils/project-places.js';
import { DatabaseProvider } from '../infrastructure/database-provider.js';
import { createLogger } from '../infrastructure/logger.js';
import { experienceOf, PAGE } from './experience.js';
import { forgetEntry, habitsOf, isJournalId, journalOf, restoreEntry } from './journal.js';
import { asParams, forgetItem, itemsFor, MAY_READ, restoreItem, stateOf, sweep, THEIRS, viewerOf, type Forgotten, type ItemRow, type Viewer } from './knowledge.js';
import { passingLook, peopleIn, settleLook, sittingsOf, type Person } from './people.js';
import { placesOf } from './project-places.js';
import { drawn, shownMessages } from './shown-messages.js';
import { catchUp, settle, traitDetails, traitsOf } from './ways-of-working.js';
import { stationOf } from './worker-stations.js';

const logger = createLogger('CharacterBook');
const db = (): Database.Database => DatabaseProvider.getInstance().getDb();
const list = (values: readonly unknown[]): string => JSON.stringify(values);

/** Who they look like. Settled by where they are first drawn, which a page about them isn't. */
function lookIn(person: Person, conversationId: string, viewer: Viewer, drawn: boolean): Pick<PersonBrief, 'look' | 'figure'> {
  if (person.look !== null) return { look: person.look, figure: person.figure ?? undefined };
  if (!drawn) return { look: passingLook(person.characterId) };
  const place = placesOf([viewer.project]).get(viewer.project), who = conversationId === viewer.project ? 0 : stationOf(viewer.project, conversationId, true)?.look ?? 0;
  const { look, figure } = settleLook(person.characterId, viewer.project, place ? personIn(place, who) : who);
  return { look, figure: figure ?? undefined };
}

const isFirst = (trait: Trait): trait is PersonBrief['traits'][number] => (FIRST_TRAITS as readonly Trait[]).includes(trait);

interface Sitting { id: string; character: string; away: number | null; because: string | null; reopened: string | null; archived: number }
function briefs(conversationIds: readonly string[], viewer: Viewer, inScene: boolean): Map<string, PersonBrief> {
  const people = peopleIn(conversationIds), ids = [...new Set([...people.values()].map(({ characterId }) => characterId))];
  const traits = traitsOf(ids), habits = habitsOf(ids, viewer), belongings = new Map<string, Set<BelongingKind>>(), used = new Map<string, ItemRow>();
  // SQLite gives the rest of a row with its MAX.
  for (const row of db().prepare(`SELECT i.*, MAX(COALESCE(i.used_at, 0)) FROM ${THEIRS} WHERE i.character_id IN (SELECT value FROM json_each(@ids)) AND ${MAY_READ} GROUP BY i.character_id, i.kind`).all({ ...asParams(viewer), ids: list(ids) }) as ItemRow[]) {
    belongings.set(row.character_id, (belongings.get(row.character_id) ?? new Set()).add(BELONGING_FOR[row.kind]));
    if (row.used_at !== null && row.used_at > (used.get(row.character_id)?.used_at ?? 0)) used.set(row.character_id, row);
  }
  const sittings = new Map((db().prepare(`SELECT s.conversation_id AS id, s.character_id AS character, s.away_since AS away, s.because, i.unarchived_at AS reopened, i.archived FROM character_sittings s LEFT JOIN sessions i ON i.session_id = s.conversation_id WHERE s.conversation_id IN (SELECT value FROM json_each(?))`).all(list(conversationIds)) as Sitting[]).map((each) => [each.id, each]));
  const lead = peopleIn([viewer.project]).get(viewer.project)?.characterId;
  const together = db().prepare('SELECT 1 FROM character_sittings mine JOIN conversations c ON c.conversation_id = mine.conversation_id JOIN character_sittings theirs ON theirs.conversation_id = c.picked_up_from WHERE mine.character_id = ? AND mine.conversation_id != ? AND theirs.character_id = ? LIMIT 1');
  return new Map([...people].map(([id, person]) => {
    const sitting = sittings.get(id), last = used.get(person.characterId), reopened = Date.parse(sitting?.reopened ?? '') || null;
    const known = id !== viewer.project && lead !== undefined && together.get(person.characterId, id, lead) !== undefined;
    return [id, {
      characterId: person.characterId,
      name: person.name,
      ...lookIn(person, id, viewer, inScene),
      habit: person.habit,
      belongings: BELONGINGS.filter((kind) => belongings.get(person.characterId)?.has(kind)).map((kind) => ({ id: `b:${kind}`, kind })),
      knownFor: traits.get(person.characterId) ?? [],
      ...(habits.has(person.characterId) && { habits: habits.get(person.characterId) }),
      traits: (traits.get(person.characterId) ?? []).filter(isFirst),
      // Put away and picked up again is the same session, which was with the same people.
      returned: reopened ? { since: reopened, sameSession: true, together: id !== viewer.project }
        : sitting?.away ? { since: sitting.away, sameSession: false, together: known, ...(sitting.because === '[]' && { withNothing: true }) } : null,
      used: last ? { kind: BELONGING_FOR[last.kind], at: last.used_at!, state: stateOf(last, viewer) } : null,
    }];
  }));
}

/** Everybody in a conversation's scene. The scenes do without them if this can't be read, and the log says why. */
export function peopleHere(conversationId: string, workers: readonly string[]): Record<string, PersonBrief> {
  try {
    sweep();
    const viewer = viewerOf(conversationId);
    if (!viewer) return {};
    const here = [...new Set([conversationId, viewer.project, ...workers])];
    catchUp(here);
    return Object.fromEntries(briefs(here, viewer, true));
  } catch (err) {
    logger.warn('Could not work out who is here', { conversationId, error: err instanceof Error ? err.message : String(err) });
    return {};
  }
}

/** All that may be read of somebody from `viewerId`. Null when they have never been here and nothing of theirs may be read. */
export function bookOf(characterId: string, viewerId: string): CharacterBook | null {
  sweep();
  const viewer = viewerOf(viewerId);
  if (!viewer) return null;
  const { sitting, experience } = experienceOf(characterId, viewer), learned = learnedBy(characterId, viewerId)!, all = sittingsOf(characterId);
  if (!sitting && learned.total === 0) return null;
  catchUp(all);
  const journal = journalOf(characterId, viewer), shown = shownMessages(), details = traitDetails(characterId, viewer.project, journal?.entries).map((detail) => ({ ...detail, sources: drawn(detail.sources, shown) }));
  return {
    ...briefs([sitting ?? all[0]], viewer, false).values().next().value as PersonBrief,
    metAt: db().prepare('SELECT met_at FROM character_people WHERE character_id = ?').pluck().get(characterId) as number,
    journal,
    knownForDetails: details,
    traitDetails: details.filter(({ trait }) => isFirst(trait)),
    experience,
    learned,
  };
}

/** What they know from `offset` on, newest first, and how much there is. */
export function learnedBy(characterId: string, viewerId: string, offset = 0): CharacterBook['learned'] | null {
  const viewer = viewerOf(viewerId);
  if (!viewer) return null;
  const total = db().prepare(`SELECT COUNT(*) FROM ${THEIRS} WHERE i.character_id = @characterId AND ${MAY_READ}`).pluck().get({ ...asParams(viewer), characterId }) as number;
  const shown = shownMessages();
  return { total, entries: itemsFor(characterId, viewerId, { limit: PAGE, offset }).map((item) => ({ ...item, sources: drawn(item.sources, shown) })) };
}

/** Forgets an item, or takes a trait or something in their journal off somebody for good. */
export function forget(characterId: string, id: string, viewerId: string): Forgotten {
  if (isJournalId(id)) {
    const viewer = viewerOf(viewerId);
    return viewer && forgetEntry(characterId, id, viewer) ? 'forgotten' : 'not-found';
  }
  if (!id.startsWith('t:')) return forgetItem(id, viewerId);
  if (!bookOf(characterId, viewerId)) return 'not-found';
  db().prepare('INSERT OR IGNORE INTO character_dropped (character_id, id) VALUES (?, ?)').run(characterId, id);
  settle(characterId);
  return 'forgotten';
}
export function restore(characterId: string, id: string, viewerId: string): boolean {
  if (isJournalId(id)) {
    const viewer = viewerOf(viewerId);
    return viewer !== null && restoreEntry(characterId, id, viewer);
  }
  if (!id.startsWith('t:')) return restoreItem(id, viewerId);
  if (!bookOf(characterId, viewerId) || db().prepare('DELETE FROM character_dropped WHERE character_id = ? AND id = ?').run(characterId, id).changes === 0) return false;
  settle(characterId);
  return true;
}
