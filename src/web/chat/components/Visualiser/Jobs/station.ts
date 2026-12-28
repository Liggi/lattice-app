/** What the machine shows: how many jobs are running, whose, how far along, and how the last of them ended. */
import type { JobProgress } from '@/services/sessions/job-progress';
import type { Company } from '../Together/company';
import { mapOf } from '../Packs/pack';
import type { World } from '../Scenes/scene';
import { leverAt, machineAt } from './places';

export type Ticket = Pick<JobProgress, 'label' | 'session' | 'startedAt' | 'done' | 'total' | 'stopped' | 'finishedAt'>;
export const active = (job: Ticket): boolean => !job.stopped && !job.finishedAt;
export const key = (job: Ticket): string => JSON.stringify([job.session, job.label, job.startedAt]);

const endedAt = (job: JobProgress): number => job.finishedAt ?? job.reportedAt;
/** Those that were running when last looked at and have ended since `since`. One that is only gone says nothing about how it ended. */
export function justEnded(watched: ReadonlySet<string>, now: readonly JobProgress[], since: number): JobProgress[] {
  return now.filter((job) => !active(job) && watched.has(key(job)) && endedAt(job) >= since);
}

/** `who` is whoever started it, if they are in the picture, wherever they are now. */
interface Fact { who?: number; moving: boolean; trouble: boolean }
interface Delivery { id: string; who?: number; stopped: boolean }
/** `share` is only for one job that knows its total. */
export interface Station {
  x: number; y: number;
  owner?: number;
  count: number;
  share?: number;
  moving: boolean;
  trouble: boolean;
  start?: { who: number; id: string };
  result?: Delivery;
}

export function station(world: World, phone: boolean, jobs: readonly (Ticket & Fact)[], ended: readonly (Ticket & Pick<Fact,'who'>)[], since: number | null): Station {
  const [x, y] = machineAt(world === 'moon', phone, mapOf(world, phone));
  const one = jobs[0];
  const owner = one && jobs.every((job) => job.session === one.session) ? one.who : undefined;
  // One that failed says more than one that finished at the same moment.
  const result = ended.find((job) => job.stopped) ?? ended[0];
  const shared = result && ended.every((job) => job.session === result.session);
  return {
    x, y, count: jobs.length, owner,
    share: jobs.length === 1 && one.total > 0 ? Math.max(0, Math.min(one.done / one.total, 1)) : undefined,
    moving: jobs.some((job) => job.moving), trouble: jobs.some((job) => job.trouble),
    start: jobs.length === 1 && one.moving && one.who !== undefined && since !== null && one.startedAt >= since
      ? { who: one.who, id: key(one) } : undefined,
    result: result && { id: key(result), who: shared ? result.who : undefined, stopped: Boolean(result.stopped) },
  };
}

export const idle = (world: World, phone: boolean): Station => station(world, phone, [], [], null);

/** The same with when it was last switched on by hand, sent a result back and moved on a step, in the painter's seconds. */
export interface Press extends Station {
  switchAt?: number;
  resultAt?: number;
  stepAt?: number;
}

export const engaged = (m: Press, sec: number): boolean => m.switchAt === undefined || sec >= m.switchAt;

/** What to play out of what has changed: the first job being started and the last one ending, if both were watched. Anything else is simply how things are now. */
export function change(company: Pick<Company, 'ground' | 'loadPress' | 'leavePress'>, was: Press | undefined, next: Station | undefined, sec: number, watching: boolean): Press | undefined {
  if (!next || !watching) return next;
  const current: Press = { ...next };
  if (was?.start && was.switchAt !== undefined && was.switchAt > sec && was.start.id !== next.start?.id) {
    company.leavePress(was.start.who, sec);
  }
  if (next.start && was && !was.count) {
    current.switchAt = company.loadPress(next.start.who, leverAt(company.ground.moon, company.ground.phone, company.ground.map), 'right', sec);
  } else if (next.start && next.start.id === was?.start?.id) current.switchAt = was.switchAt;
  if (next.result && !next.count && next.result.who !== undefined) {
    if (was?.result?.id === next.result.id) current.resultAt = was.resultAt;
    else if (was?.count && engaged(was,sec)) current.resultAt = sec;
  }
  if (next.share !== undefined && was?.share !== undefined && next.owner === was.owner && next.moving) {
    current.stepAt = next.share > was.share ? sec : was.stepAt;
  }
  return current;
}
