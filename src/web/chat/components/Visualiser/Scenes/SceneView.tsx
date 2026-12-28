import { type JSX, type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from 'react';
import { BookOpen, MessageSquareText } from 'lucide-react';
import type { DisconnectCause } from '@liggi/agent-ui-harness/client';
import type { SessionEvent } from '@liggi/agent-ui-harness/protocol';
import { workerWaitingOn, type WorkerCardState } from '@/types/worker-events';
import { drawnAs } from '@/utils/cast';
import { parseJson } from '@/utils/json';
import { useWatchWorkers } from '../../../hooks/useWorkers';
import { useConversationJobs, useNow } from '../../ConversationView/RunningJobsStrip';
import { WaitText, type WaitTextContext } from '../../InsightsPanel/WaitText';
import { workerStateLine } from '../../InsightsPanel/WorkersSection';
import { JobsHere, type Owner } from '../Jobs/JobsHere';
import { station, active as isLive } from '../Jobs/station';
import { useJustEnded } from '../Jobs/use-just-ended';
import { isMoving, JobSheetRow, sheetStateOf } from '../../shared/JobSheets';
import { jobName } from '../../shared/job-summary';
import { standing, type Bearing, type Station } from '../Crew/actors';
import type { Point } from '../Walking/ground';
import { keyOf, personIn, type Place } from '@/utils/project-places';
import { useConversations } from '../../../contexts/ConversationsContext';
import { useContactLost } from '../contact';
import { useCoverTranscript } from '../../../views/cover-transcript';
import { plain } from '../facts';
import { CLOSE, nearStations, stove } from '../Elsewhere/nook';
import { TINTS } from '../Elsewhere/tints';
import { stations as portStations } from '../Orbit/places';
import { foregroundDepth, plan, stations as quayStations } from '../Quayside/places';
import type { Exchange } from '../Talk/exchange';
import { Talk, type Manner } from '../Talk/Talk';
import { skyOf } from '../Talk/Letter';
import { EDGE, type Handwork, type Member } from '../Together/company';
import { newsFrom } from '../Together/news';
import { ACTIVITY_WORDS, lastGesture, onlySentOut, turnActivity } from './activity';
import { usePosed } from './use-posed';
import { usePress } from './use-press';
import { Doing, doingWords } from './Doing';
import { MakeProjectPill, type OnMakeProject } from '../Camp/MakeProject';
import { CAMP, tentAt } from '../Camp/places';
import { lift, pullBack, type PullBack, type Seen } from '../Camp/pull-back';
import { lastBook, readBook } from '../Character/books';
import { Journals, useJournals } from '../Character/Journals';
import { type Place as SheetPlace, Sheet } from '../Character/Sheet';
import { PersonCard } from '../Character/PersonCard';
import { useToast } from '../../Toast/Toast';
import { useKept } from '../Camp/use-kept';
import type { Character, PersonBrief } from '@/types/character';
import type { JournalPerson } from '@/types/journal';
import { hang, type Hanging } from './painter';
import { keepReady, onStill, stillOf, stopAhead } from './stills';
import { bearingOf, facesOf, placeWorkers, selfOf, type Briefs } from './people';
import { carryCard, placeCard, type Figure } from './place-card';
import { type Setting, type View, type Whereabouts, type World } from './scene';
import { mapOf, packOf, type PackMap } from '../Packs/pack';
import { ease } from '../Arrivals/ride';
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
  /** What to call whoever the conversation is with, from a server that gives them no name: a project's coordinator, or Claude, Codex or Gemini. */
  name: string;
  /** It is a project, rather than one assistant's conversation. */
  leads: boolean;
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
  workers: readonly WorkerCardState[];
  /** How many of their reports have not been seen to. */
  owed: number;
  references: WaitTextContext['references'];
  onOpenWorker: (conversationId: string, open?: 'chat') => void;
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
interface Fit extends Setting { zoom: number; x: number; y: number; width: number; height: number; column: number; /** Too short a screen for a giant over a full crew. */ low?: boolean }

/** Whoever the conversation is with. Its workers are 1 to 12, by who they are to look at. */
const HOST = 0;
/** Nobody: the mill or the receiver that a project's jobs run on, or the stove in somebody's own corner. */
const JOBS = 13;
/** With less of the picture than this, as over a phone's keyboard, the button to make a project would be over the person or the fire. The conversation's menu has it too. */
const PROJECT_ROOM = 400;
const placeName = (world: World): string => `${packOf(world)?.label ?? (world === 'moon' ? 'Moon' : 'Harbour')} view`;
/** A phone waking up reconnects within a moment; saying so each time would only flicker. */
const LOST_AFTER_MS = 3000;
/** The painter hears of a move only this often, in the canvas's pixels. It draws a little beyond the view, so what a swipe brings in is already moving. */
const SIGHT_STEP = 32;
const SIGHT_MARGIN = 8;

/** How far above the ground the tallest of the giants reaches, and how far down it everyone in a small crew stands. */
const GIANTS = { phone: { head: 22, foot: 306 }, desktop: { head: 88, foot: 262 } };
/** In the phone's harbour whoever comes ashore does so further down than that. */
const ASHORE = 334;
/** And how far down the lowest of a full crew does. */
const CROWD = 345;

const seenOf = ({ phone, zoom }: Fit, tent: Point): Seen => { const { padX, padY } = plan(phone); return { zoom, padX, padY, tent }; };

/** The whole of a drawing, landscape and all. */
const wholeOf = (phone: boolean): { width: number; height: number } => {
  const { width, height, padX, padY } = plan(phone);
  return { width: width + padX * 2, height: height + padY * 2 };
};

const stationsOf = (world: World, phone: boolean, near: Place['near']): readonly Station[] => (near ? nearStations(phone, near) : mapOf(world, phone)?.spots ?? (world === 'moon' ? portStations : quayStations)(phone));

/** Everyone there, from the top of the highest head to under the lowest feet, and where each one's feet are, in the drawing's own pixels. */
interface Crew { top: number; foot: number; feet: readonly Point[] }
/** Over the reply box, in screen pixels: a little air, or that and the button to what came since, which reaches 58 over it. In a low, wide view that button is in the corner (since.css), `CORNER` across with half a person beside it. */
const AIR = 10, CATCH_UP = 62, CORNER = 290;
const lowAndWide = (width: number, column: number): boolean => width >= 640 && column <= 480;
const underOf = ({ place, width, column }: Pick<Fit, 'place' | 'width' | 'column'>): number => (place?.near || lowAndWide(width, column) ? AIR : CATCH_UP);
/** How far down the picture has to be for everyone's feet to be clear of what is over it. */
const clearOf = (fit: Fit, { foot, feet }: Pick<Crew, 'foot' | 'feet'>, x: number, zoom: number): number => {
  const cornered = fit.place?.near || !lowAndWide(fit.width, fit.column) ? [] : feet.filter(([across]) => across * zoom - x > fit.width - CORNER);
  return Math.ceil(Math.max(foot * zoom + underOf(fit), ...cornered.map(([, down]) => down * zoom + CATCH_UP)) - fit.height);
};
/** How much more room somebody takes with what they have said on the edge of that bubble. */
const WORDS_TOO = { width: 14, height: 9 };
/** Somebody's height, and a bubble over them. */
const TALL = 32, BUBBLE = 27;

/** Everyone in the picture and clear of what is over it. The landscape goes first, then the head of whoever lives there, and only then are people drawn smaller. */
function keepCrew(world: World, fit: Fit, crew: Crew | null): Fit {
  const { phone, place, width, height } = fit, size = plan(phone), near = place?.near, whole = wholeOf(phone);
  const feet = size.padY + stationsOf(world, phone, near)[near?.kit ?? HOST][1] + 4, { top, foot } = crew ?? { top: feet - TALL, foot: feet };
  const room = height - underOf(fit), covers = Math.max(width / whole.width, height / whole.height);
  let { zoom } = fit;
  // Smaller than it was drawn is too small to stand back any further for the landscape.
  if (!near && zoom < 1) zoom = Math.max(zoom, Math.min(1, width / size.width, room / (foot - top + BUBBLE)));
  if (!near) zoom = Math.max(covers, Math.min(zoom, room / (foot - top)));
  const across = (): number => (zoom === fit.zoom ? fit.x : Math.round((size.padX + size.width / 2) * zoom - width / 2));
  // A world of its own may have people so far apart, up and down, that making room for those by the button puts others out at the top.
  if (crew && mapOf(world, phone) && clearOf(fit, crew, across(), zoom) > top * zoom) zoom = Math.max(covers, Math.min(zoom, (height - CATCH_UP) / (foot - top)));
  const x = across();
  const y = Math.max(Math.round(fit.y * zoom / fit.zoom), clearOf(fit, crew ?? { foot, feet: [] }, x, zoom));
  // With no room even so, whoever the conversation is with comes first.
  return { ...fit, zoom, x, y: Math.min(y, Math.max(Math.floor(top * zoom), Math.floor((feet - TALL) * zoom))) };
}

/** Goes by a full crew and not by who is there, so that the giant is the same size whoever comes. */
const isLow = ({ phone, place, width, height }: Fit): boolean => phone && place !== undefined && !place.near && (height - CATCH_UP) / Math.max(1, width / wholeOf(true).width) < GIANTS.phone.head + CROWD;
/** The place as it is drawn on this screen. */
const drawnAt = (place: Place | undefined, low?: boolean): Place | undefined => (place && !place.near && low ? { ...place, low } : place);

const fitTo = (world: World, width: number, height: number, column: number, place: Place | undefined, crew: Crew | null): Fit => keepCrew(world, layOut(world, width, height, column, place, crew?.foot), crew);
function layOut(world: World, width: number, height: number, column: number, place?: Place, lowest = 0): Fit {
  // By the column rather than the room left in it, so a growing composer never swaps one drawing for the other. Nor does a phone's keyboard.
  // A narrow view that is lower still, as beside a panel on a phone held sideways, has the wider one, where fewer people stand below others.
  const phone = width / column < (width < 480 ? 1.2 : 0.8);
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
    const { head, foot } = GIANTS[phone ? 'phone' : 'desktop'], rows = head + Math.max(phone && world === 'harbour' ? ASHORE : foot, lowest - size.padY) + 1;
    // On a phone what is over the bottom of the picture takes some of that height.
    const room = phone ? height - CATCH_UP : height, zoom = Math.max(covers, Math.min(width / ground.width, room / rows));
    // Any room left over goes to where people come in: the water with its boat in the harbour, and the sky on the Moon.
    const above = Math.max(0, room / zoom - rows) * (world === 'moon' ? 0.6 : 0.15);
    return { world, phone, place, zoom, width, height, column, x: Math.round((size.padX + size.width / 2) * zoom - width / 2), y: Math.round(Math.max(0, size.padY - head - above) * zoom) };
  }
  const snug = Math.max(covers, Math.min(width / ground.width, height / ground.height));
  // Whole device pixels keep the drawing even, where that barely changes the size.
  const even = Math.round(snug * window.devicePixelRatio) / window.devicePixelRatio;
  const zoom = even >= covers && Math.abs(even / snug - 1) < 0.012 ? even : snug;
  const middle = world === 'moon' ? 0.4 : 0.5;
  const open = mapOf(world, phone)?.open, y = Math.round(size.padY * zoom - Math.round((height - size.height * zoom) * middle));
  return {
    world, phone, place, zoom, width, height, column,
    x: Math.round(size.padX * zoom - Math.round((width - size.width * zoom) / 2)),
    y: open === undefined ? y : Math.min(y, Math.round((size.padY + open) * zoom)),
  };
}

