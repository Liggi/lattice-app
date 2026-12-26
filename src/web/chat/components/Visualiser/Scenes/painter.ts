import type { FromPainter, Setting, ToPainter, View, Whereabouts } from './scene';

/** The scenes' canvas while a page shows it. */
export interface Hanging {
  canvas: HTMLCanvasElement;
  show: (view: View, awake: boolean, still: boolean) => void;
  /** The page is done with it, and it stops. */
  leave: () => void;
}
interface Heard { drawn: (setting: Setting, at: Whereabouts[]) => void; moved: (at: Whereabouts[]) => void; failed: (error: Error) => void }

let painter: Worker | null = null;
/** One canvas, for as long as the app is open. */
let canvas: HTMLCanvasElement | null = null;
let shownBy: { heard: Heard; since: number } | null = null;
let asked = 0;

const send = (message: ToPainter, transfer: Transferable[] = []): void => getPainter().postMessage(message, transfer);

function getPainter(): Worker {
  if (painter) return painter;
  painter = new Worker(new URL('./scene.worker.ts', import.meta.url), { type: 'module' });
  painter.onmessage = ({ data }: MessageEvent<FromPainter>) => {
    // One drawn for the conversation before this one is not a picture of this one.
    if (data.type === 'still' || !shownBy || data.asked <= shownBy.since) return;
    if (data.type === 'moved') shownBy.heard.moved(data.at);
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

/** Paints what stands still before it is first shown. */
export function warm(setting: Setting): void {
  if (typeof Worker !== 'undefined') send({ type: 'prepare', setting });
}

export function hang(heard: Heard): Hanging {
  if (!('transferControlToOffscreen' in HTMLCanvasElement.prototype)) throw new Error('This browser can’t draw away from the page');
  if (!canvas) {
    canvas = document.createElement('canvas');
    const offscreen = canvas.transferControlToOffscreen();
    send({ type: 'hang', canvas: offscreen }, [offscreen]);
  }
  const mine = { heard, since: asked };
  shownBy = mine;
  let fresh = true;
  return {
    canvas,
    show: (view, awake, still) => {
      send({ type: 'show', view, awake, still, fresh, asked: ++asked });
      fresh = false;
    },
    leave: () => {
      // The next page may have taken it over already.
      if (shownBy !== mine) return;
      shownBy = null;
      if (painter) send({ type: 'rest' });
    },
  };
}
