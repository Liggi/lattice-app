import { useLayoutEffect, useMemo, useRef, useState, type JSX, type ReactNode } from 'react';
import { encodeLocalJobId } from '@/types/jobs';
import { ArrowRight, Check, ChevronRight, CircleAlert, CircleX, Clock3, Files, MessagesSquare, MessageSquareText, Signpost } from 'lucide-react';
import type { DecisionAskedData } from '@/types/decisions';
import type { JobProgress } from '@/services/sessions/job-progress';
import { useNow } from '../../components/ConversationView/RunningJobsStrip';
import { JobSheets, sheetNote, sheetStateOf } from '../../components/shared/JobSheets';
import { jobName } from '../../components/shared/job-summary';
import { useCoverTranscript } from '../cover-transcript';
import type { ProjectModel } from '../../project/model';
import { useReplyBox } from '../../project/reply-box';
import { heldUp, type HeldUp } from '../../project/held-up';
import { lineKey, type Line } from '../../project/history';
import { useReadable } from '../../project/readable';
import { useSessionStatus } from '../../hooks/useSessionStatus';
import type { ProjectViewProps } from '../registry';
import { linesOf, useSight, useSteadyScroll, useUpdates } from './use-updates';
import { currentWork, type Change, type Work } from './work';
import { Decide, Reports } from './Detail';
import './board.css';

type Go = ProjectModel['go'];
type Words = ReturnType<typeof useReadable>;

function Choice({ question, context, label, onOpen }: { question: string; context?: string; label: string; onOpen: () => void }): JSX.Element {
  return <button className="board-choice" type="button" onClick={onOpen}>
    <strong>{question}</strong>
    {context && <span className="board-context">{context}</span>}
    <span className="board-action">{label}<ArrowRight size={16} /></span>
  </button>;
}

function Decisions({ project, open }: { project: ProjectModel; open: (id: string) => void }): JSX.Element | null {
  const { questions, toolQuestion, go } = project;
  const [all, expand] = useState(false);
  // With no pending decisions the shared composer holds any tool question.
  if (!questions.length) return null;
  const review = (asked: DecisionAskedData): void => {
    if (asked.action || asked.artifact || project.readOnly) void go.question(asked.id);
    else open(asked.id);
  };
  const [{ asked }, ...others] = questions;
  return <section aria-label="Decisions" className="board-choices">
    <h2><Signpost size={19} />For you to decide</h2>
    <Choice question={asked.question} context={asked.context?.[0] ?? asked.priorityReason}
      label={asked.requestKind === 'review' ? 'Review' : asked.options.length ? 'Review options' : 'Answer'}
      onOpen={() => review(asked)} />
    {others.slice(0, all ? undefined : 2).map(({ asked: next }) =>
      <button className="board-next" type="button" key={next.id} onClick={() => review(next)} aria-label={next.question}>
        <span>{next.title || next.question}</span><ChevronRight size={16} />
      </button>)}
    {!all && others.length > 2 && <button type="button" className="board-more" onClick={() => expand(true)}>
      Show {others.length - 2} more {others.length === 3 ? 'decision' : 'decisions'}
    </button>}
    {toolQuestion && <button type="button" className="board-next" onClick={go.transcript}>
      <span>{toolQuestion.question}</span><ChevronRight size={16} />
    </button>}
  </section>;
}

function Job({ job, go, now }: { job: JobProgress; go: Go; now: number }): JSX.Element {
  const state = sheetStateOf(job, now);
  const note = sheetNote(job, state, now, false);
  return <button type="button" className="board-job" data-state={state} onClick={() => go.job(encodeLocalJobId(job.session, job.label))}>
    <span className="board-job-name">{jobName(job)}</span>
    {job.total > 0 ? <progress value={job.done} max={job.total} aria-label={jobName(job)} /> : <JobSheets done={job.done} total={null} state={state} width={26} />}
    {(job.total > 0 || note) && <span className="board-doing">
      {job.total > 0 && <span className="board-count"><b>{job.done.toLocaleString()}</b> of {job.total.toLocaleString()}</span>}
      {note && <span data-tone={note.tone}>{note.text}</span>}
    </span>}
  </button>;
}