/** How far under the feet of whoever is aboard the boat reaches, with its oars and wake, and how far past where they step off they are well on their way. */
const HULL = 22, ASHORE_BY = 10;
/** Short of the room it is given by less than this, in screen pixels, it is still in sight over the button, which begins lower than that. */
const SLIVER = 24;
const FOLLOW_MS = 900;
/** Where the view goes to have them in sight over the reply box while they come in. The landscape gives way for it, but nobody's head. */
function towards(fit: Fit, crew: Crew, map: PackMap): number {
  const low = (plan(fit.phone).padY + map.arrive.moored[1] + HULL) * fit.zoom + underOf(fit) - fit.height;
  return low - fit.y < SLIVER ? fit.y : Math.max(fit.y, Math.round(Math.min(low, crew.top * fit.zoom)));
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
export default function SceneView({ world, conversationId, place: given, character, briefs, name: unnamed, leads, ready, known, lost, running, events, note, pending, onQuestion, workers, owed, references, onOpenWorker, onOpenJob, onShowPanel, onFail, exchange, onOpenChat, onMakeProject }: SceneViewProps): JSX.Element {
  // They go by their own name wherever they have one. Which model they run on is the composer's to say.
  const name = briefs?.[conversationId]?.name ?? unnamed;
  const frame = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const cards = useRef<HTMLDivElement>(null);
  const picture = useRef<HTMLDivElement>(null);
  const hanging = useRef<Hanging>(null);
  const press = usePress(scroller);
  const [fit, setFit] = useState<Fit | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const [pinned, setPinned] = useState<number | null>(null);
  /** Time to get from somebody to the links on their card. */
  const grace = useRef<number | null>(null);
  const stay = (): void => { if (grace.current !== null) window.clearTimeout(grace.current); };
  const away = (): void => { stay(); grace.current = window.setTimeout(() => setHovered(null), LEAVE_MS); };
  useEffect(() => () => { if (grace.current !== null) window.clearTimeout(grace.current); }, []);
  /** The sheets that are open, each from the one before it. Only the last is up. `brief` is of somebody who isn't in the picture. */
  const [sheets, setSheets] = useState<{ session: string; brief?: PersonBrief; opensAt?: string | null; place?: SheetPlace & { name: string } }[]>([]);
  const sheet = sheets.at(-1), about = sheet?.session ?? null, setAbout = (session: string | null): void => setSheets(session === null ? [] : [{ session }]);
  /** Whether the list of everybody with a journal is open. It stays under a sheet opened from it. */
  const [listing, setListing] = useState(false), listed = about !== null && listing;
  const journals = useJournals(leads ? conversationId : null, listing && about === null, briefs);
  // What was open is of the project it was opened in.
  const [openIn, setOpenIn] = useState(conversationId);
  if (openIn !== conversationId) { setOpenIn(conversationId); setSheets([]); setListing(false); }
  const { showToast } = useToast();
  const now = useNow(30_000);
  const place = given ?? undefined, placeKey = keyOf(place), placed = given !== undefined;
  const all = useConversationJobs(conversationId);
  const jobs = all.filter((job) => !job.service && isLive(job));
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
    return [who, { who, place, bearing, activity: bearing === 'working' ? doing ?? 'work' : undefined, fresh: isNew(worker) || undefined, ...selfOf(briefs?.[worker.worker]) }];
  }));
  const bearing: Bearing = asking ? 'asking' : running ? 'working' : pending || out > 0 ? 'waiting' : 'resting';
  const [manner, setManner] = useState<Manner>({});
  // There is only the one spot in somebody's own corner, and it is near enough.
  const { talk, unheard, over } = exchange ? manner : {} as Manner;
  crew.set(HOST, { who: HOST, place: place?.near ? place.near.kit : over ? EDGE : HOST, bearing, activity: bearing === 'working' ? activity ?? 'work' : undefined, free: (free && !asking && !over) || undefined, talk, unheard, habit: character?.habit, animal: place?.dweller, ...selfOf(briefs?.[conversationId]) });
  const faces = facesOf(briefs, conversationId, at);

  const people = ready ? crew : new Map<number, Member>();
  const keepsake = useKept(character, { known: known && ready, place, workers: workers.length, watched: watchedSince.current !== null });

  const news = watchedSince.current !== null ? newsFrom(events, new Map([...at].map(([look, { worker }]) => [worker.worker, look])), watchedSince.current) : [];
  const gestured = watchedSince.current !== null ? [{ who: HOST, last: lastGesture(events, watchedSince.current) }, ...[...at].map(([who, { station }]) => ({ who, last: station.gesture }))] : [];
  const reduced = useSyncExternalStore(watchMotion, () => window.matchMedia(REDUCED).matches);
  const handwork = usePosed(gestured.flatMap(({ who, last }): Handwork[] => (last && last.at >= watchedSince.current! ? [{ who, ...last }] : [])), reduced);

  // Everyone stays put while the composer grows, unless it would cover someone. Someone who has moved the view keeps what they moved it to.
  const laid = useRef<Fit | null>(null);
  const crewAt = useRef<Crew | null>(null);
  const opened = useRef({ x: 0, y: 0 });
  /** Where it was last heard to be. As the reply box shrinks, WebKit can cut the view's own position short for a moment, which is nobody moving it. */
  const heard = useRef({ x: 0, y: 0 });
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
    // One along the edge of the view stays there.
    const docked = cards.current?.querySelector<HTMLElement>('.scene-card[data-docked]');
    if (docked) docked.style.translate = `${view.scrollLeft}px ${view.scrollTop - skyOf(view)}px`;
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
    const moved = same !== null && Math.hypot(heard.current.x - opened.current.x, heard.current.y - opened.current.y) > 2;
    const clear = !same || !crewAt.current || (clearOf({ ...same, height }, crewAt.current, same.x, same.zoom) <= same.y + 1 && crewAt.current.top * same.zoom - same.y >= -1);
    if (same && (moved ? wholeOf(same.phone).height * same.zoom >= height : same.column === column && height <= same.height && clear)) {
      lookAround();
      return;
    }
    const next = fitTo(world, width, height, column, place, crewAt.current);
    // What a keyboard or a growing reply takes of it later doesn't make it another screen.
    next.low = last?.phone === next.phone && last.width === width && keyOf(last.place) === placeKey ? last.low : isLow(next);
    // Too short a view for everyone fits no better a second time.
    if (same && !moved && JSON.stringify(next) === JSON.stringify(same)) {
      lookAround();
      return;
    }
    const scaled = (from: number, length: number): number => (from + length / 2) * next.zoom / same!.zoom - length / 2;
    kept.current = moved && next.phone === same.phone ? { x: scaled(heard.current.x, width), y: scaled(heard.current.y, height) } : null;
    laid.current = next;
    setFit(laid.current);
  }, [world, placed, place, placeKey, lookAround]);
  /** The camp as it was, over the project it is becoming. */
  const leaving = useRef<PullBack | null>(null);
  /** The other world as it was, until this one is on the screen. */
  const held = useRef<HTMLCanvasElement | null>(null);
  const wasIn = useRef(world);
  /** The world whose own picture was last up. */
  const lastUp = useRef<World | null>(null);
  const camp = useRef<{ alone: boolean; tent: (phone: boolean) => Point } | null>(null);
  // Before anything below lays out the new place, while the canvas and the view are still the camp's.
  useLayoutEffect(() => {
    const was = camp.current, last = laid.current, view = scroller.current, drawn = hanging.current?.canvas;
    camp.current = place ? { alone: place.near?.alone === true, tent: (phone) => (place.near ? CAMP[phone ? 'phone' : 'desktop'].tent : tentAt(world === 'moon', phone)) } : null;
    if (wasIn.current !== world) {
      wasIn.current = world;
      // Changing its mind on the way leaves the last whole picture up.
      if (last && view && drawn && lastUp.current === last.world && !held.current && !document.hidden) held.current = lift(view, drawn, last.zoom);
    }
    if (!was?.alone || !place?.camp || place.near || !last || !view || !drawn || reduced || document.hidden) return;
    leaving.current?.drop();
    leaving.current = pullBack(view, drawn, seenOf(last, was.tent(last.phone)));
  // `placeKey` says all there is to say about `place`.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placeKey, world]);
  useEffect(() => () => { leaving.current?.drop(); held.current?.remove(); }, []);

  /** Lays out what is said again, for the room there is now. */
  const layWords = useRef<(() => void) | null>(null);
  useCoverTranscript(frame, useCallback(() => { refit(); layWords.current?.(); }, [refit]));
  useLayoutEffect(() => {
    const view = scroller.current;
    if (!fit || !view) return;
    view.scrollTo(fit.x, fit.y);
    opened.current = { x: view.scrollLeft, y: view.scrollTop };
    if (kept.current) view.scrollTo(kept.current.x, kept.current.y);
    heard.current = { x: view.scrollLeft, y: view.scrollTop };
    setCardView({ x: view.scrollLeft, y: view.scrollTop });
    lookAround();
  }, [fit, lookAround]);

  const lostAt = useContactLost(lost, LOST_AFTER_MS);

  const [drawn, setDrawn] = useState<Setting | null>(null);
  /** Where everyone is in the last picture. */
  const [whereabouts, setWhereabouts] = useState<Whereabouts[]>([]);
  /** The last picture that is known to have reached the screen. */
  const [onScreen, setOnScreen] = useState<Setting | null>(null);
  const [inSight, setInSight] = useState(true);
  const failed = useRef(onFail);
  failed.current = onFail;
  useLayoutEffect(() => {
    const box = picture.current!;
    let it: Hanging;
    try {
      const drew = (setting: Setting, now: Whereabouts[]): void => { setDrawn(setting); setWhereabouts(now); };
      it = hang({ drawn: drew, moved: setWhereabouts, up: (setting, sky) => { setOnScreen(setting); scroller.current?.style.setProperty('--scene-sky', sky); }, failed: (error) => failed.current(error) });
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
  const shown = pinned ?? hovered;
  /** Whose card is up, if any is. Somebody's gives way to their sheet, and the coordinator's to their bubble. */
  const carded = shown === null || (shown === HOST && exchange?.open) || (about !== null && faces.has(shown)) ? null : shown;
  const marked = carded !== null && faces.has(carded) ? carded : undefined;
  const view = laidOut && sight ? JSON.stringify({ world, machine, marked, phone: fit.phone, place: drawnAt(place, fit.low), people: [...people.values()].sort((a, b) => a.who - b.who), running: jobsMoving, landed: workers.length > 0, news, owed, handwork, keeps: keepsake.keeps, brings: keepsake.brings, crop: sight } satisfies View) : null;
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
  /** Who is on the way in, in a world of its own. */
  const [coming, setComing] = useState<readonly number[]>([]);
  const map = fit ? mapOf(world, fit.phone) : undefined;
  useLayoutEffect(() => {
    const fresh = map && watching ? [...people.values()].filter((person) => person.fresh).map(({ who }) => who) : [];
    const still = coming.filter((who) => {
      const at = whereabouts.find((it) => it.who === who);
      return people.has(who) && (!at || at.walking && at.y > map!.arrive.shore[1] - ASHORE_BY);
    });
    if (fresh.length || still.length < coming.length) setComing([...new Set([...still, ...fresh])]);
  // `view` says all there is to say about `people`.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, watching, map, coming, whereabouts]);
  useLayoutEffect(() => {
    if (!known || !ready || view === null) return;
    broughtBy.current ??= new Map();
    for (const worker of workers) broughtBy.current.set(worker.worker, cameAt(worker));
  });
  useLayoutEffect(() => {
    if (!fit) return;
    const stations = stationsOf(world, fit.phone, place?.near);
    const { padX, padY } = plan(fit.phone);
    const feet = [...crew.values()].map((person): Point => {
      const [x, y] = stations[person.who === HOST ? place?.near?.kit ?? HOST : person.place], [across, down] = standing(person, fit.phone, world === 'moon', mapOf(world, fit.phone));
      return [padX + x + across, padY + y + down + 2];
    });
    const downs = feet.map(([, down]) => down);
    crewAt.current = { top: Math.min(...downs) - TALL, foot: Math.max(...downs), feet };
    refit();
  });

  const close = (): void => { stay(); setPinned(null); setHovered(null); };
  const seeFromHere = (): void => { if (scroller.current) setCardView({ x: scroller.current.scrollLeft, y: scroller.current.scrollTop - skyOf(scroller.current) }); };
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
  // A short screen has no room for where people come in, so the view goes down to them and back. Not while something is open, or once the user has moved it.
  const follows = map && coming.length > 0, busy = shown !== null || sheet !== undefined || exchange?.open === true;
  useEffect(() => {
    const view = scroller.current;
    if (!view || !fit || !map || !crewAt.current || busy || reduced) return;
    const from = opened.current.y, moved = (): boolean => Math.hypot(view.scrollLeft - opened.current.x, view.scrollTop - opened.current.y) > 2;
    const to = Math.min(follows ? towards(fit, crewAt.current, map) : fit.y, view.scrollHeight - view.clientHeight);
    if (Math.abs(to - from) <= 2 || moved()) return;
    let frame = 0;
    const began = performance.now(), step = (at: number): void => {
      if (moved()) return;
      const done = Math.max(0, at - began) / FOLLOW_MS;
      view.scrollTo(view.scrollLeft, from + (to - from) * ease(done));
      opened.current = heard.current = { x: view.scrollLeft, y: view.scrollTop };
      if (done < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [follows, busy, fit, map, reduced]);
  const jobRows = (list: typeof jobs): ReactNode => list.length > 0 && (
    <div className="scene-jobs">
      {list.map((job) => (
        <JobSheetRow key={`${job.session}:${job.label}`} job={job} now={now} place="worker" pace testId="scene-job" onOpen={pinned !== null ? onOpenJob : undefined} />
      ))}
    </div>
  );

  /** From somebody's card to their sheet, which gives the focus back to them when it closes. */
  const openAbout = (who: number, session: string): void => {
    frame.current?.querySelector<HTMLElement>(`.scene-spot[data-who="${who}"]`)?.focus({ preventScroll: true });
    close();
    setAbout(session);
  };
  /** From one sheet to that of somebody named on it, or from the list of journals without a `place`. They may have left the picture. Their page is asked for first, and says what they look like. */
  const visit = useRef(0);
  // Once anything else is opened or closed, a page still being asked for is no longer wanted.
  useLayoutEffect(() => { visit.current += 1; }, [sheets, listing, conversationId]);
  const onVisit = async ({ characterId, conversationId: session, name: called }: JournalPerson, opensAt: string | null, place?: SheetPlace & { name: string }): Promise<void> => {
    const here = Object.entries(briefs ?? {}).find(([, brief]) => brief.characterId === characterId)?.[0], mine = ++visit.current;
    try {
      const brief = here === undefined ? lastBook(characterId, conversationId) ?? await readBook(characterId, conversationId) : undefined;
      if (visit.current !== mine) return;
      const next = { session: here ?? session, brief, opensAt };
      setSheets((all) => (!place ? [next] : all.length ? [...all.slice(0, -1), { ...all.at(-1)!, place }, next] : all));
    } catch {
      if (visit.current === mine) showToast({ title: `${called}’s page couldn’t be opened`, type: 'error' });
    }
  };
  /** Somebody's card. A server from before people had names says only what they are on. */
  function describePerson(who: number, session: string, { on, role, state, progress, work = [], onChat }: { on: string; /** What they are to the user, for whoever the conversation is with. */ role?: string; state: string; progress: ReactNode; work?: typeof jobs; onChat: () => void }): Described {
    const brief = briefs?.[session];
    if (!brief) return { label: `${on}, ${state}`, card: <><strong>{on}</strong>{progress}{jobRows(work)}{pinned !== null && <button type="button" className="person-chat" onClick={onChat}><MessageSquareText size={16} aria-hidden />Chat</button>}</> };
    return {
      label: role ? `${brief.name}, ${role}, ${state}` : `${on}, ${brief.name}, ${state}`, person: true, progress,
      card: <PersonCard {...{ brief, on, role, progress, now, onChat, onOpenJob }} from={conversationId} moon={world === 'moon'} jobs={work} onAbout={() => openAbout(who, session)} />,
    };
  }
  function describe(who: number): Described {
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
        label: `${tickets.length > 1 ? `${tickets.length} jobs` : jobName(tickets[0])}, ${names}`,
        card: <JobsHere jobs={tickets} owner={owner} now={now} moon={world === 'moon'} onOpen={pinned === JOBS ? onOpenJob : undefined} />,
      };
    }
    if (who === JOBS) return { label: `Jobs: ${jobs.map(jobName).join(', ')}`, card: jobRows(jobs) };
    if (who === HOST) {
      const state = asking ? 'Waiting for your answer'
        : running ? doingWords(activity ?? 'work', plain(note) || null)
        : pending ?? (out > 0 ? `Waiting for ${out === 1 ? 'a worker' : `${out} workers`}` : 'Waiting for the next message');
      return describePerson(who, conversationId, { on: name, role: leads ? 'Project lead' : character === null ? 'Part of a project' : 'Your AI assistant', state, progress: running && !asking ? <Doing activity={activity ?? 'work'} line={plain(note) || null} /> : <span>{state}</span>, onChat: onOpenChat });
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
    const progress = doing ? <Doing activity={doing} line={worker.activity} /> : <span>{words === 'Waiting' && wait
          ? <>{worker.waitPhrase ? 'Waiting for' : 'Waiting on'} <WaitText text={wait} workers={workers} coordinatorId={conversationId} references={references} onOpenSession={onOpenWorker} /></>
          : words}</span>;
    const work = jobs.filter((job) => job.session === worker.worker);
    return { reported: !doing && words === 'Reported', ...describePerson(who, worker.worker, {
      on: worker.task, state: doing ? doingWords(doing, worker.activity) : words, progress, work, onChat: () => onOpenWorker(worker.worker, 'chat'),
    }) };
  }

  const showing = laidOut && drawn?.world === world && drawn.phone === fit.phone && keyOf(drawn.place) === keyOf(drawnAt(place, fit.low));
  const whole = fit && wholeOf(fit.phone);
  const arrived = showing && onScreen?.world === world;
  useLayoutEffect(() => {
    if (!arrived) return;
    lastUp.current = world;
    held.current?.remove();
    held.current = null;
  }, [arrived, world]);
  const ground = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!showing || !fit || !leaving.current || !ground.current) return;
    leaving.current.to(ground.current, seenOf(fit, tentAt(world === 'moon', fit.phone)));
    leaving.current = null;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showing]);
  // The place itself comes up with its name. Then whoever is there comes into it.
  const stillBox = useRef<HTMLCanvasElement>(null), phone = fit?.phone, low = fit?.low;
  const [stillFor, setStillFor] = useState(''), up = useRef(false);
  up.current = showing;
  useLayoutEffect(() => {
    if (!laidOut || phone === undefined || !place) return;
    const put = (): void => {
      const canvas = stillBox.current, picture = stillOf({ world, phone, place: drawnAt(place, low) });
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
  }, [laidOut, world, phone, low, placeKey]);
  const hasStill = phone !== undefined && stillFor === `${world} ${phone} ${placeKey}`;
  const { conversations } = useConversations(), near = usePlacesNear(conversationId, workers, conversations);
  useLayoutEffect(() => { if (!showing) stopAhead(); }, [showing]);
  useEffect(() => {
    if (showing && phone !== undefined) keepReady(near.map((it) => ({ ...it, phone, place: drawnAt(it.place, low) })), reduced);
  }, [showing, phone, low, near, reduced]);
  const water = fit ? foregroundDepth(fit.phone) * fit.zoom : 0;
  const onPicture = ({ phone, zoom }: Fit, { x, y }: { x: number; y: number }): { left: number; top: number } => {
    const { padX, padY } = plan(phone);
    return { left: (padX + x) * zoom, top: (padY + y + 2) * zoom };
  };
  const figures: (Figure & { person?: Member })[] = !showing ? [] : [
    ...whereabouts.flatMap(({ who, walking, bubble: carried, ...at }) => {
      const person = people.get(who);
      if (!person) return [];
      const bubble = walking ? carried : person.activity !== undefined || person.bearing === 'asking' || person.unheard;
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
  const readingAbout = about === null ? undefined : about === conversationId ? HOST : [...at].find(([, session]) => session.worker.worker === about)?.[0];
  const doing = plain(note) || (activity ? ACTIVITY_WORDS[activity] : null);
  return (
    <div
      ref={frame}
      className="scene"
      role="region"
      aria-label={placeName(world)}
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
      {/* A click rather than a press, so that moving the picture leaves what is open. On the view, as there can be sky over the picture. */}
      <div ref={scroller} className="scene-view" onScroll={({ currentTarget: view }) => { heard.current = { x: view.scrollLeft, y: view.scrollTop }; lookAround(); }}
        onClick={(event) => {
          const began = press.current;
          if (!began || (event.target as Element).closest('button, .scene-card') || began.dragged(event)) return;
          if (began.spot) { began.spot.click(); return; }
          // One thing at a time, as with Escape: a card is over what was said.
          if (pinned === null && !began.spent) exchange?.setOpen(false);
          close();
        }}>
        <div
          ref={ground}
          className="scene-ground"
          style={fit && whole ? {
            // Until there is a picture on the screen. Past the end of one is the dark it fades to.
            background: place && !arrived && !hasStill ? TINTS[place.country] : undefined,
            width: whole.width * fit.zoom,
            height: whole.height * fit.zoom,
            // Only pan as far as the water goes, or as where it opens, unless the dock needs the
            // entire margin as well to let the lowest worker come into view.
            paddingBottom: `calc(max(clamp(var(--dock-height) - ${plan(fit.phone).padY * fit.zoom}px, ${water}px, var(--dock-height)), ${fit.y + fit.column - whole.height * fit.zoom}px) + var(--talk-room, 0px))`,
          } : undefined}
        >
          <div className="scene-picture" aria-hidden hidden={!hasStill} style={fit && whole ? { height: whole.height * fit.zoom + water } : undefined}><canvas ref={stillBox} /></div>
          <div ref={picture} className="scene-picture" data-over={hasStill || undefined} aria-hidden hidden={!showing}
            style={fit && whole ? { height: whole.height * fit.zoom + water } : undefined} />
          {figures.flatMap(({ who, person, walking, left, top, width, height }) => {
            const answer = who !== HOST ? null : exchange ? () => { close(); exchange.setOpen(!exchange.open); } : onQuestion;
            const summary = describe(who);
            // What they have said is on the edge of the bubble while they work (`wordsToo`), and pressing it is pressing them. Their card and their speech stay where they were.
            const [wider, taller] = person?.unheard && person.activity ? [WORDS_TOO.width * fit!.zoom, WORDS_TOO.height * fit!.zoom] : [0, 0];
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
                data-unread={person?.unheard || undefined}
                aria-label={exchange && who === HOST ? `${summary.label}. ${exchange.open ? 'Put away' : 'Show'} what you said to each other` : answer && who === HOST ? `Answer ${name}` : summary.label}
                data-marked={marked === who || undefined}
                aria-pressed={answer ? undefined : pinned === who}
                // Whoever is drawn in front gets the press when one passes another.
                style={{ left, top, width: width + wider, height: height + taller, zIndex: figures.filter((other) => other.top < top).length }}
                onPointerEnter={(event) => {
                  if (event.pointerType === 'touch' || !window.matchMedia(HOVERS).matches) return;
                  stay();
                  seeFromHere();
                  setHovered(who);
                }}
                onPointerLeave={() => (summary.person ? away() : setHovered(null))}
                onFocus={({ currentTarget }) => {
                  if (!currentTarget.matches(':focus-visible')) return;
                  currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                  seeFromHere();
                  setHovered(who);
                }}
                onBlur={({ relatedTarget }) => {
                  // Safari takes the focus off somebody before it sends a click on a card, and doesn't say where it went.
                  if (summary.person && (hovered !== who || cards.current?.contains(relatedTarget) || cards.current?.querySelector('.scene-card:hover'))) return;
                  setHovered(null);
                }}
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
              active?.who === who && carded === who && (
                <div key="card" ref={cards} className="scene-cards"
                  onPointerEnter={summary.person && pinned === null ? stay : undefined}
                  onPointerLeave={summary.person && pinned === null ? away : undefined}
                  onBlur={({ currentTarget, relatedTarget }) => { if (summary.person && !currentTarget.contains(relatedTarget) && !currentTarget.querySelector('.scene-card:hover')) setHovered(null); }}>
                  <Card key={who} person={summary.person} zoom={fit!.zoom} active={active} figures={figures} from={cardView} pinned={pinned === who}>{summary.card}</Card>
                </div>
              ),
            ];
          })}
        </div>
      </div>
      {exchange && fit && showing && (
        <Talk
          {...{ exchange, conversationId, name, still, ready, running, doing, host, frame, scroller, layWords, onOpenChat }}
          about={briefs?.[conversationId] && { look: drawnAs(briefs[conversationId]), name: briefs[conversationId].name, onOpen: () => setAbout(conversationId) }}
          covered={about !== null || listing}
          moon={world === 'moon'}
          busy={running && activity !== undefined}
          onManner={setManner}
        />
      )}
      {sheet && about !== null && (briefs?.[about] ?? sheet.brief) && (
        <Sheet key={`${sheets.length}:${about}`} brief={(briefs?.[about] ?? sheet.brief)!} from={conversationId} moon={world === 'moon'}
          opensAt={sheet.opensAt} place={sheet.place} opener={(sheet.place ?? sheets.at(-2)?.place)?.opener} back={sheets.length > 1 ? { name: sheets.at(-2)!.place!.name, go: () => setSheets((all) => all.slice(0, -1)) } : listing ? { name: 'Journals', go: () => setSheets([]) } : undefined}
          onVisit={(person, opensAt, place) => { void onVisit(person, opensAt, place); }}
          session={about} {...(readingAbout === undefined || !people.has(readingAbout) ? { progress: null } : (({ progress, reported }) => ({ progress, reported }))(describe(readingAbout)))}
          onOpenChat={() => (about === conversationId ? onOpenChat() : onOpenWorker(about, 'chat'))} onClose={() => { close(); setAbout(null); setListing(false); }} />
      )}
      {listing && <Journals people={journals} moon={world === 'moon'} behind={listed} onOpen={(who) => onVisit(who, null)} onClose={() => { close(); setListing(false); }} />}
      {journals.length > 0 && !listing && about === null && !exchange?.open && lostAt === null && showing && (
        <button type="button" className="scene-journals" onClick={(event) => { event.currentTarget.focus({ preventScroll: true }); close(); setListing(true); }}><BookOpen size={17} aria-hidden />Journals</button>
      )}
      {place?.near?.alone && character?.canPromote && character.keepsake && showing && !exchange?.open && about === null && !listing && lostAt === null && roomHeight >= PROJECT_ROOM && (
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

/** Someone in the picture, in words and on a card. `person` when it is about somebody known, whose links can be used without choosing them, and `reported` when their report is all there is to say of now. */
interface Described { label: string; card: ReactNode; person?: boolean; progress?: ReactNode; reported?: boolean }
/** Long enough to cross the gap to a card, or a corner of somebody else. */
const LEAVE_MS = 360;

/** How far the dark behind Since your message reaches above it while a card is open: `--reach` in since.css. */
const LIST_SHADE = 24;

/** Somebody's card goes beside them where the view is at least this big. In a smaller one that would be over the others, so it goes along the top or, over somebody there, the bottom. In a low, wide one, as on a phone held sideways, it takes the side they are not on. */
const BESIDE = { width: 600, height: 300 };
/** Somebody can be pointed at without being chosen. */
const HOVERS = '(any-hover: hover)';
/** The arrow over whoever a card is about, and their hair, in the picture's own pixels. */
const MARK = 17;

/** What someone is doing, next to them and clear of everyone else. */
function Card({ active, zoom, figures, from, pinned, children, person }: { active: Figure; zoom: number; figures: readonly Figure[]; from: { x: number; y: number }; pinned: boolean; children: ReactNode; person?: boolean }): JSX.Element {
  const card = useRef<HTMLDivElement>(null);
  // Since your message grows and shrinks with what is in it.
  const [, placeAgain] = useReducer((n: number) => n + 1, 0);
  // The jobs' card changes size with whose are shown, and somebody's when what they did before comes in.
  useLayoutEffect(() => {
    if (!card.current || !(person || (active.who === JOBS && card.current.querySelector('.press-jobs')))) return;
    const size = new ResizeObserver(placeAgain);
    size.observe(card.current);
    return () => size.disconnect();
  }, [active.who, person]);
  const watched = useRef<{ list: Element; observer: ResizeObserver } | null>(null);
  useEffect(() => () => watched.current?.observer.disconnect(), []);
  useLayoutEffect(() => {
    const view = card.current?.closest('.scene-view'), scene = view?.parentElement;
    if (!card.current || !view || !scene) return;
    const { clientWidth: width, scrollWidth } = view;
    // A card with links on it ends above that list, where all of it can be reached.
    const over = person || pinned ? scene.parentElement?.querySelector(':scope > .since[data-page="lines"] > .since-column') ?? null : null;
    if (over !== (watched.current?.list ?? null)) {
      watched.current?.observer.disconnect();
      watched.current = over && { list: over, observer: new ResizeObserver(placeAgain) };
      watched.current?.observer.observe(watched.current.list);
    }
    const full = scene.clientHeight;
    const height = over ? Math.max(0, Math.min(full, over.getBoundingClientRect().top - scene.getBoundingClientRect().top - LIST_SHADE)) : full;
    // Never undefined, with which toggleAttribute turns it on and off by turns.
    const docked = person === true && (width < BESIDE.width || full < BESIDE.height);
    card.current.toggleAttribute('data-docked', docked);
    if (docked) {
      const half = full < BESIDE.height && width >= 480, wide = Math.min(436, half ? Math.max(300, width / 2 - 24) : width - 16);
      const left = !half ? (width - wide) / 2 : active.left - from.x > width / 2 ? 8 : width - wide - 8;
      Object.assign(card.current.style, { top: '8px', left: `${Math.round(left)}px`, width: `${wide}px`, maxWidth: '', minWidth: '', translate: `${view.scrollLeft}px ${view.scrollTop - skyOf(view as HTMLElement)}px` });
      card.current.style.setProperty('--room', `${Math.max(44, height - 25)}px`);
      const above = active.top - active.height - MARK * zoom - from.y, below = height - (active.top - from.y);
      // Under a pointer it leaves them clear, so that a click is on them and not on its Chat. What doesn't fit then scrolls.
      if (!half && window.matchMedia(HOVERS).matches) card.current.style.setProperty('--room', `${Math.max(44, Math.min(height - 25, Math.max(above - 10, below - 16) - 9))}px`);
      const tall = card.current.offsetHeight;
      if (!half && above < tall + 10 && below > above) card.current.style.top = `${Math.max(8, height - tall - 8)}px`;
      return;
    }
    card.current.style.translate = '';
    const scrollHeight = view.scrollHeight - view.clientHeight + height;
    const marked = person ? { ...active, height: active.height + MARK * zoom } : active;
    if (active.walking) {
      carryCard({ x: view.scrollLeft, y: view.scrollTop, width, height }, card.current, marked);
      return;
    }
    // They may have stopped out of sight. It is placed as if the view had gone there with them.
    const along = (start: number, length: number, at: number, whole: number): number => (at >= start && at <= start + length ? start : Math.max(0, Math.min(at - length / 2, whole - length)));
    // Someone half behind the reply box or the list can still be tapped, and the view stays where it is.
    const glimpsed = active.top > from.y && active.top - active.height < from.y + full - 12;
    const room = { x: along(from.x, width, active.left, scrollWidth), y: glimpsed ? from.y : along(from.y, height, active.top, scrollHeight), width, height };
    // Somebody going past doesn't push it about.
    placeCard(room, card.current, marked, figures.filter((figure) => !figure.walking).map((figure) => (figure.who === active.who ? marked : figure)));
  });
  const body = useRef<HTMLDivElement>(null);
  /** Whether some of it is further down. A scrollbar says so only on some computers. */
  const markMore = (): void => { const it = body.current; it?.toggleAttribute('data-more', it.scrollHeight - it.clientHeight - it.scrollTop > 4); };
  // After it has been given its room, above.
  useLayoutEffect(markMore);
  return <div ref={card} role={person ? 'group' : 'status'} className="scene-card" data-person={person || undefined} data-pinned={pinned || undefined}><div ref={body} className="scene-body" onScroll={markMore}>{children}</div></div>;
}
