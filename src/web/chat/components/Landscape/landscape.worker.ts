/* Draws the landscape away from the page, so that laying out a town never holds up a click or a scroll. */
import { home } from './art/home';
import type { Place } from './art/types';
import { keptAreGone, LOOK_MS } from './kept';
import { settlement } from './moon/settlement';
import { createPace, type Pace } from './pace';
import { camp } from './strips/camp';
import { village } from './strips/village';
import { isHome, type FromPainter, type Scene, type SceneEnv, type SceneName, type ToPainter } from './scene';

const SCENES: Record<SceneName, () => Scene> = { home: () => home, moon: settlement, village: () => village, camp: () => camp };

interface Hung {
  name: SceneName;
  scene: Scene;
  canvas: OffscreenCanvas;
  env: SceneEnv | null;
  timer: ReturnType<typeof setTimeout> | null;
  pace: Pace;
  drawn: boolean;
  pointer: [x: number, y: number] | null;
  aimed: Place | null;
  /** When it last stopped moving, or null while it moves. */
  stoppedAt: number | null;
  /** How long it has stood still in all. Its clouds and boats go on from where they were. */
  stood: number;
}

const scope = globalThis as unknown as {
  postMessage: (message: FromPainter) => void;
  onmessage: ((event: MessageEvent<ToPainter>) => void) | null;
};
const hung = new Map<SceneName, Hung>();

function rest(it: Hung): void {
  if (it.timer !== null) clearTimeout(it.timer);
  it.timer = null;
  it.pace.stop();
}

/** Draws after whatever has already arrived, so a burst of changes makes one picture. */
function wake(it: Hung): void {
  rest(it);
  it.timer = setTimeout(() => draw(it), 0);
}

function move(it: Hung): void {
  if (it.stoppedAt === null) return;
  it.stood += performance.now() - it.stoppedAt;
  it.stoppedAt = null;
}

function stop(it: Hung): void {
  rest(it);
  it.stoppedAt ??= performance.now();
}

function aim(it: Hung): void {
  if (!it.env || !it.scene.at) return;
  const place = it.pointer ? it.scene.at(...it.pointer, it.env, it.aimed) : null;
  if (place === it.aimed) return;
  it.aimed = place;
  scope.postMessage({ type: 'aimed', scene: it.name, place });
}

function stopIfGone(): boolean {
  if (!keptAreGone()) return false;
  for (const each of hung.values()) stop(each);
  scope.postMessage({ type: 'gone' });
  return true;
}
/** While nothing moves, it still has to stay on the page. */
function lookAgain(it: Hung): void {
  it.timer = setTimeout(() => { if (!stopIfGone()) lookAgain(it); }, LOOK_MS);
}

function draw(it: Hung): void {
  const { scene, env } = it;
  if (!env?.width || !env.height || (isHome(it.name) && !env.home)) return;
  if (stopIfGone()) return;
  const easing = scene.draw(it.canvas, env.still ? 0 : ((it.stoppedAt ?? performance.now()) - it.stood) / 100, env);
  if (!it.drawn) {
    it.drawn = true;
    scope.postMessage({ type: 'drawn', scene: it.name });
  }
  aim(it);
  if (easing || (!env.still && it.stoppedAt === null)) it.pace.next(() => draw(it));
  else if (it.stoppedAt === null) lookAgain(it);
}

keptAreGone();
scope.onmessage = ({ data }) => {
  if (data.type === 'hang') {
    hung.set(data.scene, {
      name: data.scene, scene: SCENES[data.scene](), canvas: data.canvas, env: null, timer: null, pace: createPace(), drawn: false,
      pointer: null, aimed: null, stoppedAt: performance.now(), stood: 0,
    });
    return;
  }
  const it = hung.get(data.scene);
  if (!it) return;
  if (data.type === 'update') {
    it.env = data.env;
    if (data.awake) {
      if (it.stoppedAt !== null) it.drawn = false;
      move(it);
      wake(it);
    } else stop(it);
  } else if (data.type === 'settle') {
    it.env = data.env;
    stop(it);
    wake(it);
  } else if (data.type === 'point') {
    it.pointer = data.at;
    aim(it);
  } else {
    const place = it.env && it.scene.at ? it.scene.at(...data.at, it.env, it.aimed) : null;
    scope.postMessage({ type: 'picked', scene: it.name, place });
  }
};
