/**
 * What has happened in a project since the user last wrote, over its scene:
 * a line for each report, reply, answer and message, and behind each line the
 * whole conversation at that point. The newest is first, with what the user
 * hasn't seen in a group of its own above the rest. How things are now, which is
 * what is held up and who is at work, stays under the list.
 */
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type JSX, type ReactNode } from 'react';
import { ArrowDown, ArrowLeft, ArrowUp, Check, ChevronDown, ChevronRight, ChevronUp, CircleSlash, MessageCircle, MessagesSquare, TriangleAlert } from 'lucide-react';
import type { SessionEvent } from '@liggi/agent-ui-harness/protocol';
import type { ShownOpenDecision } from '@/types/decisions';
import type { ProjectState } from '@/types/project-state';
import { parseJson } from '@/utils/json';
import { personIn, type Place as Home } from '@/utils/project-places';
import { workerIsWorking, type WorkerCardState, type WorkerReportedData } from '@/types/worker-events';
import { useSessionStatus } from '../../../hooks/useSessionStatus';
import { useMessageJump } from '../../ConversationView/message-jump';
import { DecisionsProvider } from '../../Decision/DecisionAskCard';
import { ExplainsProvider } from '../../Explain/ExplainCard';
import { MessageItem } from '../../MessageList/MessageItem';
import { useSenderIdentities } from '../../shared/sender-names';
import { SessionStateIcon } from '../../shared/session-state-icon/SessionStateIcon';
import { WorkersByIdContext, workerGlyph } from '../../shared/session-state-icon/worker-glyph';
import { portrait } from '../Crew/portrait';
import { question as balloon } from '../Crew/thoughts';
import { surface } from '../Quayside/paint';
import { facesOf, placeWorkers, type Briefs } from '../Scenes/people';
import { useNow } from '../../ConversationView/RunningJobsStrip';
import { isMoving, JobSheetRow, JobSheets, sheetStateOf } from '../../shared/JobSheets';
import { jobName } from '../../shared/job-summary';
import type { JobProgress } from '@/services/sessions/job-progress';
import { wear } from '../Elsewhere/dress';
import { useDress } from '../Packs/here';
import type { World } from '../Scenes/scene';
import { heldUp, type HeldUp } from '../../../project/held-up';
import { isNews, lineKey, type Entry, type Line } from '../../../project/history';
import { useReadable } from '../../../project/readable';
import { markHeard, markLinesSeen, markSeen, readSeen, useSeen, type Seen } from '../../../project/seen';
import { useProjectHistory, type ProjectHistory } from '../../../project/use-history';
import './since.css';

interface SinceProps {
  conversationId: string;
  world: World;
  /** Where the project is, which says who its people look like. Undefined until the server has said, and null is nowhere of its own. */
  home: Home | null | undefined;
  briefs: Briefs | undefined;
  events: readonly SessionEvent[];
  ready: boolean;
  /** Everything there was on opening the conversation has come. */
  settled: boolean;
  /** The time of the newest thing in the conversation. */
  newest: number;
  workers: readonly WorkerCardState[];
  /** The coordinator's own record of the project. */
  record: ProjectState | null;
  /** Every question that is waiting on the user. */
  questions: readonly ShownOpenDecision[];
  /** The latest of them, and what takes them to it. */
  question: string | null;
  onQuestion: () => void;
  onOpenWorker: (worker: string) => void;
  /** What is running, for this conversation and its workers. */
  jobs: readonly JobProgress[];
  /** The panel beside the scene lists them already. */
  jobsBeside: boolean;
  onOpenJob: (job: string) => void;
  /** The coordinator's replies are being read in the box over the reply box. */
  talking: boolean;
  open: boolean;
  onOpen: (open: boolean) => void;
}

/** `y` is how far down the panel the passage at `id` stood. With `end`, it is at the foot of the latest message instead. */
interface Passage { id: string; y: number; end?: boolean }
/** Where the user is in it. */
interface Place { since: string; at: 'lines' | Passage }
/** A place in All messages is for as long as nothing is newer than `newest`. */
type Kept = Place & { open: boolean; newest?: number };
/** Where a row of the list stands, as how far down from the top of it. */
interface Row { key: string; y: number }
/**
 * One stretch of having it open. What was new at the start of it stays marked until it is closed.
 * `newest` is the time of the latest line there was then: anything after it has just arrived.
 * `held` is the row that keeps its place in the list, whatever comes in above it: undefined until the list has been shown, and null when it has no rows.
 */
interface Visit { seen: Seen; newest: number; held: { current: Row | null | undefined } }
const placeKey = (conversationId: string): string => `lattice.since.place.${conversationId}`;
function readPlace(conversationId: string): Kept | null {
  try { return parseJson(sessionStorage.getItem(placeKey(conversationId)) ?? 'null') as Kept | null; } catch { return null; }
}
function keepPlace(conversationId: string, place: Kept): void {
  try { sessionStorage.setItem(placeKey(conversationId), JSON.stringify(place)); } catch { /* It opens at the list instead. */ }
}

