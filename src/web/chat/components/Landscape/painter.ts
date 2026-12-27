import type { Sky, Totals } from './art/types';
import { isHome, type FromPainter, type SceneEnv, type SceneName, type ToPainter } from './scene';

type Heard = (message: Exclude<FromPainter, { type: 'gone' }> | { type: 'failed' }) => void;

/** A view's canvas while a page shows it. */
interface Hanging {
  /** It is another once the painter has had to start again. */
  readonly canvas: HTMLCanvasElement;
  update: (env: SceneEnv, awake: boolean) => void;
  point: (at: [x: number, y: number] | null) => void;
  pick: (at: [x: number, y: number]) => void;
  /** The page is done with it: it settles, stops and waits for the next visit. */
  leave: () => void;
}

interface Kept {
  canvas: HTMLCanvasElement;
  /** What it was last drawn for. */
  env: SceneEnv | null;
  awake: boolean;
  /** What takes the canvas's place as soon as it has its picture. */
  next?: HTMLCanvasElement;
  /** The page showing it now. */
  shownBy: Heard | null;
}

type Painter = 'moon' | 'rest';
const painterOf = (scene: SceneName): Painter => (scene === 'moon' ? 'moon' : 'rest');
const painters = new Map<Painter, Worker>();
/** One canvas for each view, for as long as the app is open. A canvas holds its picture while it is off the page. */
const kept = new Map<SceneName, Kept>();

const send = (message: ToPainter, transfer: Transferable[] = []): void => getPainter(painterOf(message.scene)).postMessage(message, transfer);

/**
 * Landscapes are drawn away from the page. The Moon has a worker to itself, started when it is first wanted, so that
 * drawing one of Home's landscapes for the first time never holds up the other while it is on show.
 */
function getPainter(name: Painter): Worker {
  const known = painters.get(name);
  if (known) return known;
  const painter = new Worker(new URL('./landscape.worker.ts', import.meta.url), { type: 'module' });
  painters.set(name, painter);
  painter.onmessage = ({ data }: MessageEvent<FromPainter>) => {
    // One that has been replaced may still have been heard from.
    if (painters.get(name) !== painter) return;
    if (data.type === 'gone') {
      painter.terminate();
      painters.delete(name);
      for (const [scene, it] of kept) if (painterOf(scene) === name) again(scene, it);
      return;
    }
    const it = kept.get(data.scene);
    if (data.type === 'drawn' && it) {
      if (it.next) replace(it, it.next);
      else it.canvas.classList.replace('opacity-0', 'opacity-100');
    }
    it?.shownBy?.(data);
  };
  painter.onerror = (event) => {
    console.error('The landscape could not be drawn:', event.message);
    for (const [scene, { shownBy }] of kept) if (painterOf(scene) === name) shownBy?.({ type: 'failed' });
  };
  return painter;
}

/** Has a new painter draw it as it was. The last picture stays up until there is another. */
function again(scene: SceneName, it: Kept): void {
  it.next = newCanvas(scene);
  if (!it.env) return;
  if (it.shownBy) send({ type: 'update', scene, env: it.env, awake: it.awake });
  else settle(scene, it, it.env);
}

function replace(it: Kept, next: HTMLCanvasElement): void {
  // It reaches the page a frame after the painter has finished it.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (it.next !== next) return;
    next.style.transition = it.canvas.style.transition;
    next.classList.replace('opacity-0', 'opacity-100');
    it.canvas.replaceWith(next);
    it.canvas = next;
    it.next = undefined;
  }));
}

function newCanvas(scene: SceneName): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  // A picture kept from a visit at another size is cropped, never stretched, until it is drawn again.
  canvas.className = 'block h-full w-full object-cover opacity-0 transition-opacity duration-200 motion-reduce:transition-none';
  const offscreen = canvas.transferControlToOffscreen();
  send({ type: 'hang', scene, canvas: offscreen }, [offscreen]);
  return canvas;
}

/** Null in a browser that can't draw away from the page (Safari before 16.4). */
function canvasFor(scene: SceneName): Kept | null {
  const known = kept.get(scene);
  if (known) return known;
  if (typeof Worker === 'undefined' || !('transferControlToOffscreen' in HTMLCanvasElement.prototype)) return null;
  const it: Kept = { canvas: newCanvas(scene), env: null, awake: false, shownBy: null };
  kept.set(scene, it);
  return it;
}

function settle(scene: SceneName, it: Kept, env: SceneEnv): void {
  it.env = env;
  send({ type: 'settle', scene, env });
}

export function hang(scene: SceneName, heard: Heard): Hanging | null {
  const it = canvasFor(scene);
  if (!it) return null;
  it.shownBy = heard;
  return {
    get canvas() { return it.canvas; },
    update: (env, awake) => {
      it.env = env;
      it.awake = awake;
      send({ type: 'update', scene, env, awake });
    },
    point: (at) => send({ type: 'point', scene, at }),
    pick: (at) => send({ type: 'pick', scene, at }),
    leave: () => {
      // The next page may have taken it over already.
      if (it.shownBy !== heard) return;
      it.shownBy = null;
      send({ type: 'point', scene, at: null });
      // Nobody is pointing at a place, and the train is not half way over the bridge, when the next visit begins.
      if (it.env) settle(scene, it, { ...it.env, home: it.env.home && { ...it.env.home, departed: null, lit: [] } });
    },
  };
}

/** The size a view will probably have on its first visit. A wrong guess is put right on arrival. */
function guess(scene: SceneName): { width: number; height: number } {
  const wide = window.innerWidth >= 768;
  if (!isHome(scene)) return { width: Math.min(window.innerWidth, 608), height: 156 };
  const row = Math.max((window.innerWidth - (wide ? 338 : 0)) / 600, (window.innerHeight - (wide ? 44 : 0)) / 506);
  return { width: row * 600, height: row * 506 };
}

/** Draws each of these that no page is showing, once, so that it opens on the right picture. */
export function prepare(scenes: SceneName[], { time, rise, set, weather, still }: Sky & { still: boolean }, totals: Totals): void {
  for (const scene of scenes) {
    const it = canvasFor(scene);
    if (!it || it.shownBy) continue;
    const { width, height, dpr } = it.env ?? { ...guess(scene), dpr: window.devicePixelRatio || 1 };
    const env: SceneEnv = { time, rise, set, weather, still, width, height, dpr, home: isHome(scene) ? { totals, departed: null, lit: [] } : undefined };
    if (JSON.stringify(env) !== JSON.stringify(it.env)) settle(scene, it, env);
  }
}
