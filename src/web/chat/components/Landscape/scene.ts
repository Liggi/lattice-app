import type { Place, Sky, Totals } from './art/types';

/** The landscapes Home can show: the first one, and the Moon. */
export type HomeScene = 'home' | 'moon';
export type SceneName = HomeScene | 'village' | 'camp';
export const isHome = (scene: SceneName): scene is HomeScene => scene === 'home' || scene === 'moon';

/** What a scene is drawn for: the hour and the weather, and the space it fills, in CSS pixels. */
export interface SceneEnv extends Sky {
  /** The person asked for less motion: one picture, redrawn only when something changes. */
  still: boolean;
  width: number;
  height: number;
  dpr: number;
  home?: HomeState;
}

/** What Home's landscape shows beyond the hour and the weather. */
export interface HomeState {
  totals: Totals;
  /** When the last train set off, by sharedNow(), or null before anyone has asked for it. */
  departed: number | null;
  /** Places whose labels are pointed at or focused. */
  lit: Place[];
}

/** A picture that is drawn again and again on one canvas. It sizes the canvas itself. */
export interface Scene {
  /** `frame` is the time in tenths of a second, and falls between them. Returns true while something is easing, to be asked again sooner. */
  draw: (canvas: OffscreenCanvas, frame: number, env: SceneEnv) => boolean;
  /** The place whose artwork is at this point of the canvas. `held` keeps its hold across small gaps. */
  at?: (x: number, y: number, env: SceneEnv, held: Place | null) => Place | null;
}

/** The time in milliseconds on a clock the page and the painter share. performance.now() alone starts at zero in each. */
export const sharedNow = (): number => performance.timeOrigin + performance.now();

/** How long the last train takes, from the first lamp to a seat by the fire, in seconds. */
export const RIDE = 13.6;

export type ToPainter =
  | { type: 'hang'; scene: SceneName; canvas: OffscreenCanvas }
  /** Draw this and, while `awake`, keep it moving. It is not awake while nobody can see it. */
  | { type: 'update'; scene: SceneName; env: SceneEnv; awake: boolean }
  /** Finish the picture for these conditions and stop there. The next visit opens on it. */
  | { type: 'settle'; scene: SceneName; env: SceneEnv }
  | { type: 'point'; scene: SceneName; at: [x: number, y: number] | null }
  | { type: 'pick'; scene: SceneName; at: [x: number, y: number] };

export type FromPainter =
  /** Everything it had painted has gone, so it stops. The page starts another. */
  | { type: 'gone' }
  /** The first picture of a visit, or one finished ahead of it. */
  | { type: 'drawn'; scene: SceneName }
  | { type: 'aimed'; scene: SceneName; place: Place | null }
  | { type: 'picked'; scene: SceneName; place: Place | null };
