/**
 * Where a project stands, for a page that shows one item from it (a job, an
 * Inbox ask). It sits below the item and stays quieter than it: the item is
 * what the page is about.
 */

import type { JSX } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { ProjectMark } from './ProjectMark';

function OpenLink({ label, to }: { label: string; to: string }): JSX.Element {
  const navigate = useNavigate();
  return (
    <button
      type="button"
      onClick={() => void navigate(to)}
      className="inline-flex shrink-0 items-center gap-1 text-[12.5px] leading-5 text-fg-3 hover:text-accent cursor-pointer"
    >
      {label}
      <ArrowUpRight size={13} aria-hidden="true" />
    </button>
  );
}

export interface ProjectPositionStep {
  seq: number;
  label: string;
  state: 'done' | 'progress' | 'waiting' | 'todo';
}

export interface ProjectPosition {
  /** Conversation id the project opens to. */
  id: string;
  title: string;
  kind?: 'project' | 'session';
  track?: ProjectPositionStep[];
  /** What the project is for, in its own words. */
  outcome?: string | null;
}

/**
 * One rule for every phase bar: phases finished before this one take a medium
 * fill, this one the strongest, and everything after it stays dim, whatever
 * state the Track gives a later phase. Muted on Jobs, where the item's own
 * bar above is the one coloured bar; no colour at all on Inbox, where the
 * item itself carries the colour.
 */
const SEGMENT = {
  coloured: { done: 'bg-white/30', current: 'bg-sky-400/75', rest: 'bg-white/[0.08]' },
  neutral: { done: 'bg-white/30', current: 'bg-white/70', rest: 'bg-white/[0.08]' },
} as const;

/** A segment's fill by where it sits against the current phase. Exported for tests. */
export function segmentFill(step: ProjectPositionStep, i: number, current: number, neutral = false): string {
  const tone = SEGMENT[neutral ? 'neutral' : 'coloured'];
  if (i === current) return tone.current;
  return i < current && step.state === 'done' ? tone.done : tone.rest;
}

/** A phase name that already numbers itself ("Phase 2: retraining loop"), so "Phase 5 of 5" before it would contradict it. */
const NUMBERED = /^\s*(phase|step|stage)\s*\d+/i;

const STATE_WORD: Record<ProjectPositionStep['state'], string> = {
  done: 'Done',
  progress: 'In progress',
  waiting: 'Waiting',
  todo: 'Not started',
};

/** The phase this item serves, named in words, with a small quiet tick per phase. */
function PhaseTrack({ steps, highlight, neutral = false }: { steps: ProjectPositionStep[]; highlight?: number | null; neutral?: boolean }): JSX.Element | null {
  const at = steps.findIndex((step) => step.seq === highlight);
  const index = at >= 0 ? at : steps.findIndex((step) => step.state === 'progress' || step.state === 'waiting');
  if (index < 0) return null;
  const step = steps[index];
  const whole = steps.map((s, i) => `Phase ${i + 1}, ${STATE_WORD[s.state].toLowerCase()}: ${s.label}`).join('\n');
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5" title={whole} data-testid="position-track" data-track-state={step.state}>
      <span className="min-w-0 text-[12.5px] leading-5 text-fg-3" aria-current="step">
        {steps.length > 1 && !NUMBERED.test(step.label) && <span className="tabular-nums">Phase {index + 1} of {steps.length} — </span>}
        <span className="text-fg-2">{step.label}</span>
      </span>
      {steps.length > 1 && (
        <span className="grid w-[140px] max-w-full gap-[3px]" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }} aria-hidden="true">
          {steps.map((s, i) => <span key={s.seq} data-segment={i === index ? 'current' : i < index && s.state === 'done' ? 'done' : 'rest'} className={`h-[2px] rounded-full ${segmentFill(s, i, index, neutral)}`} />)}
        </span>
      )}
    </div>
  );
}

/**
 * Below the item's card, unboxed so it never reads as a second card: a quiet
 * "Project" heading with the links to open it, then the project's mark and
 * name, what it is for, and the phase this item serves.
 */
