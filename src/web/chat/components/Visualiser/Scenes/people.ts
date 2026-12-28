/** Who stands where in a scene, and who they are, from the project's own list of workers. */

import { workerIsWorking, workerWaitingOn, type WorkerCardState } from '@/types/worker-events';
import { activityOf } from '@/utils/work-activity';
import { drawnAs } from '@/utils/cast';
import { seat, shown, type Station } from '@/utils/worker-stations';
import type { Bearing } from '../Crew/actors';
import type { Member } from '../Together/company';
import { BELONGINGS, type PersonBrief } from '@/types/character';

export function bearingOf(worker: WorkerCardState): Bearing {
  // The server could not ask, or is older than the question. Neither is a stopped worker.
  if (worker.runtime === undefined || worker.runtime === 'unknown') return 'unknown';
  if (workerIsWorking(worker)) return 'working';
  // Someone with a question for the coordinator is as stuck as someone waiting for a job.
  return worker.phase === 'asked' || workerWaitingOn(worker) !== null ? 'waiting' : 'resting';
}

/**
 * Who the picture has room for, by who they are to look at, and how many more
 * there are. The server says who that is and where each of them stands, so it
 * is the same on every device and after a reload. An older server says nothing
 * about it, and then everyone is where they would start.
 */
export function placeWorkers(workers: readonly WorkerCardState[]): { at: Map<number, { worker: WorkerCardState; station: Station }>; more: number } {
  const told = workers.some((worker) => worker.station !== undefined);
  const placed = told ? workers.flatMap((worker) => (worker.station ? [{ worker, station: worker.station }] : [])) : starting(workers);
  return { at: new Map(placed.map((each) => [each.station.look, each])), more: workers.filter((worker) => !worker.archived).length - placed.length };
}

/** Everybody in the project as people, by conversation. */
export type Briefs = Readonly<Record<string, PersonBrief>>;

/** Whose face each of the thirteen places has here, where it is somebody's own rather than the place's. */
export function facesOf(briefs: Briefs | undefined, conversationId: string, at: ReturnType<typeof placeWorkers>['at']): Map<number, number> {
  const sessions: [number, string][] = [[0, conversationId], ...[...at].map(([who, { worker }]): [number, string] => [who, worker.worker])];
  return new Map(sessions.flatMap(([who, session]) => (briefs?.[session] ? [[who, drawnAs(briefs[session])]] : [])));
}

/** What a scene draws of somebody besides their work. */
export function selfOf(brief: PersonBrief | undefined): Pick<Member, 'look' | 'habit' | 'carries' | 'familiar' | 'withNothing' | 'consulted'> {
  if (!brief) return {};
  const { habit, belongings, returned, used } = brief, has = new Set(belongings.map(({ kind }) => kind));
  return {
    look: drawnAs(brief), habit,
    carries: has.size ? BELONGINGS.filter((kind) => has.has(kind)) : undefined,
    familiar: returned?.together || undefined,
    withNothing: returned?.withNothing,
    consulted: used ? { at: used.at, uses: used.kind, blank: used.state === 'missing' || undefined } : undefined,
  };
}

function starting(workers: readonly WorkerCardState[]): { worker: WorkerCardState; station: Station }[] {
  const here = shown(workers);
  return seat([], here.map(({ worker: { worker }, turn }) => ({ worker, turn, at: 0 })))
    .map(({ look, place }, i) => ({ worker: here[i].worker, station: { look, place, doing: activityOf(here[i].worker.activity) ?? null } }));
}
