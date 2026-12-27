/**
 * Links into Jobs. A job anywhere in Lattice (the project
 * panel, a chat's job strip, search) opens that job's detail in Jobs, not the
 * session that started it; the detail links on to the worker.
 *
 * - `/running?job=<JobRecord.id>` selects the job; on a phone it opens the
 *   job full width. Open it with a normal push, so Back returns to where the
 *   link was.
 * - A local job's id is `local:<session>:<label>` (`encodeLocalJobId`). The
 *   server lists a linked job even after the 24-hour feed window, for as long
 *   as it keeps the job (a week). An id folded into another job (an earlier
 *   failed attempt, a watcher script) selects the job it was folded into.
 * - A job that is no longer listed selects nothing and says so; Jobs never
 *   opens a different job in its place.
 * - Jobs keeps its place in the address, replaced as it changes, as Inbox
 *   does: `?job=` the selected job, `&tab=services` or `&tab=finished` (Now is the default and
 *   omitted), `&source=<provider>` (All is omitted). On a phone a job in the
 *   address is open full width. A link without a tab opens whichever tab
 *   lists the job. List scroll is kept per history entry (sessionStorage
 *   `JOBS_PLACE_KEY:scroll:<history idx>`); a bare `/running`
 *   (the sidebar) restores the last place from sessionStorage
 *   `JOBS_PLACE_KEY`.
 */

import { encodeLocalJobId, type JobRecord } from '@/types/jobs';
import { parseJson } from '../../../../utils/json.js';

export const JOB_PARAM = 'job';
export const TAB_PARAM = 'tab';
export const SOURCE_PARAM = 'source';
export const JOBS_PLACE_KEY = 'lattice:place:jobs';

export function jobHref(id: string): string {
  return `/running?${JOB_PARAM}=${encodeURIComponent(id)}`;
}

export function localJobHref(session: string, label: string): string {
  return jobHref(encodeLocalJobId(session, label));
}

/** The listed job a link's id means: the job itself, or the one it was folded into. */
export function resolveLinkedJob(jobs: readonly JobRecord[], id: string): JobRecord | null {
  return jobs.find((job) => job.id === id)
    ?? jobs.find((job) => job.earlierAttempts?.some((a) => a.id === id) || job.watchers?.some((w) => w.id === id))
    ?? null;
}

export interface JobsPlace {
  tab: 'now' | 'services' | 'finished';
  source: string;
  selectedId: string | null;
  /** On a phone, the selected job was open full width. */
  open: boolean;
  scrollTop: number;
}

export function readJobsPlace(): JobsPlace | null {
  try {
    const raw = sessionStorage.getItem(JOBS_PLACE_KEY);
    if (!raw) return null;
    const parsed = parseJson(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const place = parsed as Partial<JobsPlace>;
    return {
      tab: place.tab === 'finished' || place.tab === 'services' ? place.tab : 'now',
      source: typeof place.source === 'string' ? place.source : 'all',
      selectedId: typeof place.selectedId === 'string' ? place.selectedId : null,
      open: place.open === true,
      scrollTop: typeof place.scrollTop === 'number' ? place.scrollTop : 0,
    };
  } catch {
    return null;
  }
}

export function writeJobsPlace(place: JobsPlace): void {
  try {
    sessionStorage.setItem(JOBS_PLACE_KEY, JSON.stringify(place));
  } catch {
    // Storage full or blocked: the place is a convenience, the page still works.
  }
}