const HOST = 0;
const timeOf = (at: number): string => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
function dayOf(at: number): string {
  const date = new Date(at), today = new Date(), yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
}
/** The day, where it is another one than the thing above. */
const newDay = (at: number, before: number | undefined): string | null => (dayOf(at) === (before === undefined ? 'Today' : dayOf(before)) ? null : dayOf(at));

const HomeContext = createContext<Home | null | undefined>(null);
/** Whoever brings a face of their own, by who they are here. */
const FacesContext = createContext<ReadonlyMap<number, number>>(new Map());
/** What whoever leads it is called. */
const LeadContext = createContext('Coordinator');

function Pixel({ look, moon, size }: { look: number | 'question'; moon: boolean; size: number }): JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null), home = useContext(HomeContext), own = useContext(FacesContext), dress = useDress();
  // Nobody is drawn until it is known who they look like.
  const who = look === 'question' ? look : own.get(look) ?? (home === undefined ? null : home ? personIn(home, look) : look);
  useLayoutEffect(() => {
    const pen = surface(32, 32);
    if (who === 'question') balloon(pen, 16, 60);
    else if (who !== null) pen.at(15, 18, false, () => wear(dress, () => portrait(pen, who, moon, { view: 'near', blink: false, gaze: 0, loose: 0, smile: true })));
    const to = ref.current!.getContext('2d')!;
    to.clearRect(0, 0, 32, 32);
    to.drawImage(pen.canvas, 0, 0);
  }, [who, moon, dress]);
  return <canvas ref={ref} className="since-pixel" aria-hidden width={32} height={32} style={{ width: size, height: size }} />;
}

