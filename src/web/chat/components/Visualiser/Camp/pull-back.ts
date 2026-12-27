/**
 * From somebody's camp to the project it has become. The tent stays where it
 * is in sight, and the view draws back from it to take in the rest.
 */
import type { Point } from '../Walking/ground';

const FADE_MS = 700;
const BACK_MS = 2600;
export interface Seen { zoom: number; padX: number; padY: number; tent: Point }

export interface PullBack { /** The new place is up. */ to: (ground: HTMLElement, now: Seen) => void; drop: () => void }

/** Puts the picture as it is over the view, where it stays while another is laid out under it. */
export function lift(view: HTMLElement, drawn: HTMLCanvasElement, zoom: number): HTMLCanvasElement | null {
  const { clientWidth: width, clientHeight: height, scrollLeft, scrollTop } = view, over = document.createElement('canvas'), dpr = window.devicePixelRatio;
  if (!width || !height || !drawn.width) return null;
  over.width = Math.round(width * dpr);
  over.height = Math.round(height * dpr);
  over.className = 'scene-before';
  over.setAttribute('aria-hidden', '');
  const g = over.getContext('2d')!;
  g.imageSmoothingEnabled = false;
  g.drawImage(drawn, -scrollLeft * dpr, -scrollTop * dpr, drawn.width * zoom * dpr, drawn.height * zoom * dpr);
  view.after(over);
  return over;
}

/** Keeps the picture as it is over the view while the new one is laid out. */
export function pullBack(view: HTMLElement, drawn: HTMLCanvasElement, was: Seen): PullBack | null {
  const { clientWidth: width, clientHeight: height, scrollLeft, scrollTop } = view, over = lift(view, drawn, was.zoom);
  if (!over) return null;
  const tentAt = [(was.padX + was.tent[0]) * was.zoom - scrollLeft, (was.padY + was.tent[1]) * was.zoom - scrollTop];
  return {
    drop: () => over.remove(),
    to(ground, now) {
      const scale = was.zoom / now.zoom, across = (at: number, scroll: number, tent: number, whole: number, room: number): number => (
        // No further than the picture goes.
        Math.max(room - whole * scale, Math.min(0, at - tent * scale)) + scroll);
      const x = across(tentAt[0], view.scrollLeft, (now.padX + now.tent[0]) * now.zoom, ground.offsetWidth, width), y = across(tentAt[1], view.scrollTop, (now.padY + now.tent[1]) * now.zoom, ground.offsetHeight, height);
      ground.animate([{ transform: `translate(${x}px, ${y}px) scale(${scale})`, transformOrigin: '0 0' }, { transform: 'none', transformOrigin: '0 0' }], { duration: BACK_MS, easing: 'cubic-bezier(.45, 0, .2, 1)' });
      over.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE_MS, easing: 'ease-out', fill: 'forwards' }).finished.then(() => over.remove(), () => over.remove());
    },
  };
}
