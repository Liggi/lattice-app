/** What runs now, across every project and plugin. A job opens in the same panel, and Back returns to the list. */

import { type JSX, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronRight, History } from 'lucide-react';
import { isActiveJobState, isService, isWork, type JobRecord, type JobsFeedResponse } from '@/types/jobs';
import { useNow } from '../ConversationView/RunningJobsStrip';
import { RunningDetail, countText, jobTitle } from '../Running/RunningDetail';
import { JobSheets, timeLeft } from '../shared/JobSheets';
import { capital, recordNote, troubleFirst } from '../shared/job-summary';
import { TrayPanel } from './TrayPanel';

interface Group { key: string; name: string; to: string | null; jobs: JobRecord[] }

/** Running work under the project or session it belongs to, or the plugin it came from. The most recently started comes first, after any that have stalled. */
export function runningGroups(jobs: readonly JobRecord[]): Group[] {
  const groups = new Map<string, Group>();
  const running = jobs.filter((job) => isActiveJobState(job.state) && isWork(job)).sort((a, b) => b.startedAt - a.startedAt);
  for (const job of running) {
    const key = job.project?.id ?? job.session ?? `provider:${job.provider}`;
    const group = groups.get(key) ?? { key, name: job.project?.name ?? job.providerLabel, to: job.project?.id ?? job.session ? `/c/${job.project?.id ?? job.session}` : null, jobs: [] };
    group.jobs.push(job);
    groups.set(key, group);
  }
  for (const group of groups.values()) group.jobs = troubleFirst(group.jobs, (job) => job.state === 'stalled');
  return [...groups.values()];
}

/** What the sheets and the count do not say: what it is on, what it waits for or how long it has left. */
function noteOf(job: JobRecord, now: number): string | null {
  return recordNote(job)?.text ?? (job.etaAt && job.etaAt > now ? capital(timeLeft(job.etaAt - now)) : job.total === null ? 'Running' : null);
}

async function stopJob(id: string): Promise<void> {
  const response = await fetch(`/api/jobs/${encodeURIComponent(id)}/stop`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ why: 'Stopped from All jobs' }),
  });
  if (response.ok) return;
  const parsed = await response.json().catch(() => null) as { error?: string } | null;
  throw new Error(parsed?.error ?? `HTTP ${response.status}`);
}

export function RunningList({ feed, error, onClose, onLeave }: { feed: JobsFeedResponse | null; error: Error | null; onClose: () => void; onLeave: () => void }): JSX.Element {
  const navigate = useNavigate();
  const now = useNow(30_000);
  const [openId, setOpenId] = useState<string | null>(null);
  const groups = useMemo(() => runningGroups(feed?.jobs ?? []), [feed]);
  const services = (feed?.jobs ?? []).filter((job) => isService(job) && isActiveJobState(job.state)).length;
  const opened = openId ? feed?.jobs.find((job) => job.id === openId) ?? null : null;
  // A job the feed no longer has goes back to the list.
  useEffect(() => { if (openId && feed && !opened) setOpenId(null); }, [openId, feed, opened]);
  const go = (to: string): void => {
    onLeave();
    void navigate(to);
  };
  const footer = (
    <>
      <button type="button" onClick={() => go('/running?tab=finished')}><History size={15} aria-hidden />Finished</button>
      {services > 0 && <button type="button" onClick={() => go('/running?tab=services')}>Services<ChevronRight size={14} aria-hidden /></button>}
    </>
  );
  return (
    <TrayPanel title="All jobs" onClose={onClose} onBack={opened ? () => setOpenId(null) : undefined} footer={opened ? undefined : footer}>
      {opened ? <RunningDetail job={opened} now={now} onStop={stopJob} /> : (
        <>
          {!feed && <p className="tray-empty">{error ? `Jobs could not be read: ${error.message}` : 'Checking'}</p>}
          {feed && groups.length === 0 && <p className="tray-empty">Nothing running</p>}
          {groups.map((group) => (
            <section key={group.key} className="tray-card tray-jobs" data-testid="tray-job-group">
              {group.to
                ? <button type="button" className="tray-project" onClick={() => go(group.to!)}><span>{group.name}</span><ChevronRight size={14} aria-hidden /></button>
                : <h3 className="tray-project"><span>{group.name}</span></h3>}
              {group.jobs.map((job) => {
                const note = noteOf(job, now);
                return (
                  <button key={job.id} type="button" className="tray-job" onClick={() => setOpenId(job.id)}>
                    <JobSheets width={30} state={job.state} done={job.done} total={job.total} />
                    <span>
                      {jobTitle(job)}
                      <small data-stalled={job.state === 'stalled' || undefined}>
                        {job.total !== null && job.progressKind !== 'stages' && <span className="tray-count">{countText(job.done, job.total)}</span>}
                        {note && <span>{note}</span>}
                      </small>
                    </span>
                  </button>
                );
              })}
            </section>
          ))}
        </>
      )}
    </TrayPanel>
  );
}