function Task({ work, go, words, now }: { work: Work; go: Go; words: Words; now: number }): JSX.Element {
  const { name, note, worker, waiting, jobs } = work;
  return <article className="board-task" data-row>
    <button type="button" className="board-owner" onClick={() => worker ? go.worker(worker, 'transcript') : go.transcript()}>
      <span>
        <strong>{words.of(name)}</strong>
        {note && note !== name && <span className="board-note">{waiting && <Clock3 size={13} />}{words.of(note)}</span>}
      </span>
      <MessagesSquare size={16} /><span className="sr-only">{worker ? 'Open worker conversation' : 'Open conversation'}</span>
    </button>
    {jobs.map((job) => <Job key={job.label} job={job} go={go} now={now} />)}
  </article>;
}

/** What the user has to do something about, other than answer a question. Work that waits on somebody else is in progress. */
function HeldUpRows({ held, words, onOpen }: { held: readonly HeldUp[]; words: Words; onOpen: (item: HeldUp) => (() => void) | undefined }): JSX.Element {
  return <Section name="Held up">
    <div className="board-updates">
      {held.map((item) => {
        const open = onOpen(item);
        const inner = <>
          {item.job ? <CircleX size={16} className="board-kind" /> : <CircleAlert size={16} className="board-kind" />}
          <span><span className="board-lead">{words.of(item.what)}</span><span className="board-note">{words.of(item.why)}</span></span>
          {open && <ChevronRight size={15} />}
        </>;
        return <div className="board-change" data-kind={item.job ? 'failed' : 'held'} data-row key={item.key}>
          {open ? <button type="button" onClick={open}>{inner}</button> : <div>{inner}</div>}
        </div>;
      })}
    </div>
  </Section>;
}

/** Reports from before the latest reply are counted rather than quoted. Their words are one tap away, and stay new until then. */
const isCondensed = (change: Change, reply: number, isNew: (line: Line) => boolean): boolean => {
  const { latest, title, reports } = change;
  return !!title && latest.kind === 'worker' && latest.at <= reply && (linesOf(change).length > 1 || !isNew(reports[0].line));
};

function Update({ change, go, words, condensed, isNew, see, read }: { change: Change; go: Go; words: Words; condensed: boolean; isNew: (line: Line) => boolean; see: (lines: readonly Line[]) => void; read: (key: string) => void }): JSX.Element {
  const { latest, entry, title, reports, answer } = change;
  const lines = linesOf(change), multiple = lines.length > 1;
  const body = words.line(latest).replace(/^\[\d+\]\s+/, '');
  const Icon = latest.kind === 'coordinator' ? MessageSquareText : latest.kind === 'answer' || answer && condensed ? Check : latest.kind === 'trouble' ? CircleAlert : Files;
  const count = reports.length === 1 ? '1 report' : `${reports.length} reports`;
  const others = condensed ? 0 : lines.filter((line) => line !== latest && isNew(line)).length;
  return <div className="board-change" data-kind={answer && condensed ? 'answer' : latest.kind} data-row data-line={condensed ? undefined : lineKey(latest)}>
    <button type="button" onClick={() => {
      if (multiple) { read(change.key); return; }
      see([latest]);
      void go.message({ messageId: entry.id, seq: entry.seq });
    }}>
      <Icon size={16} className="board-kind" />
      <span>
        <span className="board-lead">{title ? words.of(title) : body}</span>
        {title && !condensed && <span className="board-note">{body}</span>}
        {!title && latest.about && <span className="board-note">{words.of(latest.about)}</span>}
        {condensed && multiple && <span className="board-note">{answer ? `Your answer and ${count}` : count}</span>}
        {others > 0 && <span className="board-note">{others === 1 ? '1 earlier report is new too' : `${others} earlier reports are new too`}</span>}
      </span>
      <ChevronRight size={15} />
    </button>
  </div>;
}

function Section({ name, more, children }: { name: string; more?: ReactNode; children: ReactNode }): JSX.Element {
  return <section aria-label={name}><h2>{name}{more}</h2>{children}</section>;
}