export default function Since(props: SinceProps): JSX.Element | null {
  const { conversationId, world, events, ready, settled, newest, question, onQuestion, talking, open, onOpen } = props;
  const history = useProjectHistory(conversationId, events, ready);
  const { entries, lines, loaded, upTo, earlier, reading, retry } = history;
  const [place, setPlace] = useState<Place | null>(null);
  const [visit, setVisit] = useState<Visit | null>(null);
  const root = useRef<HTMLElement>(null);
  const moon = world === 'moon';
  const words = useReadable(props.workers, conversationId);
  const faces = useMemo(() => facesOf(props.briefs, conversationId, placeWorkers(props.workers).at), [props.briefs, conversationId, props.workers]);

  const mine = useMemo(() => entries.filter(({ typed }) => typed), [entries]);
  const start = mine.at(-1) ?? entries[0], latest = start?.id;
  // It counts what the list has, which starts at the user's latest message.
  const shownHere = useSeen(conversationId), from = start?.at ?? 0;
  const seen = useMemo(() => ({ ...shownHere, upTo: Math.max(shownHere.upTo, from) }), [shownHere, from]);
  const news = useMemo(() => lines.filter((line) => isNews(line, seen)), [lines, seen]);
  const since = mine.at(-1)?.at;
  useEffect(() => { if (since) markSeen(conversationId, since); }, [conversationId, since]);
  const { projectProgress } = useSessionStatus(conversationId);
  const held = useMemo(() => heldUp({ record: props.record, progress: projectProgress, questions: props.questions }), [props.record, projectProgress, props.questions]);
  // Folded where it would take the room of what is new, or the panel beside the scene has it already, until the user says otherwise.
  const [nowChosen, setNowOpen] = useState<boolean | null>(null), nowOpen = nowChosen ?? (!props.jobsBeside && window.innerWidth >= 768 && window.innerHeight >= 700);
  const visiting = open && place !== null;
  if (visiting !== (visit !== null)) setVisit(visiting ? { seen, newest: lines.at(-1)?.at ?? 0, held: { current: undefined } } : null);
  const end: Passage | null = entries.length > 0 ? { id: entries.at(-1)!.id, y: 0, end: true } : null;

  // On arriving: closed, unless they left it open in this tab. It is where they were, or at the latest message when there is something they haven't seen.
  const arrived = useRef(false);
  /** The newest event there on arriving, which the list has to have before it can open at it. */
  const due = useRef<number | null>(null);
  useEffect(() => {
    due.current = settled ? due.current ?? events.at(-1)?.seq ?? 0 : null;
    if (arrived.current || !ready || due.current === null || upTo < due.current || !loaded || !latest || !end) return;
    // Chat saves what it has shown as it closes, which can be after this was last drawn.
    const kept = readPlace(conversationId), last = readSeen(conversationId), unseen = news.some((line) => isNews(line, last));
    const midway = kept?.open === true && kept.at !== 'lines';
    // All messages opens at the latest one, unless they were part way up and nothing has come since.
    if (midway && newest > (kept.newest ?? 0)) {
      arrived.current = true;
      setPlace({ since: latest, at: end });
      onOpen(!talking);
      return;
    }
    const wanted = midway || !unseen ? kept : null, has = (entry: string): boolean => entries.some(({ id }) => id === entry);
    const back = wanted && has(wanted.since) && (wanted.at === 'lines' || has(wanted.at.id)) ? wanted : null;
    if (wanted && !back && earlier && !retry) {
      if (!reading) earlier();
      return;
    }
    arrived.current = true;
    setPlace(back ? { since: back.since, at: back.at } : { since: latest, at: 'lines' });
    onOpen(!talking && kept?.open === true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, settled, newest, loaded, upTo, latest, news, entries, earlier, reading, retry, talking, conversationId, onOpen]);
  /** The newest thing there while it was last open. */
  const newestOpen = useRef(readPlace(conversationId)?.newest);
  useEffect(() => {
    if (!place) return;
    if (open) newestOpen.current = newest;
    keepPlace(conversationId, { ...place, open, newest: newestOpen.current });
  }, [conversationId, place, open, newest]);

  const see = useCallback((shown: Readonly<Record<string, number>>) => { if (!document.hidden) markLinesSeen(conversationId, shown); }, [conversationId]);

  // It ends where the reply box begins.
  const placed = place !== null && (open || !talking);
  useLayoutEffect(() => {
    const it = root.current, dock = it?.parentElement?.querySelector<HTMLElement>(':scope > .lattice-chat-footer');
    if (!it || !dock) return;
    const fit = (): void => { it.style.bottom = `${dock.offsetHeight}px`; };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(dock);
    return () => observer.disconnect();
  }, [placed]);

  if (!place || !end || (!open && talking)) return null;
  if (!open) return (
    <section ref={root} className="since" data-world={world} data-on-picture="">
      <button type="button" className="since-open" onClick={() => { setPlace((was) => (!was || was.at === 'lines' || news.length > 0 ? { since: latest, at: 'lines' } : newest > (newestOpen.current ?? 0) ? { ...was, at: end } : was)); onOpen(true); }}>
        <MessagesSquare size={16} /><span className="since-title">Since your message</span>{news.length > 0 && <b>{news.length} new</b>}
        {held.length > 0 && <span className="since-held-count" data-yours={held[0].yours || undefined}><TriangleAlert size={14} />{held.length} held up</span>}
        {props.jobs.length > 0 && <JobsNow jobs={props.jobs} beside={props.jobsBeside} />}<ChevronUp size={15} />
      </button>
    </section>
  );
  if (!visit) return null;
  const read = (id: string): void => setPlace({ since: place.since, at: { id, y: 0 } });
  const shared = { ...props, history, words, moon, held, nowOpen, onNow: setNowOpen, close: () => onOpen(false) };
  return (
    <section ref={root} className="since" aria-label="Since your message" data-world={world} data-on-picture="" data-page={place.at === 'lines' ? 'lines' : 'read'}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return;
        if (place.at === 'lines') onOpen(false);
        else setPlace({ since: place.since, at: 'lines' });
      }}>
      <div className="since-column">
        <DecisionsProvider sessionId={conversationId} decisions={history.decisions}>
          <ExplainsProvider sessionId={conversationId} explains={history.explains}>
            <HomeContext.Provider value={props.home}><FacesContext.Provider value={faces}><LeadContext.Provider value={props.briefs?.[conversationId]?.name ?? 'Coordinator'}>
              {place.at === 'lines'
                ? <Lines {...shared} since={place.since} mine={mine} visit={visit} seen={seen} onSeen={see} onRead={read} onLatest={() => setPlace({ since: place.since, at: end })} onSince={(since) => setPlace({ since, at: 'lines' })} />
                : <Reading {...shared} at={place.at} news={news} onSeen={see}
                    onAt={(at) => setPlace((was) => (was ? { ...was, at } : was))}
                    onRead={read} onBack={() => setPlace({ since: place.since, at: 'lines' })} />}
            </LeadContext.Provider></FacesContext.Provider></HomeContext.Provider>
          </ExplainsProvider>
        </DecisionsProvider>
        {question && place.at === 'lines' && <button type="button" className="since-question" onClick={onQuestion}>
          <Pixel look="question" moon={moon} size={28} /><strong>{question}</strong><ChevronRight size={17} />
        </button>}
      </div>
    </section>
  );
}

