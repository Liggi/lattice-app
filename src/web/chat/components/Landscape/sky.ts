import { useMemo, useSyncExternalStore } from 'react';
import { parseJson } from '@/utils/json';
import type { Sky, Weather } from './art/types';

/**
 * The hour, daylight and weather that every landscape in the app shares.
 *
 * It follows this device's clock under a clear sky, with sunrise at 7 and
 * sunset at 19, until someone picks a town. Then it follows that town's clock,
 * daylight and current weather, read from Open-Meteo; nothing is asked of
 * Open-Meteo before that. An hour or weather set by hand is a preview, kept
 * until the page is loaded again.
 *
 * Plugins read the same sky from localStorage['lattice:sky'] and hear changes
 * through the window event 'lattice:sky', whose detail is the same object.
 */
interface SkyRecord {
  /** Set by hand, in hours; null follows the clock. */
  hour: number | null;
  /** The town's time zone; null is this device's own. */
  zone: string | null;
  rise: number;
  set: number;
  weather: Weather;
}

interface Town {
  name: string;
  latitude: number;
  longitude: number;
}

interface TownSky extends Town {
  zone: string;
  rise: number;
  set: number;
  weather: Weather;
  readAt: number;
}

interface SkyView extends Sky {
  town: string | null;
  /** The hour or the weather was set by hand. */
  previewing: boolean;
  playing: boolean;
}

interface State {
  town: TownSky | null;
  hour: number | null;
  weather: Weather | null;
}

const SKY_KEY = 'lattice:sky';
const TOWN_KEY = 'lattice:sky-town';
const RISE = 7;
const SET = 19;
const DAY_MS = 18_000;
const PLAY_STEP_MS = 100;
/** Open-Meteo works out current conditions once every 15 minutes. */
const TOWN_FRESH_MS = 15 * 60_000;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const isWeather = (value: unknown): value is Weather => value === 'clear' || value === 'cloud' || value === 'rain' || value === 'snow';

function isTownSky(value: unknown): value is TownSky {
  return isRecord(value) && typeof value.name === 'string' && typeof value.zone === 'string' && isWeather(value.weather)
    && [value.latitude, value.longitude, value.rise, value.set, value.readAt].every(Number.isFinite);
}