function BoardPage({ project, scroll }: { project: ProjectModel; scroll: { current: number } }): JSX.Element {
  const root = useRef<HTMLDivElement>(null);
  useCoverTranscript(root);
  useLayoutEffect(() => {
    const node = root.current!;
    node.scrollTop = scroll.current;
    return () => { scroll.current = node.scrollTop; };
  }, [scroll]);
  const { questions, go, workers, record } = project;
  const [current, open] = useState<string | null>(null);
  const decision = questions.find(({ asked }) => asked.id === current)?.asked;
  const [expanded, expand] = useState(false);
  const words = useReadable(workers, project.id);
  const { history, changes, isNew, isUnseen, see, loaded } = useUpdates(project);
  const [reading, read] = useState<string | null>(null);
  const reports = changes.find(({ key }) => key === reading);
  const reply = changes.find(({ latest }) => latest.kind === 'coordinator')?.latest.at ?? 0;
  const news = changes.filter((change) => linesOf(change).some(isNew)), fresh = new Set(news);
  // How many lines are new, which is the number the other views give too.
  const count = news.flatMap(linesOf).filter(isNew).length;
  const inOrder = [...news, ...changes.filter((change) => !fresh.has(change))], visible = expanded ? inOrder : inOrder.slice(0, 3);
  useSight(root, loaded ? visible.map(({ latest }) => latest).filter(isUnseen) : [], see);
  useSteadyScroll(root);
  const { projectProgress: progress } = useSessionStatus(project.id);
  const held = useMemo(() => heldUp({ record, progress, questions }), [record, progress, questions]);
  const yours = held.filter((each) => each.yours);
  const work = currentWork(project, held);
  const openHeld = ({ job, at }: HeldUp): (() => void) | undefined => {
    if (job) return () => go.job(job);
    // What was being said when it began to wait, if that far back has been read in.
    const said = at === null ? undefined : history.entries.filter((entry) => entry.at <= at).at(-1);
    return said && (() => { void go.message({ messageId: said.id, seq: said.seq }); });
  };
  const row = (change: Change): JSX.Element => <Update key={change.key} {...{ change, go, words, isNew, see, read }} condensed={isCondensed(change, reply, isNew)} />;
  const now = useNow(30_000);
  return <div ref={root} className="project-board" data-testid="project-board" role="region" aria-label="Project board">
    <div className="board-grid">
      <div className="board-left">
        <Decisions project={project} open={open} />
        {yours.length > 0 && <HeldUpRows held={yours} words={words} onOpen={openHeld} />}
        <Section name="Since your message" more={loaded && count > 0 && <span className="board-new">{count} new</span>}>
          <div className="board-updates">
            {history.retry ? <button type="button" onClick={history.retry}>Couldn’t load updates. Try again</button>
              : !loaded ? <p>Loading updates…</p>
              : changes.length > 0 ? <>
                {visible.filter((change) => fresh.has(change)).map(row)}
                {visible.some((change) => !fresh.has(change)) && <div className="board-seen">
                  <h3>Already seen</h3>
                  {visible.filter((change) => !fresh.has(change)).map(row)}
                </div>}
              </>
              : <p>No new replies yet</p>}
            {loaded && !expanded && changes.length > 3 && <button type="button" className="board-more" onClick={() => expand(true)}>Show {changes.length - 3} more</button>}
          </div>
        </Section>
      </div>
      <Section name="In progress">
        <div className="board-work">
          {work.length > 0 ? work.map((item) => <Task key={item.key} work={item} go={go} words={words} now={now} />)
            : <p>{project.known ? 'Nothing running' : 'Loading work…'}</p>}
        </div>
      </Section>
    </div>
    {reports && <Reports change={reports} go={go} words={words} isNew={isNew} see={see} close={() => read(null)} />}
    {decision && <Decide key={decision.id} asked={decision} project={project} close={() => open(null)} />}
  </div>;
}

export default function Board({ project, shown }: ProjectViewProps): JSX.Element | null {
  const scroll = useRef(0);
  const question = project.questions.at(-1)?.asked;
  useReplyBox(project, shown ? {
    jobs: 'hidden', hides: { question: true },
    placeholder: project.isProject ? 'Message the coordinator' : 'Send a message',
    discusses: question && question.options.length && !question.holdsTurn ? question.id : null,
  } : null);
  return shown ? <BoardPage project={project} scroll={scroll} /> : null;
}