/** As many jobs' sheets as there is room for beside the rest of the line on a phone. Any that need a look come first, and any that only wait last. */
const MOST_SHEETS = 3;
/** How far the jobs have got, at the end of the closed line. */
function JobsNow({ jobs, beside }: { jobs: readonly JobProgress[]; beside: boolean }): JSX.Element {
  const now = useNow(30_000), [only] = jobs;
  const rank = (job: JobProgress): number => (job.waiting ? 2 : isMoving(job, now) ? 1 : 0);
  const first = [...jobs].sort((a, b) => rank(a) - rank(b)).slice(0, MOST_SHEETS);
  return <span className="since-jobs" data-beside={beside || undefined}>
    {first.map((job) => <JobSheets key={`${job.session}:${job.label}`} done={job.done} total={job.total > 0 ? job.total : null} state={sheetStateOf(job, now)} width={26} />)}
    {jobs.length === 1 && <span className="since-job-name">{jobName(only)}</span>}
    {jobs.length > 1 || only.total <= 0 ? `${jobs.length} ${jobs.length > 1 ? 'jobs' : 'job'}` : <>
      <span className="since-job-count">{only.done.toLocaleString('en-GB')} of {only.total.toLocaleString('en-GB')}</span>
      <span className="since-job-share">{Math.floor(Math.min(1, only.done / only.total) * 100)}%</span>
    </>}
  </span>;
}

type Shared = SinceProps & { history: ProjectHistory; words: ReturnType<typeof useReadable>; moon: boolean; held: readonly HeldUp[]; nowOpen: boolean; onNow: (open: boolean) => void; close: () => void };

function Close({ close }: { close: () => void }): JSX.Element {
  return <button type="button" className="since-icon" aria-label="Back to the scene" onClick={close}><ChevronDown size={19} /></button>;
}

/** Whoever a line is from, as they look in the picture, or as they do in Chat when they aren't in it. */
function Who({ line, moon, looks }: { line: Line; moon: boolean; looks: ReadonlyMap<string, number> }): JSX.Element {
  const workers = useContext(WorkersByIdContext);
  switch (line.kind) {
    case 'coordinator': return <Pixel look={HOST} moon={moon} size={29} />;
    case 'you': return <MessageCircle size={16} />;
    case 'answer': return <Check size={17} />;
    case 'closed': return <CircleSlash size={15} />;
    case 'trouble': return <TriangleAlert size={16} className="since-trouble" />;
    default: {
      const id = line.worker ?? line.sender ?? '', look = looks.get(id), known = workers.get(id);
      return look === undefined ? <SessionStateIcon state={{ kind: 'idle' }} variant="session" glyph={known && workerGlyph(known)} size={17} /> : <Pixel look={look} moon={moon} size={29} />;
    }
  }
}

const updates = (count: number): string => `${count} new ${count === 1 ? 'update' : 'updates'}`;

function useLooks(workers: readonly WorkerCardState[]): ReadonlyMap<string, number> {
  return useMemo(() => new Map([...placeWorkers(workers).at].map(([look, { worker }]) => [worker.worker, look])), [workers]);
}

/** The first row in the list that is in sight, and where it stands. */
function topRow(list: HTMLElement): Row | null {
  const { top } = list.getBoundingClientRect();
  const row = [...list.querySelectorAll<HTMLElement>('[data-row]')].find((each) => each.getBoundingClientRect().bottom > top + HEADING);
  return row ? { key: row.dataset.row!, y: row.getBoundingClientRect().top - top } : null;
}
/** How much of the top of the list its heading covers (.since-heading in since.css). */
const HEADING = 38;

