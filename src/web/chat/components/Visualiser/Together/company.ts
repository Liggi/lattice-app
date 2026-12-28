/**
 * Everyone on the scene as a crew: where each of them is, what they are in the
 * middle of, and who goes to whom.
 *
 * Two kinds of thing happen here. A message that was really sent, or a report
 * that really came in, has somebody carry it across: the coordinator takes a
 * direction to a worker, and a worker brings a report to the table. Everything
 * else only passes the time truthfully. The coordinator looks in on people
 * while it waits for them, and people at work fetch and carry for it. None of
 * it holds anything up. The work goes on in the meantime, and the cards say how
 * things stand.
 *
 * Nobody is ever pushed aside. A walk is planned round everybody else's before
 * it starts, and somebody with no clear way stays where they are and tries
 * again.
 */
import { APART_SECONDS, GREETING, berthOf, clearAt, footings, rideAt, seatAt, type Ride } from '../Arrivals/ride';
import { standing, toolFor, type Act, type Activity, type Bearing, type Face, type Part, type Talk } from '../Crew/actors';
import type { Ground, Point } from '../Walking/ground';
import { chartOf, findWay, near, type Chart } from '../Walking/route';
import { andThen, bodyAt, cutAt, prepend, schedule, STEP, stepAcross, stepAt, TICKS, waysTo, whereIs, type Trip, type Walker, type Way } from '../Walking/trip';
import { stepFor, viewsOf, type View } from '../Walking/steps';
import { PACES, type Burst, type Deed, type Doing, type Gait, type Leg, type Pause, type Thing } from './deeds';
import { counterOf, dropOf, ERRANDS, hauntsOf, type Haunt } from './haunts';
import { CATCHES, LANDS_AT, LASTS, PACKS, POSED } from './lasts';
import { FLIES, hasCourier, type Flight } from '../Deskwork/fleet';
import { RELEASES, sideFor, wouldOverlap } from '../Deskwork/places';
import { doorAt, keepAt } from '../Camp/places';
import type { Belonging } from '../Belongings/kinds';
import type { Habit } from '@/types/character';
import type { Dweller } from '@/utils/project-places';
import { isGesture, isSent, type Gestured, type Sent } from '@/utils/work-gestures';

/**
 * `who` is how they look, and stays theirs. `place` is where the work puts
 * them. `fresh` is for one sent out while somebody watched, and `free` for
 * whoever sent them, while nothing keeps them at the table. `talk` is what
 * they are in the middle of with the user, and `unheard` that they have said
 * something the user hasn't opened.
 */
export interface Member { who: number; place: number; bearing: Bearing; activity?: Activity; fresh?: boolean; free?: boolean; talk?: Talk; unheard?: boolean; /** Theirs from the start. */ habit?: Habit; animal?: Dweller; /** Who they look like in every project. */ look?: number; /** What they have come to carry. */ carries?: readonly Belonging[]; /** They and whoever the conversation is with know one another. */ familiar?: boolean; /** Familiar, and with none of what they carry for this. */ withNothing?: boolean; /** When they last really went back to something they carry. `blank` is when what it was of is gone. */ consulted?: Consulted }
export interface Consulted { at: number; uses: Belonging; blank?: boolean }
/** Something that has just come to stay on the table or the stump. From a camp it comes with them, and in a project that starts as one it is the first thing they do. */
export interface Bringing { id: string; how: 'camp' | 'founded' | 'earned'; what: 'carving' | 'light' }
/** Something that really happened while somebody watched. `who` is how the worker looks. */
export interface News { seq: number; kind: 'report' | 'brief'; who: number }

/** Something somebody really did that shows in their hands. `who` is how they look. */
export interface Handwork extends Gestured { who: number }

/** Whoever the conversation is with. */
const HOST = 0;
const NOWHERE = -1;
/** Nearer the user, where they come to talk to them. */
export const EDGE = 13;
/** How far into it they are in a picture that doesn't move, in seconds. */
const TALK_STILL = 1.1;
/** Nobody sets off on something of their own that they would have to wait longer than this for. */
const SOON = TICKS * 8;
const seconds = (n: number): number => Math.round(n * TICKS);

/** To put down what they have and look round before going to another place, and from the last footfall to turning to the work. */
const READY = seconds(PACKS);
const CLOSING = 3;
const OPEN_SECONDS = 0.8;
/** How long each of the two who meet takes over it, and how far ahead the newcomer is let go before the other follows. */
const WORDS = { guest: seconds(GREETING.guest), host: seconds(GREETING.host) };
const AHEAD = 5 * STEP;

/** What takes somebody from their work, even at their own place. */
const AWAY = new Set<Deed>(['finish', 'ready', 'direct', 'briefed', 'expect', 'receive', 'hand', 'leave', 'oversee', 'place']);
/** What leaves them with nothing in their hands, to go back to the work or home from. */
const EMPTY = new Set<Deed>(['await', 'briefed', 'settle', 'finish', 'hand', 'leave', 'gather', 'direct', 'receive', 'place', 'habit', 'web', 'slack', 'pr', 'handoff', 'reply']);
/** What the coordinator does standing at the table, with what lies on it. For anything else they take something out, as anybody does. */
const TABLE = new Set<Activity | undefined>(['direct', 'weigh', undefined]);
const ticksFor = (deed: Deed): number => seconds(LASTS[deed]);

/**
 * The coordinator's median wait is 100 seconds, and a quarter are over in 15,
 * so a round starts soon enough to be seen in most of them. In between it is
 * at the table for about as long as it was out. `visits` is how many people it
 * looks in on before going back.
 */
const ROUND = { after: seconds(7), again: seconds(22), visits: 2 };
/** Further than this is a walk rather than a stroll. */
const FAR = 14;
/** A direction or a report that nobody could be free for by then is let go. The page has shown it all along. */
const STALE = seconds(15);
/** Somebody who will be free by then is worth waiting for. */
const SHORTLY = seconds(2);
/** How long somebody waits for a place to come free before they step out of their own. */
const STANDOFF = seconds(6);
/** How long somebody at the table waits to be seen to before leaving it there. */
const PATIENCE = seconds(7);
/** How long somebody whose part is done has to set off for the boat or the shuttle before they are simply gone: long enough for it to have brought somebody else first. */
const OFF = { harbour: seconds(24), moon: seconds(45) };
/** How many the boat takes away at once, which is as many as there are seats in it, and how long it waits for the next of them. The shuttle has room for everybody, and waits for whoever is on their way. */
const SEATS = 3;
const WAITS = seconds(5);
/** How long somebody sits in the boat while there is no way to their place. */
const SITS = 20;
/** Somebody turns to whoever has come to look at their work this long after they are asked. */
const LATE = seconds(0.33);
/**
 * Where to stand with somebody, from their feet and with their work in front
 * of them, best first: an arm's length behind them, or else at the far end of
 * the work, so as not to stand in front of it. Further up the picture than
 * `LEVEL` is only to keep clear of somebody else.
 */
const LEVEL = 15;
const BESIDE: readonly Point[] = [-1, 1].flatMap((side) => [12, 15, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 40, 44, 48].flatMap((far) => [-24, -21, -18, -15, -12, -10, -8, -6, -3, 0, 3, 6, 8, 10, 12, 14, 16].map((dy): Point => [side * far, dy])))
  .map((at): [Point, number] => [at, (at[0] < 0 ? Math.max(at[0] + 28, 0) * 3 + Math.max(-28 - at[0], 0) * 1.5 : 20 + Math.abs(at[0] - 34) * 1.5) + Math.abs(at[1]) + (at[1] < -LEVEL ? 12 : 0)]).sort((a, b) => a[1] - b[1]).map(([at]) => at);
/** Somebody this near in front of another hides most of them: people are drawn 22 wide and 32 tall. */
const HIDES = { across: 14, deep: 24 };
/** From one person going off for something to the next, so that two are now and then about at once and mostly one is. */
const APART = { least: seconds(6), more: seconds(8) };
/** Between one thing and the next at the work: seven seconds or so, as unevenly as people are, and longer where there are more of them to watch. */
const STRETCH = { least: seconds(4), more: seconds(7) };
const FULL_HOUSE = 7;

interface Actor {
  member: Member;
  trip: Trip | null;
  /** Their own spot. They may be standing somewhere else. */
  at: Point;
  views: View[];
  mannedAt: number;
  manned: boolean;
  thoughtAt: number;
  /** When they last came back to their own work from something that took them from it. */
  backAt?: number;
  before?: Activity;
  /** What they had in hand when they were asked to go to another place. */
  had?: Member;
  then?: Member;
  ride?: Ride;
  off: number;
  meets?: { at: number; on: number };
  /** What they are doing where they stand, and about to do. */
  here: Doing[];
  /** Who they have been to stand with since they were last in their own place, and the place that was. The way there went close to it, and so does the way back. */
  by?: Near[];
  /** Somebody is on the way to them until then, so they stay. */
  booked: number;
  /** Until then the picture waits for the person who brings the news. */
  held: number;
  /** With no way clear just now, when to look again. */
  tries: number;
  /** Since when they have had no way to where they are to go, and whether they have stepped out to make room meanwhile. */
  stuck: number;
  out: boolean;
  /** When the next thing besides the work itself is due, and how many there have been. */
  next: number;
  beats: number;
  /** When they last went back to the work from something else, for it to go on from there. */
  resumed: number;
  /** With nothing in their hands. */
  empty: boolean;
  /** They have just been seen looking something up, and work at it for a while before they are again, however many more searches there are. */
  readAgain?: number;
  /** The trip they are on is for the work they are at, and no more than that. */
  errand: boolean;
  /** The next thing is a burst of the work, whatever turn it is. */
  keen?: boolean;
  /** When they last came back from an errand, for a piece of work to grow from. */
  began: number;
  /** Something of their own to turn to as soon as their hands are free, and when there was last such a thing. */
  turnsTo?: Consulted;
  consultedAt?: number;
  /** When their next quiet moment is, and how many there have been. */
  musesAt?: number;
  mused?: number;
  /** Their part is done and their card has gone. They have until then to set off. */
  leaving?: number;
  /** Somebody new is on the way to their place, so they don't wait in it. */
  wanted?: boolean;
  /** What takes them away, and how many of the last steps of their trip are onto it. */
  goes?: { ride: Ride; steps: number };
}
interface Near { who: number; place: number }
/** Something put up and left there, and who by. */
export interface Left { x: number; y: number; from: number; until: number; by: number }
const STAYS_UP = seconds(50);
type Errand = News & { since: number; state: 'new' | 'setting' | 'going' | 'there' | 'with'; until: number; /** When it is on the table. */ laid: number };

const clamp = (n: number): number => Math.min(1, Math.max(0, n));
const smooth = (n: number): number => clamp(n) ** 2 * (3 - 2 * clamp(n));
/** What they work at stands upright past them, and is looked up at rather than held. */
const standsUp = (member: Member): boolean => { const tool = toolFor(member); return tool === 'lettering' || tool === 'proof' || tool === 'pointer' || (member.place === 6 && tool === 'lens') || tool === 'flask'; };
const isManned = ({ bearing }: Member): boolean => bearing !== 'resting' && bearing !== 'unknown';
/** The same for the same people at the same turn, so that nothing depends on how often this is asked. */
const chance = (...n: number[]): number => { let h = 2166136261; for (const each of n) { h ^= each + 77; h = Math.imul(h, 16777619); h ^= h >>> 13; } return ((h >>> 0) % 9973) / 9973; };

