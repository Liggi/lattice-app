import { type JSX, type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from 'react';
import { MessageSquareText, UserRound } from 'lucide-react';
import type { DisconnectCause } from '@liggi/agent-ui-harness/client';
import type { SessionEvent } from '@liggi/agent-ui-harness/protocol';
import { workerWaitingOn, type WorkerCardState } from '@/types/worker-events';
import { parseJson } from '@/utils/json';
import { useWatchWorkers } from '../../../hooks/useWorkers';
import { useConversationJobs, useNow } from '../../ConversationView/RunningJobsStrip';
import { WaitText, type WaitTextContext } from '../../InsightsPanel/WaitText';
import { workerStateLine } from '../../InsightsPanel/WorkersSection';
import { JobsHere, type Owner } from '../Jobs/JobsHere';
import { station, active as isLive } from '../Jobs/station';
import { useJustEnded } from '../Jobs/use-just-ended';
import { isMoving, JobSheetRow, sheetStateOf } from '../../shared/JobSheets';
import { standing, type Bearing, type Station } from '../Crew/actors';
import type { Point } from '../Walking/ground';
import { keyOf, personIn, type Place } from '@/utils/project-places';
import { useConversations } from '../../../contexts/ConversationsContext';
import { useContactLost } from '../contact';
import { useCoverThread } from '../cover-thread';
import { plain } from '../facts';
import { CLOSE, nearStations, stove } from '../Elsewhere/nook';
import { TINTS } from '../Elsewhere/tints';
import { stations as portStations } from '../Orbit/places';
import { foregroundDepth, plan, stations as quayStations } from '../Quayside/places';
import type { Exchange } from '../Talk/exchange';
import { Talk, type Manner } from '../Talk/Talk';
import { EDGE, type Member } from '../Together/company';
import { newsFrom } from '../Together/news';
import { ACTIVITY_WORDS, onlySentOut, turnActivity } from './activity';
import { Doing, doingWords } from './Doing';
import { MakeProjectPill, type OnMakeProject } from '../Camp/MakeProject';
import { CAMP, tentAt } from '../Camp/places';
import { pullBack, type PullBack, type Seen } from '../Camp/pull-back';
import { Face } from '../Character/Face';
import { Sheet } from '../Character/Sheet';
import { useKept } from '../Camp/use-kept';
import type { Character, PersonBrief } from '@/types/character';
import { hang, type Hanging } from './painter';
import { keepReady, onStill, stillOf, stopAhead } from './stills';
import { bearingOf, facesOf, placeWorkers, selfOf, type Briefs } from './people';
import { carryCard, placeCard, type Figure } from './place-card';
import { type Setting, type View, type Whereabouts, type World } from './scene';
import { usePlacesNear } from './use-place';
import './scene.css';

interface SceneViewProps {
  world: World;
  conversationId: string;
  /** Where it is there. Undefined until that is known, and null when the server has none to give. */
  place: Place | null | undefined;
  /** Who it is with, as somebody with a habit and something they keep. Null for somebody who works for another session. */
  character: Character | null | undefined;
  /** The people here, who may have been elsewhere before. Undefined from a server that knows nobody. */
  briefs: Briefs | undefined;
  /** The agent this conversation is with: a project's coordinator, or Claude, Codex or Gemini. */
  name: string;
  /** False until the conversation and its workers have loaded: until then nobody is drawn. */
  ready: boolean;
  /** Whether `workers` has ever been told. It may be how they were when this was last open: they are drawn as that, and whoever has come or gone since does so when the server says. */
  known: boolean;
  /** Whether this page still hears from the server. */
  lost: DisconnectCause | null;
  running: boolean;
  /** The conversation's own, for what it is on. */
  events: readonly SessionEvent[];
  /** The coordinator's own line on what this turn is doing, when it wrote one. */
  note: string | null;
  /** What the agent left running between turns, in words; null when nothing. */
  pending: string | null;
  /** Its open question to the user, which its speech bubble opens. */
  onQuestion: (() => void) | null;
  workers: WorkerCardState[];
  /** How many of their reports have not been seen to. */
  owed: number;
  references: WaitTextContext['references'];
  onOpenWorker: (conversationId: string) => void;
  onOpenJob: (jobId: string) => void;
  /** Opens the panel that lists every worker; absent while it is open. */
  onShowPanel?: () => void;
  onFail: (error: unknown) => void;
  /** The conversation itself, to have in the scene. Null leaves it to the chat. */
  exchange: Exchange | null;
  onOpenChat: () => void;
  onMakeProject: OnMakeProject;
}

/** When a worker was sent out, or last brought back after leaving. */
const cameAt = ({ startedAt, returnedAt }: WorkerCardState): number => Math.max(startedAt, returnedAt ?? 0);

/** The size of the picture in a view, and where in it the view opens, in screen pixels. */
interface Fit extends Setting { zoom: number; x: number; y: number; width: number; height: number; column: number }

/** Whoever the conversation is with. Its workers are 1 to 12, by who they are to look at. */
const HOST = 0;
/** Nobody: the mill or the receiver that a project's jobs run on, or the stove in somebody's own corner. */
const JOBS = 13;
/** With less of the picture than this, as over a phone's keyboard, the button to make a project would be over the person or the fire. The conversation's menu has it too. */
const PROJECT_ROOM = 400;
const PLACE_NAMES: Record<World, string> = { harbour: 'Harbour view', moon: 'Moon view' };
/** A phone waking up reconnects within a moment; saying so each time would only flicker. */
const LOST_AFTER_MS = 3000;
/** The painter hears of a move only this often, in the canvas's pixels. It draws a little beyond the view, so what a swipe brings in is already moving. */
const SIGHT_STEP = 32;
const SIGHT_MARGIN = 8;

/** How far above the ground the tallest of the giants reaches, and how far down it everyone in a small crew stands. */
const GIANTS = { phone: { head: 22, foot: 306 }, desktop: { head: 88, foot: 262 } };
/** In the phone's harbour whoever comes ashore does so further down than that. */
const ASHORE = 334;

const seenOf = ({ phone, zoom }: Fit, tent: Point): Seen => { const { padX, padY } = plan(phone); return { zoom, padX, padY, tent }; };

/** The whole of a drawing, landscape and all. */
const wholeOf = (phone: boolean): { width: number; height: number } => {
  const { width, height, padX, padY } = plan(phone);
  return { width: width + padX * 2, height: height + padY * 2 };
};

const stationsOf = (world: World, phone: boolean, near: Place['near']): readonly Station[] => (near ? nearStations(phone, near) : (world === 'moon' ? portStations : quayStations)(phone));

function fitTo(world: World, width: number, height: number, column: number, place?: Place, lowest = 0): Fit {
  // By the column rather than the room left in it, so a growing composer never swaps one drawing for the other. Nor does a phone's keyboard.
  const phone = width < 480 || width / column < 0.8;
  const size = plan(phone);
  const whole = wholeOf(phone);
  if (place?.near) {
    // One person's own corner is seen from nearer, with them and what is behind them both in the picture.
    const near = CLOSE[phone ? 'phone' : 'desktop'], zoom = Math.max(width / whole.width, height / whole.height, Math.min(width / near.width, height / near.height));
    return { world, phone, place, zoom, width, height, column, x: Math.round((size.padX + near.left + near.width / 2) * zoom - width / 2), y: Math.round((size.padY + near.top) * zoom) };
  }
  // Opens on the walking area. The landscape beyond it fills whatever is left, and the rest of that is a swipe away.
  const ground = world === 'moon' ? { width: size.width, height: phone ? 375 : 322 } : { width: size.width - (phone ? 5 : 4), height: size.height - 48 };
  const covers = Math.max(width / whole.width, height / whole.height);
  if (place) {
    // From the top of its head to whoever stands lowest, so that neither is out of sight, and a row to spare for what rounding takes. It stands back for that where there isn't the height.
    const { head, foot } = GIANTS[phone ? 'phone' : 'desktop'], rows = head + Math.max(phone && world === 'harbour' ? ASHORE : foot, lowest - size.padY) + 1, zoom = Math.max(covers, Math.min(width / ground.width, height / rows));
    // Any room left over goes to where people come in: the water with its boat in the harbour, and the sky on the Moon.
    const above = Math.max(0, height / zoom - rows) * (world === 'moon' ? 0.6 : 0.15);
    return { world, phone, place, zoom, width, height, column, x: Math.round((size.padX + size.width / 2) * zoom - width / 2), y: Math.round(Math.max(0, size.padY - head - above) * zoom) };
  }
  const snug = Math.max(covers, Math.min(width / ground.width, height / ground.height));
  // Whole device pixels keep the drawing even, where that barely changes the size.
  const even = Math.round(snug * window.devicePixelRatio) / window.devicePixelRatio;
  const zoom = even >= covers && Math.abs(even / snug - 1) < 0.012 ? even : snug;
  const middle = world === 'moon' ? 0.4 : 0.5;
  return {
    world, phone, place, zoom, width, height, column,
    x: Math.round(size.padX * zoom - Math.round((width - size.width * zoom) / 2)),
    y: Math.round(size.padY * zoom - Math.round((height - size.height * zoom) * middle)),
  };
}

const REDUCED = '(prefers-reduced-motion: reduce)';
function watchMotion(watcher: () => void): () => void {
  const query = window.matchMedia(REDUCED);
  query.addEventListener('change', watcher);
  return () => query.removeEventListener('change', watcher);
}

/** The part of the canvas in sight, and a little more. */
function sightOf({ phone, zoom }: Fit, view: HTMLElement): View['crop'] {
  const whole = wholeOf(phone);
  const across = (from: number, length: number, limit: number): [from: number, length: number] => {
    const start = Math.max(0, Math.floor((from / zoom - SIGHT_MARGIN) / SIGHT_STEP) * SIGHT_STEP);
    return [start, Math.min(limit, Math.ceil(((from + length) / zoom + SIGHT_MARGIN) / SIGHT_STEP) * SIGHT_STEP) - start];
  };
  const [x, w] = across(view.scrollLeft, view.clientWidth, whole.width);
  const [y, h] = across(view.scrollTop, view.clientHeight, whole.height + foregroundDepth(phone));
  return [x, y, w, h];
}

/**
 * The conversation as the harbour or the Moon, over its message list: whoever
 * it is with at the plan table, each worker the panel lists at a place that
 * suits its work, and the mill turning or the receiver listening
 * while the project's jobs run. The server says where each worker is, so it is there on
 * every device. One whose work changes for a while walks to where that is
 * done, if somebody is watching, and is simply found there if not. In the same
 * way, one sent out, or brought back after leaving, while somebody watches
 * comes by boat or shuttle.
 *
 * The water, the lights and everyone's other movements go on by themselves and
 * say nothing about the project. They stop while the page is hidden, when the
 * server can't be heard, and for anyone who asks for less motion.
 *
 * The picture is larger than the view, which scrolls over it like any other
 * page. Everyone and their cards are in the picture and go with it.
 */
export default function SceneView({ world, conversationId, place: given, character, briefs, name, ready, known, lost, running, events, note, pending, onQuestion, workers, owed, references, onOpenWorker, onOpenJob, onShowPanel, onFail, exchange, onOpenChat, onMakeProject }: SceneViewProps): JSX.Element {
  const frame = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const cards = useRef<HTMLDivElement>(null);
  const picture = useRef<HTMLDivElement>(null);
  const hanging = useRef<Hanging>(null);
  /** Whoever the last press began on. Somebody coming in fast can be out from under it by the time it ends. */
  const pressed = useRef<HTMLElement | null>(null);
  const [fit, setFit] = useState<Fit | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const [pinned, setPinned] = useState<number | null>(null);
  /** Whose page is open, by conversation. */
  const [about, setAbout] = useState<string | null>(null);
  const now = useNow(30_000);
  const place = given ?? undefined, placeKey = keyOf(place), placed = given !== undefined;
  const all = useConversationJobs(conversationId);
  const jobs = all.filter(isLive);
  const jobsMoving = jobs.some((job) => isMoving(job, now));
  const asking = onQuestion !== null;
  // The server writes workers' activity lines only while something shows them.
  useWatchWorkers(conversationId, workers.some((worker) => worker.phase === 'working'));

  const { at, more } = placeWorkers(workers);
  // Their reports start its next turn, so it waits for them. One with a question waits for it instead.
  const out = workers.filter((worker) => !worker.archived && worker.phase !== 'asked' && ['working', 'waiting'].includes(bearingOf(worker))).length;
  const activity = useMemo(() => (running ? turnActivity(events) : undefined), [running, events]);
  const free = useMemo(() => !running || onlySentOut(events, new Map(workers.flatMap(({ worker, returnedAt }) => (returnedAt ? [[worker, returnedAt]] : [])))), [running, events, workers]);
  /** Since when this has been watched without a break. */
  const watchedSince = useRef<number | null>(null);
  /** When each worker the picture has been given last came. Null until it has been given them once: they were there already. */
  const broughtBy = useRef<Map<string, number> | null>(null);
  const isNew = (worker: WorkerCardState): boolean => broughtBy.current !== null && broughtBy.current.get(worker.worker) !== cameAt(worker);
  const crew = new Map<number, Member>([...at].map(([who, { worker, station: { place, doing } }]) => {
    const bearing = bearingOf(worker);
    return [who, { who, place, bearing, activity: bearing === 'working' ? doing ?? undefined : undefined, fresh: isNew(worker) || undefined, ...selfOf(briefs?.[worker.worker]) }];
  }));
  const bearing: Bearing = asking ? 'asking' : running ? 'working' : pending || out > 0 ? 'waiting' : 'resting';
  const [manner, setManner] = useState<Manner>({});
  // There is only the one spot in somebody's own corner, and it is near enough.
  const { talk, unheard, over } = exchange ? manner : {} as Manner;
  crew.set(HOST, { who: HOST, place: place?.near ? place.near.kit : over ? EDGE : HOST, bearing, activity: asking ? undefined : activity, free: (free && !asking && !over) || undefined, talk, unheard, habit: character?.habit, animal: place?.dweller, ...selfOf(briefs?.[conversationId]) });
  const faces = facesOf(briefs, conversationId, at);

  const people = ready ? crew : new Map<number, Member>();
  const keepsake = useKept(character, { known: known && ready, place, workers: workers.length, watched: watchedSince.current !== null });

  const news = watchedSince.current !== null ? newsFrom(events, new Map([...at].map(([look, { worker }]) => [worker.worker, look])), watchedSince.current) : [];

  // Everyone stays put while the composer grows, unless it would cover someone. Someone who has moved the view keeps what they moved it to.
  const laid = useRef<Fit | null>(null);
  const lowest = useRef(0);
  const opened = useRef({ x: 0, y: 0 });
  /** What they moved it to, for a new size of picture to keep in the middle. */
  const kept = useRef<{ x: number; y: number } | null>(null);
  const [sight, setSight] = useState<View['crop'] | null>(null);
  /** Where the view was when a card opened. The card is placed for that and then moves with the picture. */
  const [cardView, setCardView] = useState({ x: 0, y: 0 });
  const [roomHeight, setRoom] = useState(0);
  const lookAround = useCallback(() => {
    const view = scroller.current;
    if (!view || !laid.current) return;
    // A pinned card travels with the worker, but only the landscape belongs behind a draft.
    if (cards.current && frame.current) cards.current.style.height = `${view.scrollTop + frame.current.clientHeight}px`;
    const next = sightOf(laid.current, view);
    setSight((now) => (now && now.every((n, i) => n === next[i]) ? now : next));
  }, []);
  const refit = useCallback(() => {
    const root = frame.current;
    const view = scroller.current;
    if (!placed || !root?.parentElement || !view || !root.clientWidth || !root.clientHeight) return;
    const [width, height, column] = [root.clientWidth, root.clientHeight, root.parentElement.clientHeight];
    // A question or a job arriving above the reply box takes some of the picture, and an open card has to fit in what is left.
    setRoom(height);
    const last = laid.current;
    const same = last && last.world === world && last.width === width && keyOf(last.place) === placeKey ? last : null;
    const moved = same !== null && Math.hypot(view.scrollLeft - opened.current.x, view.scrollTop - opened.current.y) > 2;
    const room = lowest.current * (same?.zoom ?? 0) - (same?.y ?? 0);
    if (same && (moved ? wholeOf(same.phone).height * same.zoom >= height : same.column === column && height <= same.height && room <= height)) {
      lookAround();
      return;
    }
    const next = fitTo(world, width, height, column, place, lowest.current);
    // Too short a view for everyone fits no better a second time.
    if (same && !moved && JSON.stringify(next) === JSON.stringify(same)) {
      lookAround();
      return;
    }
    const scaled = (from: number, length: number): number => (from + length / 2) * next.zoom / same!.zoom - length / 2;
    kept.current = moved && next.phone === same.phone ? { x: scaled(view.scrollLeft, width), y: scaled(view.scrollTop, height) } : null;
    laid.current = next;
    setFit(laid.current);
  }, [world, placed, place, placeKey, lookAround]);
  /** The camp as it was, over the project it is becoming. */
  const leaving = useRef<PullBack | null>(null);
  const camp = useRef<{ alone: boolean; tent: (phone: boolean) => Point } | null>(null);
  const reduced = useSyncExternalStore(watchMotion, () => window.matchMedia(REDUCED).matches);
  // Before anything below lays out the new place, while the canvas and the view are still the camp's.
  useLayoutEffect(() => {
    const was = camp.current, last = laid.current, view = scroller.current, drawn = hanging.current?.canvas;
    camp.current = place ? { alone: place.near?.alone === true, tent: (phone) => (place.near ? CAMP[phone ? 'phone' : 'desktop'].tent : tentAt(world === 'moon', phone)) } : null;
    if (!was?.alone || !place?.camp || place.near || !last || !view || !drawn || reduced || document.hidden) return;
    leaving.current?.drop();
    leaving.current = pullBack(view, drawn, seenOf(last, was.tent(last.phone)));
  // `placeKey` says all there is to say about `place`.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placeKey, world]);
  useEffect(() => () => leaving.current?.drop(), []);

  /** Lays out what is said again, for the room there is now. */
  const layWords = useRef<(() => void) | null>(null);
  useCoverThread(frame, useCallback(() => { refit(); layWords.current?.(); }, [refit]));
  useLayoutEffect(() => {
    const view = scroller.current;
    if (!fit || !view) return;
    view.scrollTo(fit.x, fit.y);
    opened.current = { x: view.scrollLeft, y: view.scrollTop };
    if (kept.current) view.scrollTo(kept.current.x, kept.current.y);
    setCardView({ x: view.scrollLeft, y: view.scrollTop });
    lookAround();
  }, [fit, lookAround]);

  const lostAt = useContactLost(lost, LOST_AFTER_MS);

  const [drawn, setDrawn] = useState<Setting | null>(null);
  /** Where everyone is in the last picture. */
  const [whereabouts, setWhereabouts] = useState<Whereabouts[]>([]);
  const [inSight, setInSight] = useState(true);
  const failed = useRef(onFail);
  failed.current = onFail;
  useLayoutEffect(() => {
    const box = picture.current!;
    let it: Hanging;
    try {
      const drew = (setting: Setting, now: Whereabouts[]): void => { setDrawn(setting); setWhereabouts(now); };
      it = hang({ drawn: drew, moved: setWhereabouts, failed: (error) => failed.current(error) });
    } catch (error) {
      failed.current(error);
      return;
    }
    hanging.current = it;
    box.append(it.canvas);
    let seen = true;
    const update = (): void => setInSight(seen && !document.hidden);
    const inView = new IntersectionObserver(([entry]) => {
      seen = entry.isIntersecting;
      update();
    });
    update();
    inView.observe(box);
    document.addEventListener('visibilitychange', update);
    return () => {
      inView.disconnect();
      document.removeEventListener('visibilitychange', update);
      hanging.current = null;
      broughtBy.current = null;
      it.canvas.remove();
      it.leave();
    };
  }, [conversationId]);

  const still = reduced;
  const awake = inSight && lostAt === null;
  // A switch between the two worlds lays out the new one first.
  const laidOut = placed && fit !== null && fit.world === world && keyOf(fit.place) === placeKey;
  // Nobody's own corner has room for the machine. Its jobs keep the stove going.
  const shared = laidOut && !place?.near;
  const ended = useJustEnded(all, shared && awake ? `${conversationId} ${world} ${placeKey} ${fit.phone}` : null, pinned === JOBS);
  const senders = new Map([...at].map(([who, { worker }]) => [worker.worker, who]));
  const lookFor = (session: string): number | undefined => (session === conversationId ? HOST : senders.get(session));
  const machine = shared ? station(world, fit.phone, jobs.map((job) => ({
    ...job, who: lookFor(job.session), moving: isMoving(job, now), trouble: ['stalled', 'unreadable'].includes(sheetStateOf(job, now)),
  })), ended.map((job) => ({ ...job, who: lookFor(job.session) })), watchedSince.current) : undefined;
  const tickets = jobs.length ? jobs : ended;
  const view = laidOut && sight ? JSON.stringify({ world, machine, phone: fit.phone, place, people: [...people.values()].sort((a, b) => a.who - b.who), running: jobsMoving, landed: workers.length > 0, news, owed, keeps: keepsake.keeps, brings: keepsake.brings, crop: sight } satisfies View) : null;
  useLayoutEffect(() => {
    if (view === null) return;
    hanging.current?.show(parseJson(view) as View, awake, still);
    if (awake) keepsake.seen();
  // `view` says all there is to say about `keepsake`.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, awake, still]);
  // What was said while the page wasn't looking is not acted out when it is again.
  const watching = awake && ready && view !== null;
  useLayoutEffect(() => { watchedSince.current = watching ? Date.now() : null; }, [watching]);
  useLayoutEffect(() => {
    if (!known || !ready || view === null) return;
    broughtBy.current ??= new Map();
    for (const worker of workers) broughtBy.current.set(worker.worker, cameAt(worker));
  });
  useLayoutEffect(() => {
    if (!fit) return;
    const stations = stationsOf(world, fit.phone, place?.near);
    lowest.current = Math.max(0, ...[...crew.values()].map((person) => stations[person.who === HOST ? place?.near?.kit ?? HOST : person.place][1] + standing(person, fit.phone, world === 'moon')[1] + 2)) + plan(fit.phone).padY;
    refit();
  });

  const close = (): void => { setPinned(null); setHovered(null); };
  const seeFromHere = (): void => { if (scroller.current) setCardView({ x: scroller.current.scrollLeft, y: scroller.current.scrollTop }); };
  const shown = pinned ?? hovered;
  // Something arriving above the reply box can come up over whoever has a card open. They stay in sight, unless the user had moved the view off them.
  const roomBefore = useRef(roomHeight);
  useLayoutEffect(() => {
    const before = roomBefore.current, view = scroller.current;
    roomBefore.current = roomHeight;
    const spot = pinned === null || roomHeight >= before ? null : frame.current?.querySelector<HTMLElement>(`.scene-spot[data-who="${pinned}"]:not([data-walking])`);
    // It is placed by their feet.
    if (!view || !spot || spot.offsetTop <= view.scrollTop || spot.offsetTop - spot.offsetHeight >= view.scrollTop + before) return;
    spot.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    seeFromHere();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomHeight]);
  const jobRows = (list: typeof jobs): ReactNode => list.length > 0 && (
    <div className="scene-jobs">
      {list.map((job) => (
        <JobSheetRow key={`${job.session}:${job.label}`} job={job} now={now} place="worker" pace testId="scene-job" onOpen={pinned !== null ? onOpenJob : undefined} />
      ))}
    </div>
  );

  function describe(who: number): { label: string; card: ReactNode } {
    if (who === JOBS && machine && tickets.length) {
      const owner = (session: string): Owner => {
        const look = lookFor(session);
        return {
          title: session === conversationId ? name : workers.find(({ worker }) => worker === session)?.task ?? 'Another worker',
          look: look === undefined ? undefined : faces.get(look) ?? (place ? personIn(place, look) : look),
        };
      };
      const names = [...new Set(tickets.map((job) => owner(job.session).title))].join(', ');
      return {
        label: `${tickets.length > 1 ? `${tickets.length} jobs` : tickets[0].label}, ${names}`,
        card: <JobsHere jobs={tickets} owner={owner} now={now} moon={world === 'moon'} onOpen={pinned === JOBS ? onOpenJob : undefined} />,
      };
    }
    if (who === JOBS) return { label: `Jobs: ${jobs.map((job) => job.label).join(', ')}`, card: jobRows(jobs) };
    if (who === HOST) {
      const state = asking ? 'Waiting for your answer'
        : running ? plain(note) || (activity ? ACTIVITY_WORDS[activity] : 'Working')
        : pending ?? (out > 0 ? `Waiting for ${out === 1 ? 'a worker' : `${out} workers`}` : 'Waiting for the next message');
      return { label: `${name}, ${state}`, card: <>
        <Who brief={briefs?.[conversationId]} on={name} moon={world === 'moon'} />
        <span>{state}</span>
        {pinned !== null && <Ways brief={briefs?.[conversationId]} onChat={onOpenChat} onAbout={() => { close(); setAbout(conversationId); }} />}
      </> };
    }
    const worker = at.get(who)?.worker;
    if (!worker) return { label: '', card: null };
    const waitingOn = workerWaitingOn(worker);
    const wait = worker.waitPhrase ?? waitingOn;
    const { state } = workerStateLine(worker, running);
    const { bearing, activity: doing } = people.get(who)!;
    const words = bearing === 'unknown' ? 'Can’t tell whether it is still working'
      : waitingOn ? 'Waiting'
      : bearing === 'working' ? worker.activity ?? 'Working' : state;
    return {
      label: `${worker.task}, ${doing ? doingWords(doing, worker.activity).join(', ') : words}`,
      card: <>
        <Who brief={briefs?.[worker.worker]} on={worker.task} moon={world === 'moon'} />
        {doing ? <Doing activity={doing} line={worker.activity} /> : <span>{words === 'Waiting' && wait
          ? <>{worker.waitPhrase ? 'Waiting for' : 'Waiting on'} <WaitText text={wait} workers={workers} coordinatorId={conversationId} references={references} onOpenSession={onOpenWorker} /></>
          : words}</span>}
        {jobRows(jobs.filter((job) => job.session === worker.worker))}
        {pinned !== null && <Ways brief={briefs?.[worker.worker]} onChat={() => onOpenWorker(worker.worker)} onAbout={() => { close(); setAbout(worker.worker); }} />}
      </>,
    };
  }

  const showing = laidOut && drawn?.world === world && drawn.phone === fit.phone && keyOf(drawn.place) === placeKey;
  const whole = fit && wholeOf(fit.phone);
  const ground = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!showing || !fit || !leaving.current || !ground.current) return;
    leaving.current.to(ground.current, seenOf(fit, tentAt(world === 'moon', fit.phone)));
    leaving.current = null;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showing]);
  // The place itself comes up with its name. Then whoever is there comes into it.
  const stillBox = useRef<HTMLCanvasElement>(null), phone = fit?.phone;
  const [stillFor, setStillFor] = useState(''), up = useRef(false);
  up.current = showing;
  useLayoutEffect(() => {
    if (!laidOut || phone === undefined || !place) return;
    const put = (): void => {
      const canvas = stillBox.current, picture = stillOf({ world, phone, place });
      // One that comes in later than the scene itself is for the next time.
      if (!canvas || !picture || up.current) return;
      canvas.width = picture.width; canvas.height = picture.height;
      canvas.getContext('2d')!.drawImage(picture, 0, 0);
      setStillFor(`${world} ${phone} ${placeKey}`);
    };
    put();
    return onStill(put);
  // `placeKey` says all there is to say about `place`.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [laidOut, world, phone, placeKey]);
  const hasStill = phone !== undefined && stillFor === `${world} ${phone} ${placeKey}`;
  const { conversations } = useConversations(), near = usePlacesNear(conversationId, workers, conversations);
  useLayoutEffect(() => { if (!showing) stopAhead(); }, [showing]);
  useEffect(() => {
    if (showing && phone !== undefined) keepReady(near.map((it) => ({ ...it, phone })));
  }, [showing, phone, near]);
  const water = fit ? foregroundDepth(fit.phone) * fit.zoom : 0;
  const onPicture = ({ phone, zoom }: Fit, { x, y }: { x: number; y: number }): { left: number; top: number } => {
    const { padX, padY } = plan(phone);
    return { left: (padX + x) * zoom, top: (padY + y + 2) * zoom };
  };
  const figures: (Figure & { person?: Member })[] = !showing ? [] : [
    ...whereabouts.flatMap(({ who, walking, ...at }) => {
      const person = people.get(who);
      if (!person) return [];
      const bubble = !walking && (person.activity !== undefined || person.bearing === 'asking' || person.unheard);
      return [{
        person, who, walking, ...onPicture(fit, at),
        width: Math.max(32, (bubble ? person.activity ? 25 : 24 : 22) * fit.zoom), height: Math.max(33, (bubble ? 59 : 32) * fit.zoom),
      }];
    }),
    ...(machine && tickets.length ? [{
      who: JOBS, ...onPicture(fit, machine), width: Math.max(44, fit.zoom * 38), height: Math.max(44, fit.zoom * 48),
    }] : jobs.length > 0 ? [{
      who: JOBS, ...onPicture(fit, stove(fit.phone, place?.near?.alone)), width: Math.max(36, 29 * fit.zoom), height: 44 * fit.zoom,
    }] : []),
  ];
  // With nothing left on it, its card doesn't come back by itself with the next job.
  useEffect(() => { if (!tickets.length && pinned === JOBS) setPinned(null); }, [tickets.length, pinned]);
  const active = figures.find(({ who }) => who === shown);
  // The card of someone who stops walking is placed afresh, for the view as it is by then.
  const onTheWay = active?.walking ?? false;
  useLayoutEffect(() => { if (!onTheWay) seeFromHere(); }, [onTheWay]);
  const host = figures.find(({ who }) => who === HOST) ?? null;
  const doing = plain(note) || (activity ? ACTIVITY_WORDS[activity] : null);
  return (
    <div
      ref={frame}
      className="scene"
      role="region"
      aria-label={PLACE_NAMES[world]}
      data-testid="scene"
      data-world={world}
      data-keeps={showing ? keepsake.keeps : undefined}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        // From a link on the card, back to whose card it was.
        if (cards.current?.contains(document.activeElement)) frame.current?.querySelector<HTMLElement>(`.scene-spot[data-who="${shown}"]`)?.focus();
        if (shown === null) exchange?.setOpen(false);
        close();
      }}
    >
      <div ref={scroller} className="scene-view" onScroll={lookAround}>
        {/* A click rather than a press, so that moving the picture leaves the card open. */}
        <div
          ref={ground}
          className="scene-ground"
          style={fit && whole ? {
            // Until there is a picture. Past the end of one is the dark it fades to.
            background: place && !showing && !hasStill ? TINTS[place.country] : undefined,
            width: whole.width * fit.zoom,
            height: whole.height * fit.zoom,
            // Only pan as far as the water goes, unless the dock needs the
            // entire margin as well to let the lowest worker come into view.
            paddingBottom: `calc(clamp(var(--dock-height) - ${plan(fit.phone).padY * fit.zoom}px, ${water}px, var(--dock-height)) + var(--talk-room, 0px))`,
          } : undefined}
          onPointerDown={(event) => { pressed.current = (event.target as Element).closest<HTMLElement>('.scene-spot'); }}
          onClick={(event) => {
            if ((event.target as Element).closest('button, .scene-card')) return;
            if (pressed.current) pressed.current.click();
            else close();
          }}
        >
          <div className="scene-picture" aria-hidden hidden={!hasStill} style={fit && whole ? { height: whole.height * fit.zoom + water } : undefined}><canvas ref={stillBox} /></div>
          <div ref={picture} className="scene-picture" data-over={hasStill || undefined} aria-hidden hidden={!showing}
            style={fit && whole ? { height: whole.height * fit.zoom + water } : undefined} />
          {figures.flatMap(({ who, person, walking, left, top, width, height }) => {
            const answer = who !== HOST ? null : exchange ? () => { close(); exchange.setOpen(!exchange.open); } : onQuestion;
            return [
              <button
                key={who}
                type="button"
                className="scene-spot"
                data-who={who}
                {...(who === JOBS && machine && {
                  'data-machine': '', 'data-count': machine.count, 'data-share': machine.share, 'data-owner': machine.owner,
                  'data-moving': machine.moving, 'data-result': machine.result && (machine.result.stopped ? 'stopped' : 'done'),
                })}
                data-place={person?.place}
                data-walking={walking || undefined}
                data-bearing={person?.bearing}
                data-activity={person?.activity}
                aria-label={exchange && who === HOST ? `${describe(who).label}. ${exchange.open ? 'Put away' : 'Show'} what you said to each other` : answer && who === HOST ? `Answer ${name}` : describe(who).label}
                aria-pressed={answer ? undefined : pinned === who}
                // Whoever is drawn in front gets the press when one passes another.
                style={{ left, top, width, height, zIndex: figures.filter((other) => other.top < top).length }}
                onPointerEnter={(event) => {
                  if (event.pointerType === 'touch' || !window.matchMedia('(any-hover: hover)').matches) return;
                  seeFromHere();
                  setHovered(who);
                }}
                onPointerLeave={() => setHovered(null)}
                onFocus={({ currentTarget }) => {
                  if (!currentTarget.matches(':focus-visible')) return;
                  currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                  seeFromHere();
                  setHovered(who);
                }}
                onBlur={() => setHovered(null)}
                onClick={({ currentTarget }) => {
                  if (answer) { answer(); return; }
                  // Safari doesn't focus what it clicks, and Escape needs somewhere to start. A reply being written keeps its keyboard.
                  if (document.activeElement === document.body) currentTarget.focus({ preventScroll: true });
                  // The bubble or a shoulder can be tapped beside the job even when the worker's feet are behind it. Somebody on their way won't be there long.
                  if (pinned !== who && !walking) currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                  seeFromHere();
                  setHovered(null);
                  setPinned(pinned === who ? null : who);
                }}
              />,
              // Right after whoever it is about, so that Tab goes from them to its links.
              active?.who === who && !(who === HOST && exchange?.open) && (
                <div key="card" ref={cards} className="scene-cards">
                  <Card key={who} active={active} figures={figures} from={cardView} pinned={pinned === who}>{describe(who).card}</Card>
                </div>
              ),
            ];
          })}
        </div>
      </div>
      {exchange && fit && showing && (
        <Talk
          {...{ exchange, conversationId, name, still, ready, running, doing, host, frame, scroller, layWords, onOpenChat }}
          about={briefs?.[conversationId] && { look: briefs[conversationId].look, name: briefs[conversationId].name, onOpen: () => setAbout(conversationId) }}
          covered={about !== null}
          moon={world === 'moon'}
          busy={running && activity !== undefined}
          onManner={setManner}
        />
      )}
      {about !== null && briefs?.[about] && (
        <Sheet key={about} brief={briefs[about]} from={conversationId} moon={world === 'moon'} onOpenChat={() => (about === conversationId ? onOpenChat() : onOpenWorker(about))} onClose={() => setAbout(null)} />
      )}
      {place?.near?.alone && character?.canPromote && character.keepsake && showing && !exchange?.open && about === null && lostAt === null && roomHeight >= PROJECT_ROOM && (
        <MakeProjectPill name={name} onMake={onMakeProject} />
      )}
      {lostAt !== null && (
        <div role="status" className="scene-note scene-lost">
          Contact lost. This is how things stood at {new Date(lostAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </div>
      )}
      {ready && more > 0 && (onShowPanel
        ? <button type="button" className="scene-note scene-more" onClick={onShowPanel}>{more} more {more === 1 ? 'worker' : 'workers'} in the panel</button>
        : <div className="scene-note scene-more">{more} more {more === 1 ? 'worker' : 'workers'} in the panel</div>)}
    </div>
  );
}

/** Who somebody is, and what they are on. An older server knows nobody, and then it is only that. */
const Who = ({ brief, on, moon }: { brief: PersonBrief | undefined; on: string; moon: boolean }): JSX.Element => (brief
  ? <div className="scene-who"><Face look={brief.look} moon={moon} scale={2} /><span><strong>{brief.name}</strong><small>{on}</small></span></div>
  : <div className="scene-who"><strong>{on}</strong></div>);

const Ways = ({ brief, onChat, onAbout }: { brief: PersonBrief | undefined; onChat: () => void; onAbout: () => void }): JSX.Element => (
  <div className="scene-does">
    <button type="button" onClick={onChat}><MessageSquareText size={16} aria-hidden />Chat</button>
    {brief && <button type="button" onClick={onAbout} aria-label={`About ${brief.name}`}><UserRound size={16} aria-hidden />Character</button>}
  </div>
);

/** How far the dark behind Since your message reaches above it while a card is open: `--reach` in since.css. */
const LIST_SHADE = 24;

/** What someone is doing, next to them and clear of everyone else. */
function Card({ active, figures, from, pinned, children }: { active: Figure; figures: readonly Figure[]; from: { x: number; y: number }; pinned: boolean; children: ReactNode }): JSX.Element {
  const card = useRef<HTMLDivElement>(null);
  // Since your message grows and shrinks with what is in it.
  const [, placeAgain] = useReducer((n: number) => n + 1, 0);
  // The jobs' card changes size with whose are shown.
  useLayoutEffect(() => {
    if (active.who !== JOBS || !card.current?.querySelector('.press-jobs')) return;
    const size = new ResizeObserver(placeAgain);
    size.observe(card.current);
    return () => size.disconnect();
  }, [active.who]);
  const watched = useRef<{ list: Element; observer: ResizeObserver } | null>(null);
  useEffect(() => () => watched.current?.observer.disconnect(), []);
  useLayoutEffect(() => {
    const view = card.current?.closest('.scene-view'), scene = view?.parentElement;
    if (!card.current || !view || !scene) return;
    const { clientWidth: width, scrollWidth } = view;
    // A card with links on it ends above that list, where all of it can be reached.
    const over = pinned ? scene.parentElement?.querySelector(':scope > .since[data-page="lines"] > .since-column') ?? null : null;
    if (over !== (watched.current?.list ?? null)) {
      watched.current?.observer.disconnect();
      watched.current = over && { list: over, observer: new ResizeObserver(placeAgain) };
      watched.current?.observer.observe(watched.current.list);
    }
    const full = scene.clientHeight;
    const height = over ? Math.max(0, Math.min(full, over.getBoundingClientRect().top - scene.getBoundingClientRect().top - LIST_SHADE)) : full;
    const scrollHeight = view.scrollHeight - view.clientHeight + height;
    if (active.walking) {
      carryCard({ x: view.scrollLeft, y: view.scrollTop, width, height }, card.current, active);
      return;
    }
    // They may have stopped out of sight. It is placed as if the view had gone there with them.
    const along = (start: number, length: number, at: number, whole: number): number => (at >= start && at <= start + length ? start : Math.max(0, Math.min(at - length / 2, whole - length)));
    // Someone half behind the reply box or the list can still be tapped, and the view stays where it is.
    const glimpsed = active.top > from.y && active.top - active.height < from.y + full - 12;
    const room = { x: along(from.x, width, active.left, scrollWidth), y: glimpsed ? from.y : along(from.y, height, active.top, scrollHeight), width, height };
    // Somebody going past doesn't push it about.
    placeCard(room, card.current, active, figures.filter((figure) => !figure.walking));
  });
  return <div ref={card} role="status" className="scene-card" data-pinned={pinned || undefined}><div className="scene-body">{children}</div></div>;
}
