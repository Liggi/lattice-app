import { useLayoutEffect, useRef, useState, type JSX } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { JobProgress } from '@/services/sessions/job-progress';
import { portrait } from '../Crew/portrait';
import { wear } from '../Elsewhere/dress';
import { useDress } from '../Packs/here';
import { surface } from '../Quayside/paint';
import { JobSheetRow } from '../../shared/JobSheets';
import { active, key } from './station';
import './jobs.css';

/** Whoever started a job, and who they are to look at if they are in the picture. */
export interface Owner { title: string; look?: number }

function Face({ look, moon }: { look: number; moon: boolean }): JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null), dress = useDress();
  useLayoutEffect(() => {
    const pen = surface(32, 32);
    pen.at(15, 19, false, () => wear(dress, () => portrait(pen, look, moon, { view: 'near', blink: false, loose: 0, gaze: 0, smile: true })));
    const on = canvas.current!.getContext('2d')!;
    on.clearRect(0, 0, 32, 32);
    on.drawImage(pen.canvas, 0, 0);
  }, [look, moon, dress]);
  return <canvas ref={canvas} width={32} height={32} aria-hidden />;
}

const outcomeOf = (jobs: readonly JobProgress[]): string => (jobs.some((job) => job.stopped && job.exitCode) ? 'Failed' : jobs.some((job) => job.stopped) ? 'Stopped' : 'Finished');
const counted = (n: number): string => (n === 1 ? '1 job' : `${n} jobs`);

/** What is on the machine, on its card. One person's jobs are listed straight away. Those of several start from who they are, so that the card stays small enough to leave everyone in sight. */
export function JobsHere({ jobs, owner, now, moon, onOpen }: {
  jobs: readonly JobProgress[]; owner: (session: string) => Owner; now: number; moon: boolean; onOpen?: (job: string) => void;
}): JSX.Element {
  const [picked, pick] = useState<string | null>(null);
  // Whoever isn't in the picture has only a name, and comes after those with a face.
  const faceless = (session: string): number => (owner(session).look === undefined ? 1 : 0);
  const sessions = [...new Set(jobs.map((job) => job.session))].sort((a, b) => faceless(a) - faceless(b));
  const current = sessions.length === 1 ? sessions[0] : picked !== null && sessions.includes(picked) ? picked : null;
  const running = active(jobs[0]), title = running ? counted(jobs.length) : outcomeOf(jobs);
  const person = (session: string): JSX.Element => {
    const { title, look } = owner(session);
    return <>{look !== undefined && <Face look={look} moon={moon} />}<span>{title}</span></>;
  };
  const theirs = jobs.filter((job) => job.session === current);
  if (current === null) return (
    <div className="press-jobs">
      <strong>{title}</strong>
      <div className="press-roster">
        {sessions.map((session) => (
          <button key={session} type="button" className="press-owner" onClick={() => pick(session)} title={owner(session).title}>
            {person(session)}<small>{jobs.filter((job) => job.session === session).length}</small>
          </button>
        ))}
      </div>
    </div>
  );
  return (
    <div className="press-jobs">
      {sessions.length > 1 ? (
        <button type="button" className="press-owner" data-testid="press-back" onClick={() => pick(null)} aria-label={`Everyone’s jobs. Showing ${owner(current).title}`}>
          <ChevronLeft size={16} aria-hidden />{person(current)}<small>{running ? counted(theirs.length) : outcomeOf(theirs)}</small>
        </button>
      ) : (
        <div className="press-owner">
          {person(current)}
          {!running && <small data-outcome={theirs.some((job) => job.stopped) ? 'stopped' : 'done'}>{outcomeOf(theirs)}</small>}
        </div>
      )}
      <div className="press-list">
        {theirs.map((job) => (
          <div className="press-row" key={key(job)}>
            <JobSheetRow job={job} now={now} place="worker" testId="scene-job" pace={jobs.length === 1} onOpen={onOpen} />
            {onOpen && <ChevronRight size={14} aria-hidden />}
          </div>
        ))}
      </div>
    </div>
  );
}
