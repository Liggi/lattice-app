import { useEffect, useState } from 'react';
import type { JobProgress } from '@/services/sessions/job-progress';
import { active, justEnded, key } from './station';

/** How long the machine shows how the last job ended: longer than the result takes to get back to whoever started it. */
const SHOWN_MS = 4600;
interface Observed { visit: string | null; since: number; all: JobProgress[]; watched: ReadonlySet<string>; ended: JobProgress[] }

/**
 * The last jobs to end while `visit` was being watched, for a moment, or for as
 * long as their card is open. Nothing that ended before that, or while others
 * went on. Worked out while rendering: with a frame in between, an open card
 * would close as its job finished.
 */
export function useJustEnded(all: JobProgress[], visit: string | null, held: boolean): JobProgress[] {
  const [state, setState] = useState<Observed>({ visit: null, since: 0, all: [], watched: new Set(), ended: [] });
  if (state.visit !== visit || state.all !== all) {
    const watched = new Set(all.filter((job) => !job.service && active(job)).map(key));
    const same = visit !== null && visit === state.visit, since = same ? state.since : Date.now();
    const ended = !same || watched.size ? [] : state.watched.size ? justEnded(state.watched, all, since) : state.ended;
    setState({ visit, since, all, watched, ended });
  }
  const { ended } = state;
  useEffect(() => {
    if (!ended.length || held) return;
    const timer = setTimeout(() => setState((was) => (was.ended === ended ? { ...was, ended: [] } : was)), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [ended, held]);
  return ended;
}
