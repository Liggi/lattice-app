/**
 * Keeps which place each conversation has in the harbour and on the Moon, so
 * that a project is known by the same animal, land and crew on every device
 * and every visit. The choice is `utils/project-places.ts`. It is made the
 * first time anybody asks, and never again.
 */
import type Database from 'better-sqlite3';
import { ownPlace, placeFor, workersPlace, type Given, type Place } from '../../utils/project-places.js';
import { DatabaseProvider } from '../infrastructure/database-provider.js';
import { createLogger } from '../infrastructure/logger.js';
import { lookKnownIn } from './people.js';
import { stationOf } from './worker-stations.js';

const logger = createLogger('ProjectPlaces');
const db = (): Database.Database => DatabaseProvider.getInstance().getDb();

/** Whether a conversation leads others. One that wasn't started as a coordinator does from the first worker it sends out. */
const LEADS = '(c.coordinator = 1 OR EXISTS (SELECT 1 FROM conversations w WHERE w.picked_up_from = c.conversation_id))';
const USED = `COALESCE((SELECT MAX(e.timestamp) FROM harness_events e WHERE e.session_id = c.conversation_id), CAST(strftime('%s', c.updated_at) AS INTEGER) * 1000)`;
const marks = (ids: readonly unknown[]): string => ids.map(() => '?').join(',');

/** Projects are told apart from projects, and those with none from each other. */
type Kept = Given & { id: string; leads: number; used: number };

/** What each of these was given, giving it to any that have nothing yet. The one used last chooses first, so that the most recent projects are the most unlike each other. */
function givenTo(ids: readonly string[]): Map<string, Given> {
  const read = (): Map<string, Given> => new Map((db().prepare(`SELECT conversation_id AS id, country, dweller, crew FROM project_places WHERE conversation_id IN (${marks(ids)})`).all(...ids) as (Given & { id: string })[])
    .map(({ id, country, dweller, crew }) => [id, { country, dweller, crew }]));
  const had = read(), without = ids.filter((id) => !had.has(id));
  if (without.length === 0) return had;
  db().transaction(() => {
    const all = db().prepare(`SELECT p.conversation_id AS id, p.country, p.dweller, p.crew, ${LEADS} AS leads, ${USED} AS used FROM project_places p JOIN conversations c ON c.conversation_id = p.conversation_id ORDER BY p.rowid DESC`).all() as Kept[];
    const rows = db().prepare(`SELECT c.conversation_id AS id, ${LEADS} AS leads, ${USED} AS used FROM conversations c WHERE c.conversation_id IN (${marks(without)}) ORDER BY used DESC`).all(...without) as Pick<Kept, 'id' | 'leads' | 'used'>[];
    const give = db().prepare('INSERT INTO project_places (conversation_id, country, dweller, crew, given_at) VALUES (@id, @country, @dweller, @crew, @at)');
    for (const row of rows) {
      // Of those used in the same second, the one given its place last counts as the nearest.
      const nearest = all.filter(({ leads }) => leads === row.leads).sort((a, b) => Math.abs(a.used - row.used) - Math.abs(b.used - row.used));
      const place = placeFor(nearest, lookKnownIn(row.id) ?? undefined);
      give.run({ ...place, id: row.id, at: Date.now() });
      all.unshift({ ...row, ...place });
    }
  })();
  return read();
}

/**
 * The places of these conversations. A worker nobody has looked at yet has no
 * look to go by, and is left out unless `seat` says to give it one, which
 * takes a read of its project's log. Nothing else waits on a place: if they
 * can't be read, everything is as it is without them, and the log says why.
 */
export function placesOf(ids: readonly string[], options: { seat?: boolean } = {}): Map<string, Place> {
  if (ids.length === 0) return new Map();
  try {
    return find(ids, options.seat ?? false);
  } catch (err) {
    logger.warn('Could not work out where conversations are', { count: ids.length, error: err instanceof Error ? err.message : String(err) });
    return new Map();
  }
}

function find(ids: readonly string[], seat: boolean): Map<string, Place> {
  const rows = db().prepare(`SELECT c.conversation_id AS id, c.picked_up_from AS project, c.promoted_at AS promoted, ${LEADS} AS leads FROM conversations c WHERE c.conversation_id IN (${marks(ids)})`).all(...ids) as { id: string; project: string | null; promoted: number | null; leads: number }[];
  const given = givenTo([...new Set(rows.map(({ id, project, leads }) => (leads || !project ? id : project)))]);
  const places = new Map<string, Place>();
  for (const { id, project, promoted, leads } of rows) {
    const it = given.get(leads || !project ? id : project);
    if (!it) continue;
    if (leads) places.set(id, promoted === null ? it : { ...it, camp: true });
    else if (!project) places.set(id, ownPlace(it));
    else {
      const station = stationOf(project, id, seat);
      if (station) places.set(id, workersPlace(it, station.look, station.place));
    }
  }
  return places;
}
