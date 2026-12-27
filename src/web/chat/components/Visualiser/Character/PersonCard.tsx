import { Fragment, type JSX, type ReactNode, useEffect, useState } from 'react';
import { ChevronRight, MessageSquareText } from 'lucide-react';
import type { JobProgress } from '@/services/sessions/job-progress';
import type { PersonBrief } from '@/types/character';
import { encodeLocalJobId } from '@/types/jobs';
import { jobName } from '../../shared/job-summary';
import { sheetNote, sheetStateOf, type SheetState } from '../../shared/JobSheets';
import { readBook } from './books';
import { Portrait } from './Portrait';
import { cardTraits } from './Sheet';
import { hasMark, TraitMark } from './TraitMark';
import './person-card.css';

interface PersonCardProps {
  brief: PersonBrief;
  /** The conversation it is read from. */
  from: string;
  moon: boolean;
  /** Their assignment, or the project for whoever leads it. */
  on: string;
  /** What they are to the user, said instead of it for whoever the conversation is with. */
  role?: string;
  /** What they are doing about it now. */
  progress: ReactNode;
  /** What they have running. */
  jobs: readonly JobProgress[];
  now: number;
  onOpenJob: (jobId: string) => void;
  onChat: () => void;
  onAbout: () => void;
}

/** What was last found for each, so that pointing at somebody again has it at once. */
const found = new Map<string, string | null>();

/**
 * What somebody who is back did here before. The server gives only the work of
 * the project it is read from, so with none here it says no more than that they
 * are back.
 */
function Before({ brief: { characterId, returned }, from, on, onAbout }: Pick<PersonCardProps, 'brief' | 'from' | 'on' | 'onAbout'>): JSX.Element {
  /** Undefined until it is known, so that one is not put up only to be changed for the other. */
  const key = JSON.stringify([characterId, from, on]), [before, setBefore] = useState(found.get(key));
  useEffect(() => {
    let here = true;
    readBook(characterId, from).then((book) => {
      const title = book.experience.entries.find(({ current, title }) => !current && title && title !== on)?.title ?? null;
      found.set(key, title);
      if (here) setBefore(title);
    }, () => { if (here) setBefore((last) => last ?? null); });
    return () => { here = false; };
  }, [key, characterId, from, on]);
  return (
    <button type="button" className="person-row person-before" onClick={onAbout}>
      <span className="person-label">{before === null ? 'Back' : 'Previously'}</span>
      <b>{before === null ? (returned?.sameSession ? 'In this session again' : 'In a new session') : before}</b>
      <ChevronRight size={15} aria-hidden />
    </button>
  );
}

/** What a job is doing, in the word beside its name. */
const JOB_WORDS: Partial<Record<SheetState, string>> = { starting: 'Starting', waiting: 'Waiting', stalled: 'Stalled', unreadable: 'Unclear' };

/** One job they have running. Its count, and what there is to say of it beyond that word, go under its name. */
function Job({ job, now, onOpen }: { job: JobProgress; now: number; onOpen: PersonCardProps['onOpenJob'] }): JSX.Element {
  const state = sheetStateOf(job, now), word = JOB_WORDS[state] ?? 'Running', note = sheetNote(job, state, now, true);
  const more = [
    job.total > 0 && <span data-testid="job-count">{job.done.toLocaleString('en-GB')} of {job.total.toLocaleString('en-GB')}</span>,
    note && note.text !== word && <span data-testid="job-note">{note.text}</span>,
  ].filter(Boolean);
  return (
    <button type="button" className="person-row" data-testid="scene-job" data-job-state={state} onClick={() => onOpen(encodeLocalJobId(job.session, job.label))}>
      <span className="person-label">{word}</span>
      <span><b>{jobName(job)}</b>{more.length > 0 && <small data-tone={note?.tone}>{more.map((part, i) => <Fragment key={i}>{i > 0 && ' · '}{part}</Fragment>)}</small>}</span>
      <ChevronRight size={15} aria-hidden />
    </button>
  );
}

/**
 * Somebody's card in a scene, the same whether they are pointed at or chosen:
 * who they are, what they are on and what they did here before. The first of
 * their traits is named and the next two are only drawn. Their portrait and name
 * open the whole sheet, which says what each is.
 */
export function PersonCard({ brief, from, moon, on, role, progress, jobs, now, onChat, onAbout, onOpenJob }: PersonCardProps): JSX.Element {
  const traits = cardTraits(brief), [first, ...others] = traits;
  return (
    <div className="person-card">
      <button type="button" className="person-who" aria-label={[`About ${brief.name}`, ...traits.map(({ word }) => word)].join(', ')} onClick={onAbout}>
        <Portrait brief={brief} moon={moon} />
        <span>
          <span className="person-name"><strong>{brief.name}</strong><ChevronRight size={16} aria-hidden /></span>
          {first && (
            <span className="person-trait">
              {hasMark(first.mark) && <TraitMark trait={first.mark} />}{first.word}
              {others.map(({ word, mark }) => hasMark(mark) && <span key={word} title={word}><TraitMark trait={mark} /></span>)}
            </span>
          )}
        </span>
      </button>
      <button type="button" className="person-chat" aria-label="Chat" title="Chat" onClick={onChat}><MessageSquareText size={18} aria-hidden /></button>
      <div className="person-on"><b>{role ?? on}</b><div className="person-doing">{progress}</div></div>
      {(jobs.length > 0 || brief.returned) && (
        <div className="person-rows">
          {jobs.map((job) => <Job key={`${job.session}:${job.label}`} job={job} now={now} onOpen={onOpenJob} />)}
          {brief.returned && <Before {...{ brief, from, on, onAbout }} />}
        </div>
      )}
    </div>
  );
}