function storedTown(): TownSky | null {
  try {
    const parsed = parseJson(localStorage.getItem(TOWN_KEY) ?? 'null');
    return isTownSky(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function store(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private windows can refuse storage; the sky still works until reload.
  }
}

let state: State = { town: storedTown(), hour: null, weather: null };
let playing: { from: number; at: number; timer: ReturnType<typeof setInterval> } | null = null;
let asking = false;
const watchers = new Set<() => void>();

function recordOf({ town, hour, weather }: State): SkyRecord {
  return { hour, zone: town?.zone ?? null, rise: town?.rise ?? RISE, set: town?.set ?? SET, weather: weather ?? town?.weather ?? 'clear' };
}

function clock(zone: string | null): number {
  const now = new Date();
  if (!zone) return now.getHours() + now.getMinutes() / 60;
  const [hours, minutes] = now.toLocaleTimeString('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit' }).split(':').map(Number);
  return hours + minutes / 60;
}

/** The light by the clock, or as it was set by hand. */
function lightNow(): Sky {
  const { hour, zone, ...light } = recordOf(state);
  return { ...light, time: hour ?? clock(zone) };
}

function look(): SkyView {
  const light = lightNow();
  const played = playing ? (playing.from + (24 * (performance.now() - playing.at)) / DAY_MS) % 24 : null;
  return {
    ...light,
    time: played ?? light.time,
    town: state.town?.name ?? null,
    previewing: state.hour !== null || state.weather !== null,
    playing: playing !== null,
  };
}

let view = look();

function refresh(): void {
  const next = look();
  if ((Object.keys(next) as Array<keyof SkyView>).every((key) => next[key] === view[key])) return;
  view = next;
  for (const watcher of watchers) watcher();
}

function publish(): void {
  const detail = recordOf(state);
  store(SKY_KEY, detail);
  window.dispatchEvent(new CustomEvent<SkyRecord>('lattice:sky', { detail }));
}

function change(next: Partial<State>): void {
  stopPlaying();
  state = { ...state, ...next };
  if ('town' in next) store(TOWN_KEY, state.town);
  publish();
  refresh();
}

/** A preview from before this page was loaded is over; what plugins read says so too. */
if (typeof window !== 'undefined') publish();

let clockTimer: ReturnType<typeof setTimeout> | null = null;

function tick(): void {
  if (clockTimer !== null) clearTimeout(clockTimer);
  clockTimer = setTimeout(tick, 60_000 - (Date.now() % 60_000));
  if (document.hidden) return;
  refresh();
  const { town } = state;
  if (town && !asking && Date.now() - town.readAt > TOWN_FRESH_MS) {
    // The last reading stays up; the next minute asks again.
    readTown(town).catch((error: unknown) => console.warn('Could not refresh the weather for the landscape:', error));
  }
}

function subscribe(watcher: () => void): () => void {
  if (!watchers.size) {
    document.addEventListener('visibilitychange', tick);
    void Promise.resolve().then(tick);
  }
  watchers.add(watcher);
  return () => {
    watchers.delete(watcher);
    if (watchers.size) return;
    document.removeEventListener('visibilitychange', tick);
    if (clockTimer !== null) clearTimeout(clockTimer);
    clockTimer = null;
    stopPlaying();
  };
}

export function setHour(hour: number): void {
  change({ hour });
}

export function setWeather(weather: Weather): void {
  change({ weather });
}

/** Ends a preview: the clock and the town's own weather again. */
export function endPreview(): void {
  change({ hour: null, weather: null });
}

export function forgetTown(): void {
  change({ town: null, hour: null, weather: null });
}

/** Runs through a whole day from the hour on screen, and ends where it began. */
export function playDay(): void {
  stopPlaying();
  playing = {
    from: view.time,
    at: performance.now(),
    timer: setInterval(() => {
      if (playing && performance.now() - playing.at >= DAY_MS) stopPlaying();
      refresh();
    }, PLAY_STEP_MS),
  };
  refresh();
}

export function stopPlaying(): void {
  if (!playing) return;
  clearInterval(playing.timer);
  playing = null;
  refresh();
}

/** Open-Meteo is told a search or a place, and nothing about who is asking. */
async function askOpenMeteo(url: string, params: Record<string, string>): Promise<unknown> {
  const response = await fetch(`${url}?${new URLSearchParams(params).toString()}`, { credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (!response.ok) throw new Error(`Open-Meteo answered ${response.status}`);
  return response.json();
}

export async function findTowns(name: string): Promise<Array<Town & { where: string }>> {
  const found = await askOpenMeteo('https://geocoding-api.open-meteo.com/v1/search', { name, count: '5' });
  const results = isRecord(found) && Array.isArray(found.results) ? found.results.filter(isRecord) : [];
  return results.flatMap(({ name: town, latitude, longitude, admin1, country }) =>
    typeof town === 'string' && typeof latitude === 'number' && typeof longitude === 'number'
      ? [{ name: town, latitude, longitude, where: [admin1, country].filter((part) => typeof part === 'string').join(', ') }]
      : []);
}

/** WMO weather codes, as Open-Meteo gives them. */
function weatherOf(code: number): Weather {
  if (code < 2) return 'clear';
  if (code < 50) return 'cloud';
  return (code >= 71 && code <= 77) || code === 85 || code === 86 ? 'snow' : 'rain';
}

const hourOf = (stamp: unknown): number => {
  const [, hours, minutes] = /T(\d\d):(\d\d)/.exec(String(stamp)) ?? [];
  return Number(hours) + Number(minutes) / 60;
};

async function readTown({ name, latitude, longitude }: Town): Promise<TownSky> {
  asking = true;
  try {
    const answer = await askOpenMeteo('https://api.open-meteo.com/v1/forecast', {
      latitude: latitude.toFixed(2), longitude: longitude.toFixed(2),
      current: 'weather_code', daily: 'sunrise,sunset', timezone: 'auto', forecast_days: '1',
    });
    const { timezone, current, daily } = isRecord(answer) ? answer : {};
    const [rise, set] = isRecord(daily) && Array.isArray(daily.sunrise) && Array.isArray(daily.sunset)
      ? [hourOf(daily.sunrise[0]), hourOf(daily.sunset[0])] : [NaN, NaN];
    const code = isRecord(current) ? current.weather_code : null;
    const town = { name, latitude, longitude, zone: timezone, rise, set, weather: typeof code === 'number' ? weatherOf(code) : null, readAt: Date.now() };
    if (!isTownSky(town)) throw new Error('Open-Meteo has no daylight or weather for this place');
    // A town chosen or forgotten while this one was being read wins.
    if (state.town && state.town.latitude === latitude && state.town.longitude === longitude) {
      state = { ...state, town };
      store(TOWN_KEY, town);
      publish();
      refresh();
    }
    return town;
  } finally {
    asking = false;
  }
}

export async function chooseTown(town: Town): Promise<void> {
  change({ town: await readTown(town), hour: null, weather: null });
}

const REDUCED = '(prefers-reduced-motion: reduce)';

function watchMotion(watcher: () => void): () => void {
  const query = window.matchMedia(REDUCED);
  query.addEventListener('change', watcher);
  return () => query.removeEventListener('change', watcher);
}

/** The sky now. It changes each minute, when the weather does, and whenever someone previews another hour. */
export function useSky(): SkyView & { still: boolean } {
  const sky = useSyncExternalStore(subscribe, () => view);
  const still = useSyncExternalStore(watchMotion, () => window.matchMedia(REDUCED).matches);
  return useMemo(() => ({ ...sky, still }), [sky, still]);
}

/** Often enough that a picture kept from earlier is never lit wrongly enough to notice. */
const RESTING_MS = 5 * 60_000;
let resting = lightNow();

function watchResting(watcher: () => void): () => void {
  const read = (): void => {
    if (document.hidden) return;
    const next = lightNow();
    if ((Object.keys(next) as Array<keyof Sky>).every((key) => next[key] === resting[key])) return;
    resting = next;
    watcher();
  };
  const timer = setInterval(read, RESTING_MS);
  window.addEventListener('lattice:sky', read);
  document.addEventListener('visibilitychange', read);
  read();
  return () => {
    clearInterval(timer);
    window.removeEventListener('lattice:sky', read);
    document.removeEventListener('visibilitychange', read);
  };
}

/** The light for pictures no page is showing: read every few minutes and when it is changed, and never from Open-Meteo. */
export function useRestingSky(): Sky & { still: boolean } {
  const light = useSyncExternalStore(watchResting, () => resting);
  const still = useSyncExternalStore(watchMotion, () => window.matchMedia(REDUCED).matches);
  return useMemo(() => ({ ...light, still }), [light, still]);
}