/** How often somebody with nothing to do turns to what they always do. */
const QUIET = { first: seconds(5), least: seconds(17), more: seconds(16) };

/** How long a piece of work takes to fill in, in seconds: about as long as there is between two errands. */
const PIECE = 34;
export interface Company {
  /**
   * Takes in how things stand at `sec`. `settled` puts everyone where that
   * leaves them. `told` is what has passed between them, and `pending` how
   * many reports have not been seen to.
   */
  update: (members: readonly Member[], sec: number, settled: boolean, told?: readonly News[], pending?: number) => void;
  /** Takes in the last thing each of them did that shows in their hands. Whatever was already there when they were put where they are is over. `still` is for a picture that doesn't move, which shows them in the middle of it for as long as it is given. */
  handle: (done: readonly Handwork[], sec: number, how: { settled: boolean; still: boolean }) => void;
  parts: (sec: number | null) => Part[];
  /** What the couriers are in the air with. */
  flights: (sec: number) => Flight[];
  ground: Ground;
  /** The boat or the shuttle, while there is anything to see of it. */
  ride: (sec: number) => Ride | undefined;
  /** The reports that lie on the table, and whether each has been opened. */
  tray: (sec: number) => readonly boolean[];
  /** What is up on the line, and how much of it shows. */
  left: (sec: number) => { x: number; y: number; shows: number }[];
  /** Has whoever started the first job take it to the machine and come back, if they are free to. Gives the second they pull its lever. */
  loadPress: (who: number, to: Point, face: Face, sec: number) => number | undefined;
  /** Turns them back if it is over before they get there. */
  leavePress: (who: number, sec: number) => void;
  /** Has the coordinator bring something and set it down. Gives the second it is down, or nothing if there is no way there now. */
  bring: (it: Bringing, sec: number) => number | undefined;
  /** Whether they still have it with them. */
  bringing: (sec: number) => boolean;
  /** Keeps somebody at their place until then, but for a report or new work. */
  stayFor: (who: number, until: number) => void;
  /** How to get from one place to another. */
  way: (from: number, to: number) => Way[];
  /** Where the coordinator would stand with whoever is at a place, and how many steps that is. */
  visit: (place: number, activity?: Activity) => { at: Point; to: Point | null; steps: number; way: readonly Point[] };
}