function Lines({ history, words, workers, held: heldRows, moon, since, mine, visit, seen, onSeen, onRead, onLatest, onSince, close, ...now }: Shared & {
  since: string;
  mine: readonly Entry[];
  visit: Visit;
  seen: Seen;
  onSeen: (shown: Readonly<Record<string, number>>) => void;
  onRead: (id: string) => void;
  onLatest: () => void;
  onSince: (id: string) => void;
}): JSX.Element {
  const looks = useLooks(workers), senders = useSenderIdentities();
  const { entries, lines, earlier, reading, retry } = history;
  const start = entries.find(({ id }) => id === since) ?? entries[0];
  const shown = lines.filter(({ id, at }) => at >= start.at && id !== start.id).reverse();
  const isFresh = (line: Line): boolean => isNews(line, visit.seen), isUnseen = (line: Line): boolean => isFresh(line) && isNews(line, seen);
  const groups = [shown.filter(isFresh), shown.filter((line) => !isFresh(line))];
  const unseen = shown.filter(isUnseen).length;

  const list = useRef<HTMLDivElement>(null), inside = useRef<HTMLDivElement>(null);
  const { held } = visit;
  /** Where holding the row put the list. Anywhere else, the reader has moved it. */
  const put = useRef<number | null>(null);
  /** What the way up says when lines that haven't been seen are out of sight above. */
  const [above, setAbove] = useState<string | null>(null);
  const hold = useCallback((): void => {
    const it = list.current!, key = held.current?.key;
    const row = key === undefined ? null : it.querySelector<HTMLElement>(`[data-row="${CSS.escape(key)}"]`);
    if (row) {
      const y = (): number => row.getBoundingClientRect().top - it.getBoundingClientRect().top, by = y() - held.current!.y;
      if (Math.abs(by) > 0.5) it.scrollTop += by;
      // The end of the list can stop it short.
      held.current = { key: key!, y: y() };
    }
    put.current = it.scrollTop;
  }, [held]);
  useLayoutEffect(() => {
    const it = list.current!;
    const look = (): void => {
      const { top, bottom, height } = it.getBoundingClientRect(), from = top + HEADING;
      if (!height) return;
      if (put.current !== null && Math.abs(it.scrollTop - put.current) > 1) {
        held.current = topRow(it);
        put.current = it.scrollTop;
      }
      const seenNow: Record<string, number> = {};
      let over = 0, arrived = 0;
      for (const row of it.querySelectorAll<HTMLElement>('[data-unseen]')) {
        const box = row.getBoundingClientRect();
        // One taller than the list has been seen once it fills it.
        const inSight = box.height > bottom - from ? box.top <= from + 1 && box.bottom >= bottom - 1 : box.top >= from - 1 && box.bottom <= bottom + 1;
        if (inSight) seenNow[row.dataset.row!] = Number(row.dataset.unseen);
        else if (box.top < from - 1) { over++; if (Number(row.dataset.unseen) > visit.newest) arrived++; }
      }
      // The heading in sight has a count too, of everything in its group.
      const inNew = (it.querySelector('.since-group[data-new]')?.getBoundingClientRect().bottom ?? 0) > from;
      setAbove(over === 0 ? null : arrived === over ? `${over} just arrived` : inNew ? `${over} more above` : updates(over));
      onSeen(seenNow);
    };
    // By the first of these the reply box has been measured, and nothing has been painted yet.
    const settle = (): void => {
      held.current ??= topRow(it);
      if (put.current === null || Math.abs(it.scrollTop - put.current) <= 1) hold();
      // What follows can change the size of the list again, which has to wait for the next frame.
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(look);
    };
    let frame = 0;
    const observer = new ResizeObserver(settle);
    observer.observe(it);
    observer.observe(inside.current!);
    it.addEventListener('scroll', look);
    document.addEventListener('visibilitychange', look);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      it.removeEventListener('scroll', look);
      document.removeEventListener('visibilitychange', look);
    };
  }, [held, hold, unseen, onSeen, visit.newest]);
  // The message before, once what comes before it has been read in.
  const at = mine.findIndex(({ id }) => id === start.id), before = at > 0 ? mine[at - 1] : null;
  const [wanted, setWanted] = useState(false);
  useEffect(() => {
    if (!wanted) return;
    if (before) { setWanted(false); onSince(before.id); }
    else if (!earlier) { setWanted(false); if (entries[0].id !== start.id) onSince(entries[0].id); }
    else if (!reading && !retry) earlier();
  }, [wanted, before, earlier, reading, retry, entries, start.id, onSince]);

  const row = (line: Line): JSX.Element => {
    const from = line.kind === 'agent' ? senders[line.sender ?? '']?.name : undefined, about = line.about ?? (from && `From ${from}`), key = lineKey(line);
    return <button type="button" className="since-line" data-kind={line.kind} data-row={key} data-unseen={isUnseen(line) ? line.at : undefined} onClick={() => onRead(line.id)}>
      <time>{timeOf(line.at)}</time>
      <span className="since-who"><Who line={line} moon={moon} looks={looks} /></span>
      <span className="since-said">{words.line(line)}{about && <small>{about}</small>}</span>
      <ChevronRight size={15} />
    </button>;
  };
  let last: number | undefined;
  const dayBefore = (at: number): JSX.Element | null => {
    const day = newDay(at, last);
    last = at;
    return day ? <div className="since-day">{day}</div> : null;
  };
  return <>
    <header className="since-bar">
      <strong>Since your message</strong>
      <button type="button" className="since-action" onClick={onLatest}><MessagesSquare size={15} />All messages</button>
      <Close close={close} />
    </header>
    <div className="since-pane">
      <div ref={list} className="since-scroll since-lines"><div ref={inside}>
        {groups.map((group, i) => {
          if (group.length === 0) return null;
          last = undefined;
          return <section key={i} className="since-group" data-new={i === 0 || undefined}>
            <h3 className="since-heading">{i === 0 ? updates(group.length) : 'Already seen'}</h3>
            {group.map((line) => <div key={lineKey(line)}>{dayBefore(line.at)}{row(line)}</div>)}
          </section>;
        })}
        {dayBefore(start.at)}
        <div className="since-start" data-row="start">
          <button type="button" onClick={() => onRead(start.id)} aria-label={`Read from ${timeOf(start.at)}`}><time>{timeOf(start.at)}</time></button>
          <Words message={start.message} />
        </div>
        {(before || earlier || entries[0].id !== start.id) && <button type="button" className="since-action since-earlier" disabled={wanted && !retry} onClick={() => (retry ? retry() : setWanted(true))}>
          <ArrowDown size={14} />{retry ? 'Couldn’t read further back. Try again' : 'Since an earlier message'}
        </button>}
      </div></div>
      {above && <button type="button" className="since-new" onClick={() => { list.current!.scrollTop = 0; }}><ArrowUp size={14} />{above}</button>}
    </div>
    <Now {...{ workers, words, moon, looks, entries, onRead }} {...now} held={heldRows} />
  </>;
}

