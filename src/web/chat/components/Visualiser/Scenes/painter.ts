import { dropStills, leaveLandsTo } from './stills';
import type { FromPainter, Setting, ToPainter, View, Whereabouts } from './scene';

/** The scenes' canvas while a page shows it. */
export interface Hanging {
  /** The one on the page. It is another once the painter has had to start again. */
  readonly canvas: HTMLCanvasElement;
  show: (view: View, awake: boolean, still: boolean) => void;
  /** The page is done with it, and it stops. */
  leave: () => void;
}
interface Heard { drawn: (setting: Setting, at: Whereabouts[]) => void; moved: (at: Whereabouts[]) => void; up: (setting: Setting, sky: string) => void; failed: (error: Error) => void }

let painter: Worker | null = null;
/** One canvas, for as long as the app is open. */
let canvas: HTMLCanvasElement | null = null;
let shownBy: { heard: Heard; since: number; again: () => void } | null = null;
let asked = 0;

const send = (message: ToPainter, transfer: Transferable[] = []): void => getPainter().postMessage(message, transfer);

function getPainter(): Worker {
  if (painter) return painter;
  const it = painter = new Worker(new URL('./scene.worker.ts', import.meta.url), { type: 'module' });
  painter.onmessage = ({ data }: MessageEvent<FromPainter>) => {
    // One that has been replaced may still have been heard from.
    if (painter !== it) return;
    if (data.type === 'gone') {
      it.terminate();
      painter = canvas = null;
      dropStills();
      shownBy?.again();
      return;
    }
    // One drawn for the conversation before this one is not a picture of this one.
    if (data.type === 'still' || data.type === 'lands' || !shownBy || data.asked <= shownBy.since) return;
    if (data.type === 'moved') shownBy.heard.moved(data.at);
    else if (data.type === 'up') shownBy.heard.up(data.setting, data.sky);
    else shownBy.heard.drawn(data.setting, data.at);
  };
  painter.onerror = (event) => {
    // A canvas given away can't be given again, so the next visit starts with new ones.
    painter?.terminate();
    painter = canvas = null;
    shownBy?.heard.failed(new Error(event.message));
  };
  return painter;
}

// With no painter there is nothing to hand them to, and none is started for it.
leaveLandsTo((lands) => { if (painter) send({ type: 'lands', lands }, lands.map(({ picture }) => picture)); });

/** Paints what stands still before it is first shown. */
export function warm(setting: Setting): void {
  if (typeof Worker !== 'undefined') send({ type: 'prepare', setting });
}

function canvasFor(): HTMLCanvasElement {
  if (canvas) return canvas;
  canvas = document.createElement('canvas');
  const offscreen = canvas.transferControlToOffscreen();
  send({ type: 'hang', canvas: offscreen }, [offscreen]);
  return canvas;
}

export function hang(heard: Heard): Hanging {
  if (!('transferControlToOffscreen' in HTMLCanvasElement.prototype)) throw new Error('This browser can’t draw away from the page');
  let onPage = canvasFor(), fresh = true, last: Parameters<Hanging['show']> | undefined;
  const show: Hanging['show'] = (view, awake, still) => {
    last = [view, awake, still];
    send({ type: 'show', view, awake, still, fresh, asked: ++asked });
    fresh = false;
  };
  /** Everyone is where they are, as on a new visit. The last picture stays up until there is another. */
  const again = (): void => {
    const next = canvasFor();
    fresh = true;
    mine.since = asked;
    mine.heard = {
      ...heard,
      drawn: (...now) => {
        mine.heard = heard;
        heard.drawn(...now);
        // It reaches the page a frame after the painter has finished it.
        requestAnimationFrame(() => requestAnimationFrame(() => {
          if (shownBy !== mine || canvas !== next) return;
          onPage.replaceWith(next);
          onPage = next;
        }));
      },
    };
    if (last) show(...last);
  };
  const mine = { heard, since: asked, again };
  shownBy = mine;
  return {
    get canvas() { return onPage; },
    show,
    leave: () => {
      // The next page may have taken it over already.
      if (shownBy !== mine) return;
      shownBy = null;
      if (painter) send({ type: 'rest' });
    },
  };
}