export function createCompany(ground: Ground): Company {
  const { spots, phone, moon, map, near: alone } = ground, ways = new Map<string, Way[]>(), haunts = hauntsOf(ground);
  let chart: Chart | undefined;
  const theChart = (): Chart => (chart ??= chartOf(ground));
  const actors = new Map<number, Actor>();
  let rides: Ride[] = [], ahead: (() => void)[] = [];
  /** What has happened and has not been played out. */
  let news: Errand[] = [];
  let lastSeq = 0, warmed = 0;
  let owed = 0, last = 0;
  /** What has been put on the table, in order, and whether it was opened first. */
  const table: { laid: number; opened: boolean }[] = [];
  /** The round the coordinator is on: how many are left to see, and who has been seen, longest ago first. */
  let round: { left: number } | null = null, restedAt = 0;
  const seen = new Map<number, number>();
  let up: Left[] = [], quiet = 0;
  /** What they are in the middle of with the user, and since when. */
  let talk: { kind: Talk; at: number } | undefined, unheard: boolean | undefined;
  /** What the coordinator is bringing, and when their next quiet moment is. */
  let brought: { trip?: Trip; down: number } | undefined, musesAt = 0;

  /** What they have done and not been seen at yet, one each, and the last that was heard of. */
  const undone = new Map<number, Handwork & { since: number }>(), heard = new Map<number, number>();
  /** The same, in a picture that doesn't move. */
  let posed: readonly Handwork[] = [];
  /** Couriers, from when they set off. Until then they are with whoever sends them. */
  let couriers: { who: number; doing: Doing; kind: Sent; x: number; y: number; from: number; early?: number }[] = [];

  const spot = (member: Pick<Member, 'place' | 'bearing' | 'activity'>): Point => {
    const [x, y] = spots[member.place], [dx, dy] = standing(member, phone, moon, map);
    return [x + dx, y + dy];
  };
  /** Where the coordinator stands at the table. */
  const desk = spot({ place: HOST, bearing: 'waiting' });
  const stands = spots.flatMap((_, place) => [spot({ place, bearing: 'resting' }), ...([undefined, 'read', 'look', 'make', 'check'] as const).map((activity) => spot({ place, bearing: 'working', activity }))].filter((at, i, all) => all.findIndex((b) => b[0] === at[0] && b[1] === at[1]) === i).map((at) => ({ place, at })));
  const now = (sec: number): number => Math.round(sec * TICKS), secOf = (tick: number): number => tick / TICKS;
  const same = (a: Point, b: Point): boolean => Math.abs(a[0] - b[0]) < 0.5 && Math.abs(a[1] - b[1]) < 0.5;
  const posOf = ({ trip, at }: Actor): Point => trip?.to ?? at;
  const isHome = (actor: Actor): boolean => same(posOf(actor), actor.at);
  const atTable = (host: Actor): boolean => isHome(host) && host.member.place !== EDGE;
  /** The coordinator is over with the user, or wanted there. */
  const isOver = (host?: Actor): boolean => (host?.then ?? host?.member)?.place === EDGE;

  /** Past everyone who may be standing at their place, but for the places in `but`, and past `also`. Where the coordinator talks to the user is kept clear too, so that it can always go there. */
  function way(from: Point, to: Point, but: readonly number[], also: readonly Point[] = []): Way[] {
    const key = [from, to, [...new Set(but)].sort((a, b) => a - b).join(), also.join()].join(' ');
    let found = ways.get(key);
    if (found === undefined) {
      if (ways.size > 600) ways.clear();
      ways.set(key, found = same(from, to) ? [] : waysTo(theChart(), from, to, [...stands.filter(({ place }) => !but.includes(place)).map(({ at }) => at), ...also]));
    }
    return found;
  }
  const signalling = (tick: number): boolean => rides[0] !== undefined && !rides[0].leaving && tick >= now(rides[0].signal) && tick < now(rides[0].told);
  const freeAt = (actor: Actor): number => Math.max(actor.trip ? actor.trip.arrives + CLOSING : -Infinity, actor.here.at(-1)?.to ?? -Infinity);
  const isBusy = (actor: Actor, tick: number): boolean => tick < freeAt(actor) || (actor.member.who === HOST && signalling(tick));
  const others = (tick: number, ...but: Actor[]): Walker[] => [...actors.values()].filter((actor) => !but.includes(actor)).map((actor) => ({ who: actor.member.who, at: posOf(actor), trip: actor.trip && actor.trip.arrives > tick ? actor.trip : null }));
  /** Every place with nobody in it now, for a way that is walked at once. */
  function unoccupied(actor: Actor): number[] {
    const occupied = new Set([...actors.values()].filter((other) => other !== actor).map((other) => other.member.place));
    return spots.flatMap((_, i) => occupied.has(i) ? [] : [i]);
  }

  /** Sends somebody to another place of their own, with what they do when they get there. */
  function start(actor: Actor, member: Member, trip: Trip, at: Point): void {
    const there = (trip.arrives + CLOSING) / TICKS;
    // The table stays laid out while the coordinator is away from it.
    const stays = member.who === HOST && actor.manned === isManned(member);
    Object.assign(actor, { had: actor.member, member, trip, at, errand: false, views: viewsOf(trip), manned: isManned(member), mannedAt: stays ? -Infinity : there - 0.1, thoughtAt: there, before: undefined, here: [], next: trip.arrives + STRETCH.least });
  }
  /** What they still have with them where a walk ended. */
  const heldBy = ({ trip, empty, resumed, meets }: Actor): Thing | undefined => (!trip || (empty && resumed > trip.arrives) ? undefined : meets && !moon ? 'lamp' : trip.legs?.at(-1)?.holds);
  /** Sends somebody somewhere that isn't a place of theirs, or back from there. */
  function send(actor: Actor, trip: Trip, errand = false): void {
    Object.assign(actor, { trip, views: viewsOf(trip), had: undefined, meets: undefined, ride: undefined });
    // Somebody by themselves has what they are at over them all the way, as on an errand.
    if (same(trip.to, actor.at) && !errand && !alone) actor.thoughtAt = (trip.arrives + CLOSING) / TICKS;
    actor.errand = errand;
  }
  const leg = (trip: Trip | null, gait: Gait, holds?: Thing): Trip | null => (trip ? { ...trip, legs: [{ from: 0, gait, holds }] } : null);
  /** The ways there, round anybody who is standing about away from their own place, or has been given one of those in `but`, if there is room to go round them. */
  function waysFor(actor: Actor, to: Point, tick: number, but: readonly number[], also: readonly Point[] = [], from = posOf(actor)): Way[] {
    const about = [...actors.values()].filter((each) => each !== actor && (!isHome(each) || but.includes(each.member.place)) && (!each.trip || each.trip.arrives <= tick)).map(posOf).filter((at) => !also.some((each) => same(each, at)));
    const round = about.length ? way(from, to, but, [...also, ...about]) : [];
    return round.length ? round : way(from, to, but, also);
  }
  /** Whoever they are already right beside is no reason not to step away. */
  const inTheWay = (actor: Actor, tick: number): Walker[] => others(tick, actor).filter(({ at, trip }) => trip || !near(...posOf(actor), ...at, 1.6));
  function walk(actor: Actor, to: Point, ready: number, gait: Gait, holds?: Thing, but: readonly number[] = [], also: readonly Point[] = []): Trip | null {
    if (ready < actor.tries) return null;
    const trip = schedule(waysFor(actor, to, ready, [actor.member.place, ...but], also), inTheWay(actor, ready), ready, PACES[gait], SOON);
    if (!trip) actor.tries = ready + TICKS;
    return leg(trip, gait, holds);
  }
  function goHome(actor: Actor, tick: number, gait: Gait, holds?: Thing): boolean {
    const trip = walk(actor, actor.at, tick, gait, holds, ...besideOf(actor));
    if (trip) send(actor, trip);
    // Somebody else has been given it meanwhile, so it is on to the next one from here.
    else if (actor.then && [...actors.values()].some((other) => other !== actor && near(...actor.at, ...other.at))) actor.out = true;
    return trip !== null;
  }
  /** The places to go close to on the way from here, and where whoever they belong to is, to keep clear of. The coordinator may be back in theirs at any moment. */
  const besideOf = ({ by = [] }: Actor, ...to: Near[]): [places: number[], at: Point[]] => {
    const all = [...by, ...to], also = [...new Set(all.map(({ who }) => who))].flatMap((who) => { const actor = actors.get(who); return !actor ? [] : who === HOST && !atTable(actor) ? [desk, posOf(actor)] : [posOf(actor)]; });
    return [[...new Set(all.map(({ place }) => place))], also];
  };
  const act = (actor: Actor, kind: Deed, from: number, more: Partial<Doing> = {}): Doing => {
    const doing: Doing = { kind, from, to: from + ticksFor(kind), ...more };
    actor.here = [...actor.here.filter(({ to }) => to > from - 1 && to <= from), doing];
    return doing;
  };
  /** Which step somebody on the move would stop after. */
  const stepOf = (trip: Trip, tick: number): number => trip.stops.find(({ from, to }) => tick >= from && tick < to)?.before ?? trip.begins.findIndex((begins) => begins > tick);
  /** Whether nobody else is due to pass where they would be if they stopped now. */
  function canStop({ trip, member: { who } }: Actor, tick: number): boolean {
    if (!trip || tick >= trip.arrives) return true;
    const k = tick < trip.leaves ? 0 : stepOf(trip, tick);
    if (k < 0) return false;
    return [...actors.values()].every((other) => {
      if (other.member.who === who || !other.trip) return true;
      for (let t = tick; t <= other.trip.arrives; t++) if (near(...trip.at[k], ...bodyAt(other.trip, t))) return false;
      return true;
    });
  }
  /** Stops somebody at the end of the step they are on. */
  function halt(actor: Actor, tick: number): void {
    const { trip } = actor;
    actor.here = [];
    if (!trip || tick >= trip.arrives) return;
    if (tick < trip.leaves) { actor.trip = same(trip.from, actor.at) ? null : { ...trip, at: [trip.from], begins: [tick], to: trip.from, arrives: tick, leaves: tick, stops: [] }; return; }
    const k = stepOf(trip, tick);
    if (k < 1) return;
    const gone = cutAt(trip, k);
    Object.assign(actor, { trip: gone, views: viewsOf(gone) });
  }

  // Coming to the crew.

  function board(member: Member, sec: number): void {
    let ride = rides.at(-1);
    if (!ride || ride.leaving || sec >= ride.clear) {
      rides.push(ride = rideAt(ground, Math.max(sec, ride ? ride.over + 0.2 : 0)));
    }
    ride.aboard.push({ who: member.who, joined: sec, leaves: Infinity });
    actors.set(member.who, { ...fresh(member, Infinity), ride });
    const host = actors.get(HOST);
    // Whoever is out on the round gives the signal from where they are.
    if (host && round) { round = null; halt(host, now(sec)); letGo(HOST, now(sec)); }
    if (sec >= ride.told) { ride.again = sec; return; }
    const { shore, desk, met, welcome } = berthOf(ground), to = spot(member);
    ahead.push(() => { theChart(); }, () => { way(shore, to, [member.place]); });
    if (!host || ride.aboard.length > 1) return;
    ahead.push(() => { way(shore, desk, []); }, () => { way(desk, to, [member.place]); });
    if (host.member.free) ahead.push(() => { way(shore, met, []); }, () => { way(met, to, [member.place]); }, () => { way(posOf(host), welcome, [HOST]); }, () => { way(welcome, host.at, [HOST]); });
  }
  function wayOff(ride: Ride, who: number, sec: number): { off: Point[]; from: number } {
    const before = Math.max(ride.boarded ?? -Infinity, ...ride.aboard.map(({ leaves }) => (leaves === Infinity ? -Infinity : leaves))), off = footings(ride, who), { shore } = berthOf(ground);
    const inside = ride.moon ? berthOf(ground).inside - 1 : 0;
    let from = Math.max(now(ride.ready) - inside * STEP, now(before + APART_SECONDS), now(sec) + TICKS / 2);
    const passing = others(from), ends = Math.max(0, ...passing.map(({ trip }) => trip?.arrives ?? 0));
    while (from + off.length * STEP < ends && passing.some((other) => near(...shore, ...whereIs(other, from + off.length * STEP)))) from++;
    return { off, from };
  }
  function goAshore(ride: Ride, actor: Actor, off: readonly Point[], ashore: Trip, meets?: number): void {
    const { member } = actor, trip = prepend(off, ashore);
    start(actor, member, trip, spot(member));
    Object.assign(actor, { off: off.length, meets: meets === undefined ? undefined : { at: meets, on: member.place } });
    ride.aboard.find(({ who }) => who === member.who)!.leaves = trip.leaves / TICKS;
    clearAt(ride, Math.max(...ride.aboard.map(({ leaves }) => (leaves === Infinity ? 0 : leaves)), 0) + off.length * STEP / TICKS);
  }
  function land(ride: Ride, actor: Actor, sec: number, greets: boolean): void {
    const { shore, desk } = berthOf(ground), { member } = actor, to = spot(member), { off, from } = wayOff(ride, member.who, sec);
    const rest = others(from, actor), ready = from + off.length * STEP;
    // By way of the coordinator only if that is soon.
    const first = greets ? schedule(waysFor(actor, desk, ready, [], [], shore), rest, ready, undefined, SOON) : null;
    const second = first && schedule(waysFor(actor, to, ready, [member.place], [], desk), rest, first.arrives + WORDS.guest, undefined, SOON);
    if (first && second) { goAshore(ride, actor, off, andThen(first, second, HOST), first.arrives); return; }
    const straight = schedule(waysFor(actor, to, ready, [member.place], [], shore), rest, ready);
    if (straight) { goAshore(ride, actor, off, straight); return; }
    // Somebody is still in the way of where they are to go, and will be gone soon.
    if (sec < Math.max(ride.told, ride.aboard.find(({ who }) => who === member.who)!.joined) + SITS) { ride.again = sec + 0.5; return; }
    ride.aboard = ride.aboard.filter(({ who }) => who !== member.who);
    Object.assign(actor, { ride: undefined, mannedAt: sec, thoughtAt: sec });
    // Whoever is still in their place, with one of their own to go to, is there already.
    for (const other of actors.values()) if (other !== actor && other.then && near(...posOf(other), ...to)) actors.set(other.member.who, fresh(other.then, sec));
  }
  function meet(ride: Ride, host: Actor, guest: Actor): boolean {
    const { shore, welcome, met } = berthOf(ground), told = now(ride.told), { member } = guest, { off, from } = wayOff(ride, member.who, ride.told), rest = others(told, host, guest);
    const go = way(posOf(host), welcome, [HOST]), come_ = way(shore, met, []), ready = from + off.length * STEP;
    if (!go.length || !come_.length) return false;
    const out = schedule(go, rest, Math.max(told + 3, ready + (come_[0].steps - go[0].steps) * STEP - TICKS));
    if (!out) return false;
    const waiting = [...rest, { who: HOST, at: welcome, trip: out }], come = schedule(come_, waiting, Math.max(ready, out.arrives - come_[0].steps * STEP));
    if (!come) return false;
    const meets = Math.max(out.arrives, come.arrives), on = schedule(way(met, spot(member), [member.place]), waiting, meets + WORDS.guest);
    if (!on) return false;
    const ashore = andThen(come, on, HOST), home = schedule(way(welcome, host.at, [HOST]), [...rest, { who: member.who, at: spot(member), trip: prepend(off, ashore) }], Math.max(meets + WORDS.host, on.leaves + AHEAD));
    if (!home) return false;
    goAshore(ride, guest, off, ashore, meets);
    const { then } = host;
    start(host, host.member, andThen(out, home, member.who), host.at);
    Object.assign(host, { then, had: undefined, meets: { at: meets, on: member.place } });
    return true;
  }
  /** The signal is over, or there may be a way now for whoever had none. */
  function tell(ride: Ride, sec: number): void {
    const host = actors.get(HOST), first = ride.again === undefined, aboard = ride.aboard.flatMap(({ who }) => { const actor = actors.get(who); return actor?.ride === ride && !actor.trip ? [actor] : []; });
    ride.again = Infinity;
    if (first) ride.aboard = ride.aboard.filter(({ who }) => aboard.some(({ member }) => member.who === who));
    const { bearing, free } = host?.then ?? host?.member ?? {}, clear = first && host !== undefined && now(ride.told) >= freeAt(host);
    if (host && aboard.length === 1 && clear && free && bearing !== 'asking' && !isOver(host) && meet(ride, host, aboard[0])) return;
    aboard.forEach((actor, i) => land(ride, actor, sec, i === 0 && clear && atTable(host) && !isOver(host) && bearing !== 'asking'));
    // It stays for whoever is still on it.
    if (ride.again < Infinity) ride.clear = ride.over = Infinity;
    else if (ride.clear === Infinity) clearAt(ride, Math.max(ride.ready, sec) + 0.6);
  }

  function fresh(member: Member, from: number): Actor {
    const began = Number.isFinite(from) ? now(from) : 0;
    return { member, trip: null, at: spot(member), views: [], manned: isManned(member), mannedAt: from, thoughtAt: from, off: 0, here: [], booked: -Infinity, held: -Infinity, tries: -Infinity, stuck: Infinity, out: false, beats: 0, resumed: 0, empty: false, errand: false, began, next: began + Math.round(STRETCH.least * 0.4 + chance(member.who, 5) * (STRETCH.least + STRETCH.more)) };
  }

  function set(member: Member, sec: number, settled: boolean): void {
    const old = settled ? undefined : actors.get(member.who), tick = now(sec);
    if (!old && member.fresh && !settled && member.bearing !== 'unknown') { board(member, sec); return; }
    if (!old || member.bearing === 'unknown' || old.member.bearing === 'unknown') {
      const next = fresh(member, settled || old || member.bearing === 'unknown' ? -Infinity : sec);
      // Everybody is already some way into it.
      if (settled) { next.resumed = tick - Math.round(chance(member.who, 11) * seconds(9)); next.beats = member.who; next.began = tick - Math.round(chance(member.who, 9) * STRETCH.more); next.next = tick + Math.round(STRETCH.least * 0.3 + chance(member.who, 5) * (STRETCH.least + STRETCH.more)); }
      actors.set(member.who, next);
      return;
    }
    if (JSON.stringify(member) === JSON.stringify(old.member)) { old.then = undefined; return; }
    // Work never waits for a quiet moment to be over.
    if (member.bearing === 'working' || member.bearing === 'asking') old.here = old.here.filter(({ kind }) => kind !== 'habit' || old.member.bearing === 'working');
    // To the user, or back to the table. That comes before anything but a message it is in the middle of handing over.
    const called = member.who === HOST && member.place !== old.member.place;
    const to = spot(member), going = !same(to, old.at) || !same(to, posOf(old)) && called;
    if (old.ride && !old.trip) { Object.assign(old, { member, at: to, manned: isManned(member) }); return; }
    // The picture waits for whoever is on the way with it, and for anybody to be done with somebody else.
    const packs = news.some(({ who, kind, state }) => who === member.who && kind === 'report' && state === 'setting');
    if (called ? isBusy(old, tick) : tick < old.held || packs || (going && (isBusy(old, tick) || (!isHome(old) && !old.out))) || (member.who !== HOST && tick < freeAt(old))) { old.then = member; return; }
    old.then = undefined;
    if (called && same(to, posOf(old))) {
      // Called back before they had set off.
      Object.assign(old, { trip: null, at: to, had: undefined, by: undefined, member });
      return;
    }
    if (going) {
      const across = member.place === old.member.place && !old.out, packing = isHome(old) && !old.out && old.member.place !== EDGE, holds = isHome(old) && old.member.place !== EDGE ? undefined : heldBy(old);
      const along = across ? stepAcross(theChart(), old.at, to) : waysFor(old, to, tick, [old.member.place, member.place, ...besideOf(old)[0]], besideOf(old)[1]);
      const trip = schedule(along, called ? inTheWay(old, tick) : others(tick, old), tick + (across || !packing ? 0 : READY), undefined, SOON);
      if (trip) {
        start(old, member, holds ? leg(trip, 'walk', holds)! : trip, to);
        Object.assign(old, { ride: undefined, meets: undefined, stuck: Infinity, out: false, by: undefined, had: packing ? old.had : undefined });
        if (called) restedAt = trip.arrives;
        return;
      }
      // No way yet, so they stay at their work and try again. Two who are to change places would wait for one another for ever, so in the end one steps out.
      if (old.stuck === Infinity) old.stuck = tick;
      Object.assign(old, { then: member, held: tick + TICKS });
      if (tick - old.stuck > STANDOFF && !old.out && !called) stepOut(old, tick);
      if (!old.out && member.activity !== old.member.activity) Object.assign(old, { before: old.member.activity, thoughtAt: sec, member: { ...member, place: old.member.place } });
      return;
    }
    const from = isBusy(old, tick) ? freeAt(old) / TICKS : sec;
    if (member.activity !== old.member.activity) Object.assign(old, { before: isBusy(old, tick) ? undefined : old.member.activity, thoughtAt: from });
    if (isManned(member) !== old.manned) Object.assign(old, { manned: !old.manned, mannedAt: from });
    old.member = member;
  }

  function stepOut(actor: Actor, tick: number): void {
    const [x, y] = actor.at, taken = others(tick, actor), free = haunts.filter(({ at: [a, b] }) => !taken.some((other) => near(a, b, ...whereIs(other, Infinity)))).sort((a, b) => Math.hypot(a.at[0] - x, a.at[1] - y) - Math.hypot(b.at[0] - x, b.at[1] - y));
    for (const { at } of free.slice(0, 3)) {
      const trip = walk(actor, at, tick, 'walk');
      if (!trip) continue;
      send(actor, trip);
      actor.out = true;
      return;
    }
  }

  // Going to one another.

  /** Somebody whose part is done goes the way they came. What they are in the middle of with somebody comes first. */
  function seeOff(actor: Actor, tick: number): void {
    const { member: { who }, goes } = actor;
    if (goes) { if (tick >= goes.ride.over * TICKS) actors.delete(who); return; }
    if (alone || tick > actor.leaving!) { actors.delete(who); return; }
    if (news.some((item) => item.who === who)) return;
    if (isBusy(actor, tick)) {
      // On the way back to a place they have no more use for.
      const [bx, by] = actor.trip ? bodyAt(actor.trip, tick) : actor.at;
      if (!actor.here.length && actor.trip && tick < actor.trip.arrives - 2 * STEP && theChart().narrowAt(bx, by) === 0 && canStop(actor, tick)) halt(actor, tick);
      return;
    }
    // One that is bringing somebody comes and goes first.
    const last = rides.at(-1), { shore } = berthOf(ground);
    // Once whoever it brought is off, the shuttle takes others away. The boat goes back without them.
    const swaps = last !== undefined && !last.leaving && last.moon && last.again === Infinity && last.clear < Infinity, open = last !== undefined && (last.leaving || swaps) && tick < last.clear * TICKS;
    if (last && !last.leaving && !open) { if (actor.wanted && !actor.out && isHome(actor)) stepOut(actor, tick); return; }
    const holdDoor = (): void => { if (open && last.moon) { last.boarded = Math.max(last.boarded ?? 0, secOf(tick) + 0.5); clearAt(last, last.clear); } };
    const trip = walk(actor, shore, tick, 'walk', undefined, ...besideOf(actor));
    if (!trip) { holdDoor(); return; }
    let ride = open && (last.moon || (last.aboard.length < SEATS && trip.arrives + STEP < last.clear * TICKS + WAITS)) ? last : undefined;
    if (!ride) {
      if (last) return;
      // It is there as they come up to it.
      ride = rideAt(ground, secOf(tick));
      const early = now(ride.ready) - trip.arrives;
      if (early < 0) ride = rideAt(ground, secOf(tick - early));
      ride.leaving = true;
    }
    // Not before it is ready, nor on the heels of whoever goes before them.
    const before = ride.aboard.at(-1), from = Math.max(now(ride.ready), swaps ? now(ride.clear) : 0, before ? now(before.joined + APART_SECONDS) : 0), wait = Math.max(0, from - trip.arrives);
    const joins = wait ? walk(actor, shore, tick + wait, 'walk', undefined, ...besideOf(actor)) : trip;
    if (!joins || joins.arrives < from) { holdDoor(); return; }
    if (ride !== last) rides.push(ride);
    ride.aboard.push({ who, joined: secOf(joins.arrives), leaves: Infinity });
    const onto = footings(ride, who).reverse(), arrives = joins.arrives + onto.length * STEP;
    send(actor, { ...joins, to: onto.at(-1)!, at: [...joins.at, ...onto], begins: [...joins.begins, ...onto.map((_, i) => joins.arrives + (i + 1) * STEP)], arrives });
    Object.assign(actor, { goes: { ride, steps: onto.length }, by: undefined });
    if (moon) ride.boarded = secOf(arrives) + 0.3;
    clearAt(ride, Math.max(ride.clear === Infinity ? 0 : ride.clear, secOf(arrives) + 0.3));
  }
  /** Wanted again before they are on it, so they turn round. It goes without them. */
  function stays(actor: Actor, tick: number): boolean {
    const { goes, trip } = actor;
    if (goes && trip) {
      if (tick >= trip.begins[trip.at.length - 1 - goes.steps] - STEP) return false;
      halt(actor, tick);
      if (tick < now(goes.ride.signal) && ![...actors.values()].some((other) => other !== actor && other.goes?.ride === goes.ride)) rides = rides.filter((ride) => ride !== goes.ride);
    }
    Object.assign(actor, { leaving: undefined, goes: undefined, wanted: undefined });
    return true;
  }

  /** The best place to stand for a word with somebody at their work: at their back, or as near to that as there is room and a way. */
  const besides = new Map<string, Point | null>();
  function beside(actor: Actor): Point | null {
    const { place } = actor.member, [x, y] = actor.at, key = [place, x, y].join(' ');
    let found = besides.get(key);
    if (found !== undefined) return found;
    const c = theChart(), d = spots[place][2] === 'right' ? 1 : -1, rest = stands.filter((each) => each.place !== place);
    // All of them in the picture as it opens on a phone, too.
    const ok = (px: number, py: number): boolean => px >= 12 && c.canStand(px, py) && c.narrowAt(px, py) === 0 && !near(px, py, x, y) && !rest.some(({ at: [a, b] }) => near(px, py, a, b));
    // Nor in the way of what they are both to look at.
    const tool = toolFor(actor.member), what = tool === 'lettering' || tool === 'proof' ? /easel/ : tool === 'pointer' ? /^path/ : undefined, work = what && ground.things.find(({ name }) => what.test(name));
    const covers = ([px]: Point): boolean => work !== undefined && px > work.x0 - 10 && px < work.x1 + 10;
    // Further off only to be past that, and as far along it as there is room if there is none past it.
    const room = BESIDE.filter(([dx]) => work || Math.abs(dx) <= 40).map(([dx, dy]): Point => [x + dx * d, y + dy]).filter((to) => ok(...to)), there = [...room.filter((to) => !covers(to)), ...room.filter((to) => covers(to) && to[1] >= y - LEVEL).sort(([a], [b]) => Math.abs(b - x) - Math.abs(a - x))];
    // With nothing in the foreground over them, if there is such a spot.
    const best = there.filter(([px, py]) => !ground.things.some(({ draw, x0, x1, y1 }) => draw && x0 < px + 6 && x1 > px - 6 && y1 > py && y1 < py + 20));
    // And only where they can walk to and away from again, past the one they came to see.
    const still: Walker[] = [{ who: actor.member.who, at: actor.at, trip: null }], open = (from: Point, to: Point): boolean => schedule(way(from, to, [HOST, place], [actor.at]), still, 0) !== null;
    // Whether they are then at the work or a step back from it.
    const always = (from: Point): boolean => stands.every(({ place: at, at: stand }) => at !== place || (!near(...from, ...stand) && findWay(c, from, desk, [...rest.filter((each) => each.place !== HOST).map((each) => each.at), stand]) !== null));
    // Rather than right behind or in front of somebody at another place, where one of them would hide the other.
    const apart = ([px, py]: Point): boolean => !rest.some(({ place: at, at: [a, b] }) => at !== HOST && at !== EDGE && Math.abs(a - px) < HIDES.across && Math.abs(b - py) < HIDES.deep);
    const all = [...best.filter(apart), ...there.filter(apart), ...best, ...there], both = (to: Point): boolean => open(to, desk) && open(desk, to);
    found = all.find((to) => always(to) && both(to)) ?? all.find(both) ?? null;
    // Better on the side they come from than close by the front of somebody to the other, if there is room there too.
    const squeezes = (to: Point): boolean => (way(desk, to, [HOST, place], [actor.at])[0]?.at[2] ?? []).some(([px, py]) => Math.abs(px - x) < 10 && Math.abs(py - y) < 20);
    if (found && squeezes(found)) { const side = Math.sign(found[0] - x); found = all.filter((to) => Math.sign(to[0] - x) !== side).slice(0, 8).find((to) => always(to) && both(to) && !squeezes(to)) ?? found; }
    besides.set(key, found);
    return found;
  }
  const letGo = (who: number, tick: number): void => { for (const actor of actors.values()) if (actor.member.who !== HOST && actor.here.some((doing) => doing.who === who)) { actor.here = []; actor.booked = Math.min(actor.booked, tick); actor.held = Math.min(actor.held, tick); } };
  const facing = (from: Point, to: Point): Face => (to[0] < from[0] ? 'left' : 'right');
  const workSide = (actor: Actor): Face => spots[actor.member.place][2];
  const awayFrom = (actor: Actor): Face => (workSide(actor) === 'left' ? 'right' : 'left');

  /** Sends the coordinator to stand beside someone, who is told to stay. When they are there, or null for no way yet. */
  function goTo(host: Actor, guest: Actor, tick: number, gait: Gait, holds: Thing): number | null {
    const to = beside(guest);
    if (!to) return null;
    const beside_ = { who: guest.member.who, place: guest.member.place };
    let there = tick;
    if (!same(posOf(host), to)) {
      const past = besideOf(host, beside_), steps = way(posOf(host), to, [host.member.place, ...past[0]], past[1])[0]?.steps ?? 0;
      const trip = walk(host, to, tick, gait === 'stroll' && steps > FAR ? 'walk' : gait, holds, ...past);
      if (!trip) return null;
      send(host, trip);
      there = trip.arrives;
    }
    host.by = [...host.by ?? [], beside_];
    guest.booked = there + ticksFor('direct') + 4;
    return there;
  }
  /** The two of them, from when the one who came is there. */
  function together(host: Actor, guest: Actor, from: number, kinds: readonly [Deed, Deed], first?: Deed): void {
    const a = posOf(host), b = posOf(guest), on = guest.member.activity, late = kinds[1] === 'show' ? LATE : 0;
    host.here = [{ kind: kinds[0], from, to: from + ticksFor(kinds[0]), face: facing(a, b), who: guest.member.who, on, toward: workSide(guest) }];
    guest.here = [
      ...(first ? [{ kind: first, from: from - ticksFor(first), to: from, face: facing(b, a), who: HOST, on }] : []),
      { kind: kinds[1], from: from + late, to: from + late + ticksFor(kinds[1]), face: facing(b, a), who: HOST, on, toward: workSide(guest) },
    ];
    guest.booked = from + late + ticksFor(kinds[1]);
    // Somebody who has just been looked in on goes back to it with a will.
    guest.keen = late > 0;
    guest.next = late > 0 ? guest.booked + seconds(0.6) : Math.max(guest.next, guest.booked + STRETCH.least);
  }

  function brief(item: Errand, host: Actor, tick: number): void {
    const guest = actors.get(item.who);
    if (!guest || guest.ride || tick - item.since > STALE || host.member.bearing === 'asking') { drop(item, tick); return; }
    if (item.state === 'new') {
      if (isBusy(host, tick) || isBusy(guest, tick) || !isHome(guest)) return;
      // Anybody out already has the next one with them.
      if (atTable(host)) { act(host, 'ready', tick, { holds: 'roll' }); item.until = tick + ticksFor('ready'); } else item.until = tick;
      item.state = 'setting';
    }
    if (item.state === 'setting' && tick >= item.until) {
      const there = goTo(host, guest, tick, 'brisk', 'roll');
      if (there === null) { item.until = tick + 6; return; }
      host.here = [];
      together(host, guest, there + 1, ['direct', 'briefed'], there - tick > ticksFor('await') ? 'await' : undefined);
      Object.assign(item, { state: 'with', until: there + 1 + ticksFor('direct') });
      guest.held = there + 1 + Math.round(ticksFor('briefed') * 0.86);
    }
    if (item.state === 'with' && tick >= item.until) drop(item, tick);
  }
  function drop(item: Errand, tick: number): void {
    news = news.filter((each) => each !== item);
    const actor = actors.get(item.who);
    if (actor && !news.some(({ who }) => who === item.who)) actor.held = Math.min(actor.held, tick);
  }

  /** Stops somebody on the way to or from something they were only fetching. */
  function callBack(worker: Actor, tick: number): void {
    if (!worker.errand || !worker.trip || tick >= worker.trip.arrives || theChart().narrowAt(...bodyAt(worker.trip, tick)) !== 0 || !canStop(worker, tick)) return;
    halt(worker, tick);
    worker.errand = false;
    up = up.filter(({ by, from }) => by !== worker.member.who || from <= tick);
  }

  /**
   * Has whoever really did something be seen at it, at their own place, as soon
   * as they are there with their hands free. A message or a report that is on
   * its way between two of them comes first, and so does the user.
   */
  function takeUp(item: Handwork & { since: number }, tick: number): void {
    const { who, kind } = item, actor = actors.get(who), drop = (): void => { undone.delete(who); };
    if (!actor || actor.leaving !== undefined || tick - item.since > STALE) { drop(); return; }
    const { bearing } = actor.then ?? actor.member;
    // Nobody goes on reading once their turn is over. What was sent stays sent.
    if (bearing === 'unknown' || (bearing !== 'working' && !isSent(kind))) { drop(); return; }
    if (actor.ride || bearing === 'asking' || (who === HOST && talk) || news.some((each) => who === HOST || each.who === who)) return;
    callBack(actor, tick);
    if (actor.then || isBusy(actor, tick) || !isHome(actor) || tick < actor.booked || (!isSent(kind) && tick < (actor.readAgain ?? 0))) return;
    const { place } = actor.member, [x, y] = actor.at;
    // Two that would be drawn over each other take turns.
    if ([...actors.values()].some((other) => other !== actor && other.here.some((each) => isGesture(each.kind)) && wouldOverlap(ground, place, other.member.place))) return;
    drop();
    const doing = act(actor, kind, tick, { face: sideFor(ground, place) });
    actor.next = Math.max(actor.next, doing.to + STRETCH.least);
    actor.readAgain = doing.to + STRETCH.least;
    if (isSent(kind)) couriers.push({ who, doing, kind, x: Math.round(x), y: Math.round(y), from: tick + seconds(RELEASES[kind]) });
  }
  /** Called away in the middle of it, they let go. The courier goes with what it came for all the same, because that was sent. */
  function letFly(tick: number): void {
    couriers = couriers.filter((courier) => {
      const { who, doing, kind, from } = courier;
      if (tick >= from || actors.get(who)?.here.includes(doing)) return secOf(tick - from) < FLIES;
      const early = secOf(tick - doing.from);
      Object.assign(courier, { from: tick, early });
      return hasCourier(kind, early);
    });
  }
  /** The user, or a question for them, has all of somebody's attention. */
  function putDown(actor: Actor): void {
    if (actor.here.some(({ kind }) => isGesture(kind))) actor.here = [];
  }

  function report(item: Errand, host: Actor, tick: number): void {
    const worker = actors.get(item.who), counter = counterOf(moon, phone, map), away = isOver(host) || host.member.bearing === 'asking' || host.then?.bearing === 'asking';
    if (!worker || worker.ride) { drop(item, tick); return; }
    if (item.state === 'new') {
      if (tick - item.since > STALE) { drop(item, tick); return; }
      // News comes before whatever they were fetching: they stop where they are, and go on from there.
      callBack(worker, tick);
      if (isBusy(worker, tick) || (worker.errand && !isHome(worker))) return;
      act(worker, 'finish', tick, { holds: 'packet', face: awayFrom(worker) });
      Object.assign(item, { state: 'setting', until: tick + ticksFor('finish') });
    }
    if (item.state === 'setting' && tick >= item.until && !isBusy(worker, tick)) {
      const taken = [...actors.values()].filter((actor) => actor !== worker).map(posOf);
      const to = away ? dropOf(moon, phone, map) : counter.find(([x, y]) => !taken.some(([a, b]) => near(x, y, a, b)));
      const trip = to && walk(worker, to, tick, 'brisk', 'packet', [HOST], [desk]);
      if (!trip) {
        // Held up at their place, they keep it in hand.
        if (tick - item.since > STALE) drop(item, tick);
        else { act(worker, 'finish', tick, { holds: 'packet', face: awayFrom(worker), from: tick - ticksFor('finish'), to: tick + 6 }); item.until = tick + 6; }
        return;
      }
      worker.here = [];
      send(worker, trip);
      worker.by = [{ who: HOST, place: HOST }];
      Object.assign(item, { state: 'going', until: trip.arrives });
    }
    if (item.state === 'going') {
      // Whoever is at the table looks up before they are there.
      if (tick >= item.until - ticksFor('expect') && atTable(host) && !isBusy(host, tick) && !away) act(host, 'expect', tick, { to: item.until + 1, face: facing(host.at, posOf(worker)), who: item.who });
      if (tick >= item.until) Object.assign(item, { state: 'there', since: tick });
    }
    if (item.state === 'there') {
      const drops = same(posOf(worker), dropOf(moon, phone, map));
      if (away || drops || tick - item.since > PATIENCE) {
        act(worker, 'leave', tick, { face: facing(posOf(worker), [tableX(), 0]), holds: 'packet' });
        Object.assign(item, { state: 'with', until: tick + ticksFor('leave'), laid: tick + seconds(0.8) });
        table.push({ laid: item.laid, opened: false });
      } else if (atTable(host) && !isBusy(host, tick + 1)) {
        const from = tick, side = facing(host.at, posOf(worker));
        host.here = [{ kind: 'receive', from, to: from + ticksFor('receive'), face: side, who: item.who, toward: spots[HOST][2] }];
        act(worker, 'hand', from, { face: facing(posOf(worker), host.at), who: HOST });
        Object.assign(item, { state: 'with', until: tick + ticksFor('hand'), laid: tick + seconds(4.2) });
        table.push({ laid: item.laid, opened: true });
      }
    }
    if (item.state === 'with' && tick >= item.until && !isBusy(worker, tick)) {
      if (worker.leaving !== undefined || isHome(worker) || goHome(worker, tick, 'walk') || worker.out) drop(item, tick);
    }
  }
  const tableX = (): number => spots[HOST][0] + (phone ? -30 : 31);

  const welcomes = ({ meets }: Actor, tick: number): boolean => meets !== undefined && tick >= meets.at && tick < meets.at + WORDS.host;
  /** Called over by the user, or let go by them. It stops where it is, but for something it is in the middle of with somebody. A newcomer it hasn't reached yet finds their own way. */
  function breakOff(host: Actor, tick: number): void {
    const [first] = host.here, hands = first && (first.kind === 'direct' || first.kind === 'receive') && tick >= first.from;
    if (hands || welcomes(host, tick) || signalling(tick) || !canStop(host, tick)) return;
    round = null;
    halt(host, tick);
    letGo(HOST, tick);
    // Whatever it was on the way with waits until it is back.
    for (const item of news) if (item.kind === 'brief' && item.state !== 'new') { item.state = 'new'; const guest = actors.get(item.who); if (guest) guest.held = item.since + STALE + seconds(20); }
  }
  /** A quiet moment: what they always do, and what they do with each thing they carry, in turn. Of the workers only one at a time has one. */
  function muse(actor: Actor, tick: number): boolean {
    const { who, habit, carries = [], bearing, place } = actor.member, does: (Belonging | undefined)[] = [...carries, ...(habit ? [undefined] : [])];
    if (!does.length || (bearing !== 'resting' && bearing !== 'waiting') || actor.then || rides.length || news.length || (who === HOST && talk)) return false;
    actor.musesAt ??= tick + QUIET.first + (who === HOST ? 0 : Math.round(chance(who, 21) * (QUIET.least + QUIET.more)));
    if (tick < Math.max(actor.musesAt, who === HOST ? musesAt : 0)) return false;
    if (who !== HOST && [...actors.values()].some((other) => other.member.who !== HOST && other.here.some(({ kind, to }) => kind === 'habit' && to > tick))) return false;
    act(actor, 'habit', tick, { face: spots[place][2], uses: does[(actor.mused ?? 0) % does.length] });
    actor.mused = (actor.mused ?? 0) + 1;
    actor.musesAt = tick + ticksFor('habit') + (who === HOST ? 1 : 2) * QUIET.least + Math.round(chance(tick, 13 + who) * QUIET.more);
    return true;
  }
  /** What they really went back to, or have just been given, is seen as soon as nothing else has their hands. */
  function consult(actor: Actor, tick: number): boolean {
    const { turnsTo, member: { who, place, bearing } } = actor;
    if (!turnsTo || actor.then || bearing === 'asking' || bearing === 'unknown' || (who === HOST && (talk || !atTable(actor) && !alone)) || tick < actor.booked) return false;
    actor.turnsTo = undefined;
    act(actor, 'habit', tick, { face: spots[place][2], uses: turnsTo.uses, blank: turnsTo.blank });
    actor.next = Math.max(actor.next, tick + ticksFor('habit') + STRETCH.least);
    return true;
  }
  /** What the coordinator does next, whenever it has nothing on hand. */
  function lead(host: Actor, tick: number): void {
    const { bearing } = host.then ?? host.member, briefs = news.filter(({ kind }) => kind === 'brief');
    if (host.then && host.then.place !== host.member.place) breakOff(host, tick);
    if (isOver(host) || host.member.place === EDGE) {
      for (const item of briefs) if (tick - item.since > STALE) drop(item, tick);
      return;
    }
    const waiting = bearing === 'waiting';
    // A question is answered at the table.
    if (bearing === 'asking' && host.meets && tick < host.meets.at && canStop(host, tick)) halt(host, tick);
    // Back at once for anything that needs it at the table.
    if (round && (!waiting || briefs.length || news.length)) {
      if (tick >= freeAt(host)) round = null;
      else if (canStop(host, tick)) { round = null; halt(host, tick); letGo(HOST, tick); }
    }
    // Nobody is asked to show what they have just stopped doing.
    const [call] = host.here, whom = round && call?.kind === 'oversee' && tick < call.from ? actors.get(call.who!) : undefined;
    if (whom && (whom.then ?? whom.member).bearing !== 'working' && canStop(host, tick)) { halt(host, tick); letGo(HOST, tick); }
    if (isBusy(host, tick)) return;
    // The first for somebody who can take it now. Meanwhile it isn't left standing about: whoever that is may be waiting for it at the table.
    const ready = briefs.find(({ state }) => state !== 'new') ?? briefs.find((item) => { const guest = actors.get(item.who); return !guest || guest.ride || tick - item.since > STALE || (isHome(guest) && freeAt(guest) < tick + SHORTLY); });
    if (ready && bearing !== 'asking') { brief(ready, host, tick); return; }
    if (round) {
      const next = round.left > 0 ? toSee(tick) : undefined;
      if (next && visit(host, next, tick)) { round.left--; return; }
      round = null;
    }
    if (!isHome(host)) { if (goHome(host, tick, bearing !== 'waiting' ? 'brisk' : Math.hypot(posOf(host)[0] - host.at[0], (posOf(host)[1] - host.at[1]) * 1.3) > FAR * 11 ? 'walk' : 'stroll', heldBy(host))) restedAt = freeAt(host); return; }
    if (consult(host, tick) || muse(host, tick)) return;
    if (!waiting || rides.length || news.length || tick < restedAt + (seen.size ? ROUND.again : ROUND.after)) return;
    const next = toSee(tick);
    if (!next) return;
    round = { left: ROUND.visits - 1 };
    if (!visit(host, next, tick)) { round = null; restedAt = tick; }
  }
  /** Whoever is at work and has gone longest without a visit, the nearest of them first. */
  function toSee(tick: number): Actor | undefined {
    const host = actors.get(HOST)!, [hx, hy] = posOf(host);
    const far = (actor: Actor): number => { const [x, y] = posOf(actor); return Math.hypot(x - hx, (y - hy) * 1.6) + (seen.has(actor.member.who) ? 1000 * (seen.get(actor.member.who)! / (tick + 1)) : 0); };
    return [...actors.values()].filter((actor) => actor.member.who !== HOST && actor.member.bearing === 'working' && !actor.then && !isBusy(actor, tick) && isHome(actor) && !actor.ride).sort((a, b) => far(a) - far(b))[0];
  }
  function visit(host: Actor, guest: Actor, tick: number): boolean {
    // Nobody is called on twice running.
    const last = host.by?.at(-1), there = last?.who === guest.member.who ? null : goTo(host, guest, tick + (isHome(host) ? 8 : 0), 'stroll', 'lamp');
    if (there === null) return false;
    seen.set(guest.member.who, tick);
    together(host, guest, there + 1, ['oversee', 'show']);
    return true;
  }

  // By themselves.

  const PAUSES: readonly Pause[] = ['back', 'gaze', 'rub', 'stretch'];
  const BURSTS: Partial<Record<Activity, Burst>> = { read: 'delve', make: 'stroke', check: 'test', look: 'spot', work: 'stroke' };
  /** What somebody does at their place without anybody else. */
  const ALONE = new Set<Deed>([...PAUSES, ...Object.values(BURSTS), 'settle']);
  /** What comes next for somebody at their work: a burst of it, something to fetch for it, or a moment's rest from it, in turn. */
  function carryOn(actor: Actor, tick: number): void {
    const { who, activity } = actor.member, n = actor.beats++, turn = actor.keen ? 0 : (n + who) % 3, burst = activity && BURSTS[activity];
    const out = [...actors.values()].filter((each) => each.member.who !== HOST && (!isHome(each) || (each.trip !== null && each.trip.arrives > tick))).length;
    if (turn === 1) {
      // While two of them are talking, or somebody is on the way with something, the rest keep to their work.
      const hush = news.length > 0 || rides.length > 0, host = actors.get(HOST), about = host !== undefined && (!isHome(host) || (host.trip !== null && host.trip.arrives > tick));
      // Never more than two on the move, the coordinator included. With everybody off somewhere there is nobody to call on, and nothing looks like work.
      if (!alone && !hush && out < (about ? 1 : 2) && tick >= quiet && fetch(actor, tick)) return;
    }
    const rests = turn === 2 || !burst;
    actor.keen = false;
    act(actor, rests ? PAUSES[Math.floor(chance(who, n, 1) * PAUSES.length)] : burst, tick, { face: workSide(actor), on: activity });
    actor.next = actor.here[0].to + Math.round((STRETCH.least + chance(who, n, 3) * STRETCH.more) * (actors.size > FULL_HOUSE ? 1.5 : 1));
  }
  function fetch(actor: Actor, tick: number): boolean {
    const { who, activity, place } = actor.member, kinds = activity ? ERRANDS[activity] : undefined;
    if (!kinds) return false;
    const [x, y] = posOf(actor), taken = [...actors.values()].filter((each) => each !== actor).map(posOf);
    // Nobody puts up a piece that isn't done.
    const done = tick - actor.began > PIECE * TICKS;
    const near_ = haunts.filter(({ deed, at: [a, b] }) => kinds.some((kind) => kind.deed === deed && (kind.out !== 'sheet' || done)) && !near(a, b, x, y, 1.1) && !taken.some(([c, d]) => near(a, b, c, d)))
      .map((haunt): [Haunt, number] => [haunt, Math.hypot(haunt.at[0] - x, (haunt.at[1] - y) * 1.6)]).filter(([, far]) => far < (phone ? 190 : 210)).sort((a, b) => a[1] - b[1]);
    if (!near_.length) return false;
    const [haunt] = near_[Math.floor(chance(who, actor.beats, 7) ** 1.6 * Math.min(3, near_.length))], { out, back } = kinds.find(({ deed }) => deed === haunt.deed)!;
    const gather = out ? ticksFor('gather') : 4, rest = others(tick, actor);
    const go = leg(schedule(way(posOf(actor), haunt.at, [place]), rest, tick + gather, PACES.walk, SOON), 'walk', out);
    if (!go) return false;
    const doing: Doing = { kind: haunt.deed, from: go.arrives, to: go.arrives + ticksFor(haunt.deed), face: haunt.face, on: activity, holds: back };
    const home = leg(schedule(way(haunt.at, actor.at, [place]), rest, doing.to, PACES.walk, SOON), 'walk', back);
    if (!home) return false;
    send(actor, andThen(go, home, NOWHERE, doing), true);
    quiet = tick + APART.least + Math.round(chance(who, actor.beats, 11) * APART.more);
    if (haunt.deed === 'hang' && out) up.push({ x: haunt.at[0] + (haunt.face === 'right' ? 17 : -17), y: haunt.at[1], from: doing.from + seconds(1.5), until: doing.from + STAYS_UP, by: who });
    const settles = home.arrives + CLOSING;
    actor.here = [{ kind: 'gather', from: tick, to: go.leaves, face: workSide(actor), holds: out }, { kind: 'settle', from: settles, to: settles + ticksFor('settle'), face: workSide(actor), holds: back }];
    if (out === 'sheet') actor.began = settles + ticksFor('settle');
    actor.next = settles + ticksFor('settle') + Math.round(STRETCH.least + chance(who, actor.beats, 4) * STRETCH.more);
    return true;
  }

  /** Finds the ways somebody is likely to need, a few at a time, so that none of them has to be looked for in the middle of a picture. */
  function getReady(actor: Actor): void {
    const { at, member: { place, activity } } = actor, [x, y] = at, kinds = activity ? ERRANDS[activity] ?? [] : [];
    ahead.push(() => { beside(actor); }, () => { const to = beside(actor); if (to) way(to, desk, [HOST, place], [at]); });
    for (const counter of counterOf(moon, phone, map)) ahead.push(() => { way(at, counter, [place, HOST], [desk]); }, () => { way(counter, at, [place, HOST], [desk]); });
    const about = haunts.filter(({ deed }) => kinds.some((kind) => kind.deed === deed)).sort((a, b) => Math.hypot(a.at[0] - x, a.at[1] - y) - Math.hypot(b.at[0] - x, b.at[1] - y)).slice(0, 3);
    for (const { at: to } of about) ahead.push(() => { way(at, to, [place]); }, () => { way(to, at, [place]); });
  }
  const readied = new Set<string>();

  /** Brings everything up to `sec`, a tick at a time where something has to be decided. */
  function catchUp(sec: number): void {
    const tick = Math.floor(sec * TICKS + 1e-6);
    for (const ride of rides) if (!ride.leaving && sec >= (ride.again ?? ride.told)) tell(ride, Math.max(sec, ride.told));
    rides = rides.filter(({ over }) => sec < over);
    if (tick <= last) return;
    last = tick;
    if (up.length) up = up.filter(({ until }) => tick < until);
    for (const actor of actors.values()) {
      if (actor.here.length && actor.here.at(-1)!.to <= tick) { actor.resumed = actor.here.at(-1)!.to; actor.empty = EMPTY.has(actor.here.at(-1)!.kind); if (AWAY.has(actor.here.at(-1)!.kind)) actor.backAt = actor.resumed / TICKS; actor.here = []; }
      if (actor.by && isHome(actor) && !isBusy(actor, tick)) actor.by = undefined;
      if (!actor.then || isBusy(actor, tick)) continue;
      if (actor.member.who === HOST && actor.then.place !== actor.member.place ? true : tick >= actor.held && (isHome(actor) || actor.out)) set(actor.then, sec, false);
    }
    const host = actors.get(HOST);
    if (host && (host.then ?? host.member).bearing === 'asking') putDown(host);
    for (const item of [...undone.values()]) takeUp(item, tick);
    if (host && !alone) {
      // The coordinator first, so that whoever comes with a report comes round it.
      lead(host, tick);
      for (const item of news.filter(({ kind }) => kind === 'report')) report(item, host, tick);
      if (!news.some(({ kind, state }) => kind === 'report' && state !== 'with')) host.held = Math.min(host.held, tick);
    }
    for (const actor of [...actors.values()]) if (actor.leaving !== undefined) seeOff(actor, tick);
    for (const actor of actors.values()) {
      const { member } = actor;
      if ((member.who === HOST && !alone) || actor.leaving !== undefined || isBusy(actor, tick)) continue;
      // Somebody who was stopped on the way can go on to another place from where they are.
      if (actor.then) { actor.out ||= !isHome(actor) && !news.some(({ who }) => who === member.who); continue; }
      if (!isHome(actor)) { if (!news.some(({ who }) => who === member.who) && goHome(actor, tick, 'walk', heldBy(actor))) actor.out = false; } else if (!actor.ride && (consult(actor, tick) || muse(actor, tick))) continue; else if (member.bearing === 'working' && !actor.ride && tick >= actor.next && tick >= actor.booked) carryOn(actor, tick);
    }
    letFly(tick);
  }

  function actOf(id: number, asking: boolean, sec: number): Act | undefined {
    if (id !== HOST) return undefined;
    const [ride] = rides;
    if (ride && !ride.leaving && sec >= ride.signal && sec < ride.told) return { kind: moon ? 'radio' : 'lamp', age: sec - ride.signal, quiet: asking };
    if (asking || isOver(actors.get(HOST))) return undefined;
    for (const { member, meets } of actors.values()) {
      const age = meets && member.who !== HOST ? sec - meets.at / TICKS : -1;
      if (age >= 0 && age < GREETING.host) return { kind: 'host', age, familiar: member.familiar, direction: spots[member.place][0] < spots[HOST][0] ? 'left' : 'right' };
    }
    return undefined;
  }
  function meeting(actor: Actor, from: number, sec: number): Act {
    const id = actor.member.who, { at, on } = actor.meets!, age = sec - at / TICKS;
    if (age < 0 || age > (id === HOST ? GREETING.host : GREETING.guest)) return { kind: 'look', age: sec - from / TICKS };
    const { familiar, withNothing, carries } = (id === HOST ? [...actors.values()].find(({ member }) => member.place === on) : actor)?.member ?? {};
    return id === HOST ? { kind: 'host', age, familiar, direction: spots[on][0] < spots[HOST][0] ? 'left' : 'right' } : { kind: 'guest', age, familiar, shows: familiar && !withNothing ? carries?.[0] : undefined };
  }
  function riding({ member }: Actor, ride: Ride, sec: number): Part | null {
    const seat = ride.moon ? null : seatAt(ride, member.who, sec);
    if (!seat) return null;
    const [x, y] = seat.at, low = Math.round(seat.low * 26);
    return { ...member, place: NOWHERE, id: member.who, x: Math.round(x), y: Math.round(y) + low, activity: undefined, face: phone && ground.lived ? 'right' : 'left', open: 0, since: 0, replaced: false, act: { kind: 'ride', age: sec + member.who * 0.7 }, aboard: { in: true, dim: 0, low } };
  }
  /** The same for somebody on the way onto it, as far from the end as the others are from the start. */
  function boards({ goes, trip }: Actor, step: number, u: number): Part['aboard'] {
    if (!goes) return undefined;
    const left = trip!.at.length - 1 - step - u, { inside, off } = berthOf(ground);
    if (left > goes.steps) return undefined;
    return goes.ride.moon ? { in: left - (inside - 1) < 0.5, dim: 0.66 * (1 - clamp((left - (inside - 1)) / 1.6)), low: 0 } : { in: left <= goes.steps - off.length, dim: 0, low: 0 };
  }
  function aboard({ ride, off }: Actor, step: number, u: number): Part['aboard'] {
    if (!ride || step >= off) return undefined;
    if (!ride.moon) return { in: step + 1 <= off - berthOf(ground).off.length, dim: 0, low: 0 };
    const { inside } = berthOf(ground), out = step + u - (inside - 1);
    return { in: out < 0.5, dim: 0.66 * (1 - clamp(out / 1.6)), low: 0 };
  }

  function deeds(actor: Actor, { kind, from, to, who, on, holds, face, toward, uses, blank }: Doing, tick: number): Part['doing'] {
    const other = who === undefined ? undefined : actors.get(who), [x, y] = posOf(actor), [ox, oy] = other ? posOf(other) : [x, y];
    return { kind, age: (tick - from) / TICKS, long: (to - from) / TICKS, on, holds, uses, blank, reach: other && [Math.abs(ox - x), oy - y], behind: face !== toward, high: other && standsUp(other.member) };
  }
  const legOf = (trip: Trip, step: number): Leg | undefined => trip.legs?.filter(({ from }) => from <= step).at(-1);

  function part(actor: Actor, sec: number): Part | null {
    const { trip, views, ride, at } = actor, id = actor.member.who, tick = sec * TICKS;
    const asks = id === HOST && (actor.then?.bearing === 'asking' || actor.member.bearing === 'asking');
    const member: Member = asks ? { ...actor.member, bearing: 'asking', activity: undefined } : actor.member;
    if (ride && sec !== Infinity && (!trip || tick < trip.leaves)) return riding(actor, ride, sec);
    if (actor.goes && trip && tick >= trip.arrives) return actor.goes.ride.moon ? null : riding(actor, actor.goes.ride, sec);
    const own = (place: number): Face => (member.bearing === 'resting' || member.bearing === 'asking' ? 'right' : spots[place][2]);
    if (trip && tick < trip.leaves && actor.had && same(trip.from, spot(actor.had))) {
      const had = member.bearing === 'asking' ? { ...actor.had, bearing: member.bearing } : actor.had, packing = (tick - (trip.leaves - READY)) / READY, [x, y] = trip.from;
      const tool = packing < 0.6 ? toolFor(had) : undefined, busy = packing <= 0 && had.bearing === 'working';
      const base = { ...had, id, x: Math.round(x), y: Math.round(y), tool, since: Infinity, replaced: false };
      if (packing <= 0) return { ...base, face: spots[had.place][2], activity: busy ? had.activity : undefined, open: isManned(had) ? 1 : 0 };
      const heading = views[0].face;
      return { ...base, face: packing > 0.85 ? heading : spots[had.place][2], activity: undefined, stowing: packing, open: !isManned(had) ? 0 : id === HOST ? 1 : 1 - smooth(packing * READY / TICKS / OPEN_SECONDS), gone: had.activity ? packing * READY / TICKS : undefined };
    }
    // Away from their own place it stays laid out as it was.
    const left = id === HOST && !alone ? HOST : trip?.legs ? member.place : undefined, back = left !== undefined && isManned(member) ? left : undefined;
    const asksAt: Part['asksAt'] = asks && left !== undefined && !(trip && tick >= trip.arrives && isHome(actor)) ? [spots[HOST][0], spots[HOST][1]] : undefined;
    const grown = member.activity === 'make' ? clamp((tick - actor.began) / (PIECE * TICKS)) : undefined;
    const roaming = { ...member, grown: actor.errand && trip?.legs?.[0].holds === 'sheet' ? -1 : grown, place: NOWHERE, id, activity: (actor.errand || alone) && member.bearing === 'working' ? member.activity : undefined, tool: undefined, open: 0, since: sec - actor.thoughtAt, replaced: false, back, asksAt, own: actor.had ? [at, spot(actor.had)] : [at] };
    if (trip && tick >= trip.leaves && tick < trip.arrives) {
      const [x, y] = bodyAt(trip, tick), step = stepAt(trip, tick), stop = trip.stops.find(({ from, to }) => tick >= from && tick < to);
      const base = { ...roaming, x: Math.round(x), y: Math.round(y) };
      if (stop || !step) {
        const doing = stop?.doing;
        if (doing && tick < doing.to) return { ...base, face: doing.face ?? 'right', doing: deeds(actor, doing, tick) };
        const met = actors.get(stop?.for ?? -1), [ox] = met ? whereIs({ who: 0, at: posOf(met), trip: met.trip }, tick) : [x + 1];
        const act_ = stop && actor.meets && stop.for >= HOST && (stop.for === HOST || id === HOST) ? meeting(actor, stop.from, sec) : undefined;
        return { ...base, aside: true, act: act_, holds: doing?.holds, face: ox < x ? 'left' : 'right' };
      }
      const on = legOf(trip, step.step);
      return { ...base, face: views[step.step].face, step: stepFor(trip, step, [x, y], views[step.step].view), aboard: actor.goes ? boards(actor, step.step, step.u) : aboard(actor, step.step, step.u), gait: on?.gait, holds: on?.holds, act: id === HOST && actor.meets && !moon ? { kind: 'walkLamp', age: sec } : undefined };
    }
    const doing = actor.here.find(({ from, to }) => tick >= from && tick < to);
    const off = trip && tick < trip.leaves && !same(trip.from, at);
    if (trip && (off || (tick >= trip.arrives && !isHome(actor)))) {
      // Standing somewhere that isn't theirs, or about to leave there once there is a way clear.
      const [x, y] = off ? trip.from : trip.to, view = views.at(off ? 0 : -1), base = { ...roaming, x: Math.round(x), y: Math.round(y) };
      const act_ = id === HOST ? actOf(id, asks, sec) : undefined;
      if (act_) return { ...base, face: 'right', act: act_ };
      return doing ? { ...base, face: doing.face ?? 'right', doing: deeds(actor, doing, tick) } : { ...base, aside: true, face: view?.face ?? 'right', holds: actor.empty && actor.resumed > trip.arrives ? undefined : legOf(trip, off ? 0 : trip.at.length)?.holds };
    }
    if (trip && tick >= trip.arrives && tick < trip.arrives + CLOSING) {
      const [x, y] = trip.to, view = views[views.length - 1];
      return { ...roaming, x: Math.round(x), y: Math.round(y), face: own(member.place), holds: legOf(trip, trip.at.length)?.holds, step: { lead: 1, rise: 0, view: view.view === 'away' ? 'away' : 'near', feet: [[0, 0], [0, 0]] } };
    }
    const lit = smooth((sec - actor.mannedAt) / OPEN_SECONDS), working = member.bearing === 'working', [x, y] = at, afresh = (actor.backAt ?? -Infinity) > actor.thoughtAt, since = sec - (afresh ? actor.backAt! : actor.thoughtAt);
    const act_ = actOf(id, member.bearing === 'asking', sec), pose = sec === Infinity ? poseOf(member) : undefined;
    if (pose) return { ...member, id, x, y, face: pose.face, activity: working ? member.activity : undefined, doing: pose.doing, open: actor.manned ? 1 : 0, since: Infinity, replaced: false };
    const shows = doing && !act_ && member.bearing !== 'asking' ? doing : undefined;
    // A break in the work is still the work, and so is showing it to somebody.
    const goesOn = Math.max(actor.resumed, trip ? trip.arrives + CLOSING : 0, actor.thoughtAt * TICKS), keeps = !shows || !AWAY.has(shows.kind), activity = working && keeps && since >= 0 ? member.activity : undefined;
    return {
      ...member, id, x, y, grown, back: member.place === EDGE ? back : undefined, holds: member.place === EDGE ? heldBy(actor) : undefined, clock: working && (id !== HOST || !TABLE.has(activity)) && sec !== Infinity ? Math.max(0, tick - goesOn) / TICKS : undefined, beat: actor.beats, takes: goesOn > actor.resumed || actor.empty, face: shows?.face ?? own(member.place), activity, tool: act_ || shows ? undefined : toolFor(member), act: act_, doing: shows && deeds(actor, shows, tick),
      open: member.bearing === 'asking' ? 1 : actor.manned ? lit : member.bearing === 'unknown' ? 0 : 1 - lit,
      since: activity ? since : 0, replaced: actor.before !== undefined && !afresh,
      gone: !member.activity && actor.before ? since : working && shows && !keeps ? sec - shows.from / TICKS : undefined,
    };
  }

  /** Somebody in the middle of what they did, in a picture that doesn't move. */
  function poseOf({ who, place, bearing }: Member): { face: Face; doing: NonNullable<Part['doing']> } | undefined {
    const item = posed.find((each) => each.who === who);
    if (!item || bearing === 'asking' || bearing === 'unknown' || (bearing !== 'working' && !isSent(item.kind)) || (who === HOST && talk)) return undefined;
    return { face: sideFor(ground, place), doing: { kind: item.kind, age: POSED[item.kind], long: LASTS[item.kind] } };
  }

  /** Talking to the user goes over whatever they were at, except a signal, a word with a newcomer or a message in their hands. On their way somewhere they only raise a hand, and say nothing until they are with the user. */
  function talking(host: Actor, it: Part, sec: number): Part {
    if (it.id !== HOST) return it;
    const said = { ...it, unheard }, comes = isOver(host) && it.place !== EDGE;
    if (!talk || it.stowing !== undefined || it.aside || it.doing || (it.act && it.act.kind !== 'walkLamp') || ((it.step || comes) && talk.kind === 'speak')) return said;
    const age = sec === Infinity ? TALK_STILL : sec - (talk.kind === 'speak' && host.trip ? Math.max(talk.at, secOf(host.trip.arrives + CLOSING)) : talk.at);
    return { ...said, tool: undefined, act: { kind: talk.kind, age } };
  }

  return {
    ground,
    loadPress(who, to, face, sec) {
      const actor = actors.get(who), tick = now(sec);
      if (!actor || actor.ride || actor.leaving || actor.then || actor.member.bearing === 'unknown' || actor.member.bearing === 'asking'
          || !isHome(actor) || actor.booked > tick || actor.held > tick || (who === HOST && (talk || isOver(actor) || signalling(tick)))) return;
      // They finish what they are at first, if that is only between them and their work.
      const own = actor.here.filter(({ to }) => to > tick), ready = Math.max(tick, freeAt(actor));
      if ((actor.trip && tick < actor.trip.arrives + CLOSING) || own.some(({ kind }) => !ALONE.has(kind))) return;
      const rest = others(tick, actor);
      const empty = unoccupied(actor);
      const route = (from: Point, dest: Point, when: number, holds?: Thing): Trip | null =>
        leg(schedule(way(from, dest, empty), rest, when, PACES.brisk, TICKS), 'brisk', holds);
      const go = route(actor.at, to, ready + ticksFor('gather'), 'sheet');
      // Any longer and the machine would stand idle for too much of the job.
      if (!go || go.arrives - ready > seconds(10)) return;
      const doing: Doing = { kind: 'engage', face, from: go.arrives, to: go.arrives + ticksFor('engage') };
      const home = route(to, actor.at, doing.to);
      if (!home) return;
      send(actor, andThen(go, home, NOWHERE, doing));
      const settles = home.arrives + CLOSING;
      actor.here = [...own, { kind: 'gather', from: ready, to: go.leaves, face: workSide(actor), holds: 'sheet' },
        { kind: 'settle', from: settles, to: settles + ticksFor('settle'), face: workSide(actor) }];
      actor.next = quiet = settles + STRETCH.least;
      return secOf(go.arrives) + CATCHES;
    },
    bring({ how, what }, sec) {
      const host = actors.get(HOST), tick = now(sec);
      brought = undefined;
      if (!host || host.member.bearing === 'asking' || isOver(host) || signalling(tick)) return undefined;
      const { x, y } = keepAt(phone, spots, alone ?? false), { shore, met } = berthOf(ground), to: Point = alone ? [x - 18, y + 13] : host.at;
      const from = how === 'camp' ? doorAt(moon, phone) : how === 'founded' ? (moon ? met : shore) : posOf(host);
      if (how === 'earned' && (isBusy(host, tick) || (!alone && !isHome(host)))) return undefined;
      const leaves = tick + (how === 'founded' ? 2 : ticksFor('gather')), empty = unoccupied(host);
      const trip = same(from, to) ? undefined : leg(schedule(way(from, to, empty), others(tick, host), leaves, PACES.walk, SOON), 'walk', what);
      if (trip === null) return undefined;
      const there = trip ? trip.arrives + CLOSING : leaves, place: Doing = { kind: 'place', from: there, to: there + ticksFor('place'), face: alone ? 'right' : spots[HOST][2], holds: what };
      if (trip) send(host, trip);
      host.here = [...(how === 'founded' ? [] : [{ kind: 'gather' as const, from: tick, to: trip?.leaves ?? leaves, face: (trip ? viewsOf(trip)[0].face : place.face), holds: what }]), place,
        ...(how === 'founded' && host.member.habit && host.member.bearing !== 'working' ? [{ kind: 'habit' as const, from: place.to + 4, to: place.to + 4 + ticksFor('habit'), face: spots[HOST][2] }] : [])];
      musesAt = host.here.at(-1)!.to + QUIET.least;
      restedAt = host.here.at(-1)!.to;
      const down = place.from + seconds(LANDS_AT);
      brought = { trip, down };
      return secOf(down);
    },
    bringing: (sec) => brought !== undefined && sec * TICKS < brought.down && (!brought.trip || actors.get(HOST)?.trip === brought.trip),
    stayFor(who, until) {
      const actor = actors.get(who);
      if (actor) actor.next = Math.max(actor.next, now(until));
    },
    leavePress(who, sec) {
      const actor = actors.get(who), tick = now(sec);
      if (!actor?.trip || !actor.trip.stops.some((s) => s.doing?.kind === 'engage' && s.to > tick)) return;
      // It can be over before they have even set out.
      if (tick < actor.trip.leaves) {
        const own = actor.here.filter(({ from, to, kind }) => ALONE.has(kind) && from <= tick && to > tick);
        halt(actor, tick);
        actor.here = own;
        if (!own.length) actor.thoughtAt = sec;
        return;
      }
      const step = stepOf(actor.trip, tick);
      if (step <= 0 || !canStop(actor, tick)) return;
      const out = cutAt(actor.trip, step);
      const home = leg(schedule(way(out.to, actor.at, unoccupied(actor)), others(tick, actor), Math.max(out.arrives, tick), PACES.brisk, TICKS), 'brisk', 'sheet');
      if (!home) return;
      actor.here = [];
      send(actor, andThen(out, home, NOWHERE));
    },
    visit(place, activity) {
      const guest = fresh({ who: place, place, bearing: 'working', activity }, 0), to = beside(guest);
      const there = to ? way(desk, to, [HOST, place], [guest.at])[0] : undefined;
      return { at: guest.at, to, steps: there?.steps ?? 0, way: there?.at[2] ?? [] };
    },
    way: (from, to) => { const [ax, ay] = spots[from], [bx, by] = spots[to]; return way([ax, ay], [bx, by], [from, to]); },
    update(members, sec, settled, told = [], pending = 0) {
      const here = new Set(members.map(({ who }) => who)), tick = now(sec);
      for (const [who, actor] of [...actors]) {
        if (here.has(who)) {
          // Wanted again after all. Once they are off the ground, somebody has to bring them.
          if (actor.leaving !== undefined && !stays(actor, tick)) actors.delete(who);
        // Nobody has seen whoever is still inside the shuttle.
        } else if (settled || alone || who === HOST || actor.member.bearing === 'unknown' || (actor.ride && (!actor.trip || (moon && tick < actor.trip.leaves)))) actors.delete(who);
        else if (actor.leaving === undefined) Object.assign(actor, { leaving: tick + OFF[moon ? 'moon' : 'harbour'], then: undefined, manned: false, mannedAt: actor.manned ? sec : actor.mannedAt, member: { ...actor.member, bearing: 'resting', activity: undefined }, before: actor.member.activity, thoughtAt: sec });
        // Whoever takes over their place finds it empty.
        else if (isHome(actor)) { const next = members.find(({ place }) => place === actor.member.place); if (next?.fresh || (next && actors.has(next.who))) actor.wanted = true; else if (next) actors.delete(who); }
      }
      news = news.filter(({ who, state }) => here.has(who) || (actors.has(who) && state !== 'new' && state !== 'setting'));
      // This may be another project, whose events are numbered from the start again.
      if (settled) { rides = []; ahead = []; readied.clear(); warmed = 0; news = []; table.length = 0; up = []; quiet = 0; round = null; seen.clear(); restedAt = tick; brought = undefined; musesAt = 0; last = tick - 1; lastSeq = Math.max(0, ...told.map(({ seq }) => seq)); undone.clear(); couriers = []; }
      else catchUp(sec);
      const waited = actors.get(HOST)?.member.bearing === 'waiting', host = members.find(({ who }) => who === HOST);
      if (host?.talk !== talk?.kind) talk = host?.talk && { kind: host.talk, at: sec };
      if (talk && actors.has(HOST)) putDown(actors.get(HOST)!);
      unheard = host?.unheard;
      if (!settled && !alone) for (const item of told) {
        if (item.seq <= lastSeq) continue;
        lastSeq = item.seq;
        const actor = actors.get(item.who);
        if (!actor || actor.ride) continue;
        // One visit does for everything said to somebody meanwhile.
        if (news.some(({ kind, who, state }) => kind === item.kind && who === item.who && state !== 'with')) continue;
        news.push({ ...item, since: tick, state: 'new', until: 0, laid: Infinity });
        actor.held = Math.max(actor.held, tick + STALE + seconds(20));
        // Whoever is waiting for it goes on waiting until it is in their hands, and only then reads it.
        const whose = actors.get(HOST);
        if (item.kind === 'report' && whose?.member.bearing === 'waiting' && !isOver(whose)) whose.held = tick + STALE + seconds(20);
      }
      owed = pending;
      // Whoever is to give up their place for somebody else does that before anything else.
      for (const actor of actors.values()) {
        const mine = members.find(({ who }) => who === actor.member.who);
        if (mine && mine.place !== actor.member.place && members.some(({ who, place }) => who !== actor.member.who && place === actor.member.place)) { news = news.filter(({ who, state }) => who !== mine.who || state !== 'new'); actor.held = Math.min(actor.held, tick); }
      }
      for (const { who, carries = [], consulted } of members) {
        const old = actors.get(who);
        if (settled || !old) continue;
        const got = carries.find((each) => !old.member.carries?.includes(each));
        if (consulted && consulted.at > (old.consultedAt ?? old.member.consulted?.at ?? 0)) Object.assign(old, { turnsTo: consulted, consultedAt: consulted.at });
        else if (got && !old.then?.carries?.includes(got)) old.turnsTo = { at: 0, uses: got };
      }
      for (const member of members) set(alone && member.fresh ? { ...member, fresh: undefined } : member, sec, settled);
      if (!alone && !readied.has('')) {
        readied.add('');
        const edge = spot({ place: EDGE, bearing: 'waiting' });
        ahead.push(() => { way(desk, edge, [HOST, EDGE]); }, () => { way(edge, desk, [HOST, EDGE]); });
      }
      for (const actor of actors.values()) {
        const key = [actor.member.place, actor.member.activity, ...actor.at].join(' ');
        if (actor.member.who === HOST || alone || readied.has(key)) continue;
        readied.add(key);
        getReady(actor);
      }
      if (!waited && actors.get(HOST)?.member.bearing === 'waiting') { restedAt = tick; seen.clear(); }
    },
    handle(done, sec, { settled, still }) {
      posed = still ? done : [];
      if (settled) heard.clear();
      for (const item of done) {
        const { who, kind, at } = item;
        if (at <= (heard.get(who) ?? -Infinity)) continue;
        heard.set(who, at);
        // Something they sent is seen before anything they have looked up since.
        const waits = undone.get(who);
        if (!settled && !(waits && isSent(waits.kind) && !isSent(kind))) undone.set(who, { ...item, since: now(sec) });
      }
    },
    flights: (sec) => couriers.flatMap(({ who: _who, doing: { face }, from, ...it }) => { const age = sec - secOf(from); return age >= 0 && age < FLIES ? [{ ...it, flip: face === 'left', age }] : []; }),
    parts(sec) {
      if (sec !== null) { if (sec >= warmed) { ahead.shift()?.(); warmed = sec + 0.08; } catchUp(sec); }
      return [...actors.values()].flatMap((actor) => { const it = part(actor, sec ?? Infinity); return it ? talking(actor, it, sec ?? Infinity) : []; });
    },
    ride: (sec) => rides.find(({ signal }) => sec >= signal),
    left: (sec) => up.flatMap(({ x, y, from, until }) => (sec * TICKS >= from ? [{ x, y, shows: clamp((until - sec * TICKS) / TICKS) }] : [])),
    tray(sec) {
      const n = Math.max(0, owed - news.filter(({ kind, state, laid }) => kind === 'report' && (state !== 'with' || sec * TICKS < laid)).length), down = table.filter(({ laid }) => sec * TICKS >= laid);
      return Array.from({ length: n }, (_, i) => down[down.length - n + i]?.opened ?? false);
    },
  };
}