/** How things are now, apart from what has happened: what is held up, and who is at work. */
function Now({ held, workers, jobs, words, moon, looks, entries, nowOpen, onNow, onRead, onOpenJob, onOpenWorker }: Pick<Shared, 'held' | 'workers' | 'jobs' | 'words' | 'moon' | 'nowOpen' | 'onNow' | 'onOpenJob' | 'onOpenWorker'> & {
  looks: ReadonlyMap<string, number>;
  entries: readonly Entry[];
  onRead: (id: string) => void;
}): JSX.Element | null {
  const working = workers.filter((worker) => !worker.archived && workerIsWorking(worker));
  // A job is with whoever started it, who is often only waiting for it.
  const now = useNow(30_000), jobsOf = (session: string): JSX.Element[] => jobs.filter((job) => job.session === session)
    .map((job) => <div key={job.label} className="since-job"><JobSheetRow job={job} now={now} place="worker" pace testId="since-job" onOpen={onOpenJob} /></div>);
  const alsoRunning = [...new Set(jobs.map(({ session }) => session))].filter((session) => !working.some(({ worker }) => worker === session));
  const face = (session: string): JSX.Element => {
    const worker = workers.find((each) => each.worker === session);
    return <Who line={{ id: '', at: 0, kind: worker ? 'worker' : 'coordinator', text: '', worker: worker?.worker }} moon={moon} looks={looks} />;
  };
  if (held.length === 0 && working.length === 0 && jobs.length === 0) return null;
  return <div className="since-scroll since-now">
    {held.length > 0 && <section className="since-held" aria-label="Held up">
      <h3>Held up</h3>
      {held.map(({ key, what, why, yours, at, worker, job }) => {
        // What was being said when it began to wait, if that far back has been read in.
        const said = at === null ? undefined : entries.filter((entry) => entry.at <= at).at(-1), open = job ? () => onOpenJob(job) : said && (() => onRead(said.id));
        const inner = <>
          <span className="since-who">{worker ? face(worker) : <Pixel look={HOST} moon={moon} size={29} />}</span>
          <span className="since-said">{words.of(what)}<small>{words.of(why)}</small></span>
          {open && <ChevronRight size={15} />}
        </>;
        return open ? <button key={key} type="button" className="since-line" data-yours={yours || undefined} onClick={open}><time />{inner}</button>
          : <div key={key} className="since-line" data-yours={yours || undefined}><time />{inner}</div>;
      })}
    </section>}
    {(working.length > 0 || jobs.length > 0) && <section className="since-working" aria-label="Working now">
      <button type="button" className="since-toggle" aria-expanded={nowOpen} onClick={() => onNow(!nowOpen)}>
        <h3>Working now</h3>
        {!nowOpen && <><span className="since-faces">{[...working.map(({ worker }) => worker), ...alsoRunning].slice(0, 4).map((session) => <span key={session}>{face(session)}</span>)}</span>
          {jobs.length > 0 && <JobsNow jobs={jobs} beside={false} />}</>}
        {nowOpen ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
      </button>
      {nowOpen && <>
        {working.map((worker) => <div key={worker.worker}><button type="button" className="since-line" onClick={() => onOpenWorker(worker.worker)}>
          <time />
          <span className="since-who">{face(worker.worker)}</span>
          <span className="since-said">{words.of(worker.activity ?? worker.task)}{worker.activity && <small>{words.of(worker.task)}</small>}</span>
          <ChevronRight size={15} />
        </button>{jobsOf(worker.worker)}</div>)}
        {alsoRunning.map((session) => <div key={session} className="since-running"><span className="since-who">{face(session)}</span><div>{jobsOf(session)}</div></div>)}
      </>}
    </section>}
  </div>;
}

function Words({ message }: { message: Entry['message'] }): JSX.Element {
  return <div className="since-words"><MessageItem message={message} isFirstInGroup isLastInGroup /></div>;
}

/** About two screens of a tall window either way. Drawing a day's messages at once would hold up opening it. */
const PAGE = 16;
const NEAR = 600;

/** The conversation itself, whole and in order, starting at one message or at the end of the latest. What arrives never moves what is being read. */
function Reading({ conversationId, history, words, workers, moon, at, news, question, onQuestion, onSeen, onAt, onRead, onBack, onOpenWorker, close }: Shared & {
  at: Passage;
  news: readonly Line[];
  onSeen: (shown: Readonly<Record<string, number>>) => void;
  onAt: (at: Passage) => void;
  onRead: (id: string) => void;
  onBack: () => void;
}): JSX.Element {
  const { entries, lines, earlier, reading, retry } = history;
  const looks = useLooks(workers), { jumpToMessage } = useMessageJump();
  const list = useRef<HTMLDivElement>(null), inside = useRef<HTMLDivElement>(null);
  /** The passage at the top, which stays where it is whatever is added or drawn around it. */
  const held = useRef(at);
  /** The latest message as it was, while the list is held at the end of it instead. */
  const latest = entries.at(-1), ending = `${latest?.id} ${latest?.at}`;
  const pinned = useRef(at.end ? ending : null);
  /** Where that put the list. It can fall short until more has been drawn, which isn't the reader moving it. */
  const put = useRef(0);
  const [span, setSpan] = useState({ from: at.id, above: at.end ? PAGE : 4, below: PAGE });
  const middle = Math.max(0, entries.findIndex(({ id }) => id === span.from));
  const first = Math.max(0, middle - span.above), end = Math.min(entries.length, middle + span.below);
  const shown = entries.slice(first, end), topId = shown[0]?.id;

  /** The time of the last entry in sight. */
  const [reached, setReached] = useState(0);

  const find = (id: string): HTMLElement | null => list.current?.querySelector<HTMLElement>(`[data-entry="${CSS.escape(id)}"]`) ?? null;
  const topPassage = (): Passage | null => {
    const it = list.current, top = it?.getBoundingClientRect().top ?? 0;
    for (const each of it?.querySelectorAll<HTMLElement>('[data-entry]') ?? []) {
      const box = each.getBoundingClientRect();
      if (box.bottom > top + 24) return { id: each.dataset.entry!, y: box.top - top };
    }
    return null;
  };
  const hold = useCallback(() => {
    if (pinned.current !== null && list.current) {
      list.current.scrollTop = list.current.scrollHeight;
      put.current = list.current.scrollTop;
      held.current = topPassage() ?? held.current;
      return;
    }
    const it = list.current, passage = it && find(held.current.id);
    if (!it || !passage) return;
    const by = passage.getBoundingClientRect().top - it.getBoundingClientRect().top - held.current.y;
    if (Math.abs(by) > 0.5) it.scrollTop += by;
    put.current = it.scrollTop;
  }, []);
  useLayoutEffect(() => {
    // Something has come in below what was the end, so what is on screen is held instead.
    if (pinned.current !== ending) pinned.current = null;
    hold();
  }, [hold, shown.length, topId, ending]);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(hold);
    observer.observe(inside.current!);
    observer.observe(list.current!);
    return () => observer.disconnect();
  }, [hold]);
  // A line or a link was followed: from there.
  const asked = useRef(at.id);
  useLayoutEffect(() => {
    if (at.id === asked.current || at.id === held.current.id) return;
    asked.current = at.id;
    held.current = at;
    pinned.current = null;
    setSpan({ from: at.id, above: 4, below: PAGE });
    hold();
  }, [at, hold]);
  useEffect(() => { list.current?.focus({ preventScroll: true }); }, []);

  const look = useCallback((): void => {
    const it = list.current;
    if (!it) return;
    const top = it.getBoundingClientRect().top;
    const inSight = new Set<string>();
    let furthest = 0, read = 0;
    const passage = topPassage();
    for (const each of it.querySelectorAll<HTMLElement>('[data-entry]')) {
      const box = each.getBoundingClientRect();
      if (box.top >= top + it.clientHeight - 24 || box.bottom <= top + 24) continue;
      inSight.add(each.dataset.entry!);
      furthest = Number(each.dataset.at);
      if (box.bottom < top + it.clientHeight + 24) read = furthest;
    }
    if (passage && !(Math.abs(it.scrollTop - put.current) <= 1)) {
      held.current = passage;
      pinned.current = null;
      put.current = NaN;
    }
    setReached(furthest);
    onSeen(Object.fromEntries(lines.filter(({ id }) => inSight.has(id)).map((line) => [lineKey(line), line.at])));
    if (!document.hidden) markHeard(conversationId, read);
    if (it.scrollTop < NEAR) {
      if (first > 0) setSpan((was) => ({ ...was, above: was.above + PAGE }));
      else if (earlier && !reading && !retry) earlier();
    }
    if (it.scrollTop + it.clientHeight > it.scrollHeight - NEAR && end < entries.length) setSpan((was) => ({ ...was, below: was.below + PAGE }));
  }, [first, end, entries.length, lines, earlier, reading, retry, onSeen, conversationId]);
  useEffect(look, [look, shown.length]);
  // Kept once it comes to rest, for coming back to.
  const rest = useRef<ReturnType<typeof setTimeout>>(undefined);
  const settle = useRef(onAt);
  settle.current = onAt;
  const scrolled = (): void => {
    look();
    clearTimeout(rest.current);
    rest.current = setTimeout(() => {
      const it = list.current;
      asked.current = held.current.id;
      settle.current({ id: held.current.id, y: held.current.y, end: it !== null && end === entries.length && it.scrollTop + it.clientHeight >= it.scrollHeight - 10 });
    }, 150);
  };
  useEffect(() => () => clearTimeout(rest.current), []);

  // The way on is to what is further down. Anything new further up has its line in the list.
  const next = reached ? news.find((line) => line.at > reached) : undefined;
  let last: number | undefined;
  return <>
    <header className="since-bar">
      <button type="button" className="since-action" onClick={onBack}><ArrowLeft size={16} />Since your message</button>
      <Close close={close} />
    </header>
    {question && <button type="button" className="since-question" onClick={onQuestion}>
      <Pixel look="question" moon={moon} size={28} /><strong><small>Go to the open question</small>{question}</strong><ChevronRight size={17} />
    </button>}
    <div ref={list} className="since-scroll since-read" tabIndex={0} role="region" aria-label="All messages" onScroll={scrolled}>
      <div ref={inside}>
        {first === 0 && <div className="since-day">{retry ? <button type="button" className="since-action" onClick={retry}>Couldn’t read further back. Try again</button> : earlier ? 'Reading earlier messages' : 'Start of the project'}</div>}
        {shown.map((entry) => {
          const day = newDay(entry.at, last ?? entry.at);
          last = entry.at;
          return <Said key={entry.id} {...{ entry, moon, looks, workers, onOpenWorker }} day={first === 0 && entry === shown[0] ? dayOf(entry.at) : day}
            onChat={() => { void jumpToMessage({ messageId: entry.id, seq: entry.seq }); }} />;
        })}
        {end === entries.length && <div className="since-day">Latest message</div>}
      </div>
    </div>
    {next && <button type="button" className="since-next" onClick={() => { onSeen({ [lineKey(next)]: next.at }); onRead(next.id); }}><ArrowDown size={15} />{words.line(next)}</button>}
  </>;
}