export function ProjectPositionHeader({
  project,
  workerId,
  highlightSeq,
  thread,
  summary,
}: {
  project: ProjectPosition;
  /** The worker doing this item's work, when it is not the project's own session. */
  workerId?: string | null;
  /** The Track step this item belongs to: the one phase named. */
  highlightSeq?: number | null;
  /** The open thread the item is about, named on its own when it is not a phase on the Track. */
  thread?: { seq: number; name: string } | null;
  /** The thread's own account of what has happened so far, for an item that carries none of its own. */
  summary?: string | null;
}): JSX.Element {
  const navigate = useNavigate();
  const track = project.track ?? [];
  const outcome = project.outcome?.trim();
  const showOutcome = !!outcome && outcome.toLowerCase() !== project.title.trim().toLowerCase();
  const isSession = project.kind === 'session';
  const offTrack = thread && thread.name && !track.some((step) => step.seq === thread.seq) ? thread.name : null;
  const soFar = summary?.trim();
  const link = (label: string, to: string) => (
    <button
      type="button"
      onClick={() => void navigate(to)}
      className="inline-flex shrink-0 items-center gap-1 text-[12.5px] leading-none text-fg-3 hover:text-accent cursor-pointer"
    >
      {label}
      <ArrowUpRight size={13} aria-hidden="true" />
    </button>
  );

  return (
    <section className="min-w-0 pt-2" data-testid="project-position">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-1 pb-2.5">
        <h3 className="text-[12.5px] font-medium text-fg-3">{isSession ? 'Session' : 'Project'}</h3>
        <span className="flex shrink-0 items-center gap-4">
          {workerId && link('Open worker', `/c/${workerId}`)}
          {link(isSession ? 'Open session' : 'Open project', `/c/${project.id}`)}
        </span>
      </div>
      <div className="grid min-w-0 grid-cols-[28px_minmax(0,1fr)] gap-x-3 gap-y-1.5">
        <ProjectMark seed={project.id} kind={project.kind} size={28} />
        <span className="min-w-0 self-center break-words text-[14px] font-medium leading-5 text-fg">{project.title}</span>
        {showOutcome && (
          <p className="col-start-2 min-w-0 break-words text-[13px] leading-5 text-fg-2/85" data-testid="position-outcome">{outcome}</p>
        )}
        {offTrack ? (
          <p className="col-start-2 mt-1 min-w-0 break-words text-[12.5px] leading-5 text-fg-2" data-testid="position-thread">{offTrack}</p>
        ) : track.length > 0 && (
          <div className="col-start-2 mt-1 min-w-0"><PhaseTrack steps={track} highlight={thread?.seq ?? highlightSeq} /></div>
        )}
        {soFar && (
          <p className="col-start-2 mt-1.5 min-w-0 whitespace-pre-line break-words text-[13px] leading-5 text-fg-2/85" data-testid="position-summary">{soFar}</p>
        )}
      </div>
    </section>
  );
}

/**
 * The project an item belongs to, in two quiet lines above the item's card so
 * it stays in view however tall the card grows: its mark and full name with a
 * link to open it, then the phase the item serves (or the thread, when that is
 * not a phase).
 */
export function ProjectTopLine({ project, workerId, thread, highlightSeq }: {
  project: ProjectPosition;
  workerId?: string | null;
  thread?: { seq: number; name: string } | null;
  highlightSeq?: number | null;
}): JSX.Element {
  const track = project.track ?? [];
  const isSession = project.kind === 'session';
  const offTrack = thread && thread.name && !track.some((step) => step.seq === thread.seq) ? thread.name : null;
  return (
    <section className="min-w-0" data-testid="project-topline">
      <div className="flex min-w-0 items-start justify-between gap-4">
        <span className="flex min-w-0 items-start gap-2.5">
          <ProjectMark seed={project.id} kind={project.kind} size={20} />
          <span className="min-w-0 break-words text-[13.5px] font-medium leading-5 text-fg">{project.title}</span>
        </span>
        <span className="flex shrink-0 items-center gap-4">
          {workerId && <OpenLink label="Open worker" to={`/c/${workerId}`} />}
          <OpenLink label={isSession ? 'Open session' : 'Open project'} to={`/c/${project.id}`} />
        </span>
      </div>
      {offTrack ? (
        <p className="mt-1 min-w-0 break-words pl-[30px] text-[12.5px] leading-5 text-fg-3" data-testid="position-thread">{offTrack}</p>
      ) : track.length > 0 && (
        <div className="mt-1 min-w-0 pl-[30px]"><PhaseTrack steps={track} highlight={thread?.seq ?? highlightSeq} neutral /></div>
      )}
    </section>
  );
}

/**
 * Below the item's card, unboxed: what the project is for and, for an item
 * that says nothing of its own, its thread's account so far. The project's
 * name is already above the card, so it is not repeated here.
 */
export function ProjectAbout({ project, summary }: { project: ProjectPosition; summary?: string | null }): JSX.Element | null {
  const outcome = project.outcome?.trim();
  const showOutcome = !!outcome && outcome.toLowerCase() !== project.title.trim().toLowerCase();
  const soFar = summary?.trim();
  if (!showOutcome && !soFar) return null;
  return (
    <section className="flex min-w-0 flex-col gap-3 px-1" data-testid="project-about">
      {showOutcome && (
        <div className="min-w-0">
          <h3 className="text-[12.5px] font-medium leading-5 text-fg-2">Project goal</h3>
          <p className="min-w-0 break-words text-[13.5px] leading-5 text-fg-2" data-testid="position-outcome">{outcome}</p>
        </div>
      )}
      {soFar && (
        <div className="min-w-0">
          <h3 className="text-[12.5px] font-medium leading-5 text-fg-2">So far</h3>
          <p className="min-w-0 whitespace-pre-line break-words text-[13.5px] leading-5 text-fg-2" data-testid="position-summary">{soFar}</p>
        </div>
      )}
    </section>
  );
}