function Said({ entry, moon, looks, workers, day, onChat, onOpenWorker }: {
  entry: Entry;
  moon: boolean;
  looks: ReadonlyMap<string, number>;
  workers: readonly WorkerCardState[];
  day: string | null;
  onChat: () => void;
  onOpenWorker: (worker: string) => void;
}): JSX.Element {
  const { message, worker } = entry, lead = useContext(LeadContext);
  const time = <button type="button" className="since-time" onClick={onChat} aria-label={`Show the ${timeOf(entry.at)} message in Chat`} title="Show in Chat"><time>{timeOf(entry.at)}</time></button>;
  let words: ReactNode = <Words message={message} />, head: ReactNode = null;
  if (worker && message.workerEvent?.type === 'worker:reported') {
    const { text } = message.workerEvent.data as WorkerReportedData, look = looks.get(worker);
    head = <>
      {look !== undefined && <Pixel look={look} moon={moon} size={29} />}
      <button type="button" className="since-name" title="Open this worker’s conversation" onClick={() => onOpenWorker(worker)}>{workers.find((each) => each.worker === worker)?.task ?? 'A worker'}</button>
    </>;
    words = <Words message={{ ...message, type: 'assistant', content: text, workerEvent: undefined, systemSubtype: undefined }} />;
  } else if (message.type === 'assistant') head = <><Pixel look={HOST} moon={moon} size={29} /><b>{lead}</b></>;
  return <>
    {day && <div className="since-day">{day}</div>}
    {/* What the coordinator said takes notes here as it does in Chat. A worker's report doesn't in either: a note goes to the coordinator as one on its own words. */}
    <article data-entry={entry.id} data-message-id={worker || message.type === 'user' ? undefined : entry.id} data-at={entry.at} className="since-entry" data-by={message.type === 'user' && !message.attribution ? 'you' : undefined}>
      {/* A worker's start, its brief and a card have their own time or heading. */}
      {(head || message.type === 'user') && <header>{head}{time}</header>}
      {words}
    </article>
  </>;
}
