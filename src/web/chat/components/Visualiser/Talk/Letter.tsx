import { type JSX, type RefObject, useCallback, useLayoutEffect, useRef } from 'react';
import type { Spot } from './Talk';

/** Whether what they sent is still on its way, has been read, or has an answer. */
export type Phase = 'waiting' | 'sent' | 'voice';

interface Room {
  host: Spot | null;
  frame: RefObject<HTMLDivElement | null>;
  scroller: RefObject<HTMLDivElement | null>;
}

const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(value, high));
/** The row of buttons at the letter's edge. */
const TOOLS = 44;
/** The highest a letter is, under them. */
export const topOf = (tall: boolean, tools = TOOLS): number => (tall ? 13 : tools + 6);
/** From the letter to whoever is speaking, for its point. */
const AIR = 23;
/** Shorter than these, as over a phone's keyboard, there is less round the words. */
export const TIGHT = 400;
export const LOW = 285;
/** From this width there is room beside the letter for a name and the buttons (talk.css has it too). */
export const WIDE = 540;
/** The row at the letter's foot. */
export const ROW = 48;
/** A letter this tall has its buttons under it, beside whoever is speaking. */
const SIDE_TOOLS = 260;
/** The most of what the user sent that shows at once: this, or half the picture where that is more. */
const MOST_SENT = 180;
/** From it to the reply box, and at least that to the top of the picture. */
export const MARGIN = 8;
const PAN_MS = 305;
/** Left clear round a question and whoever asks it, where there is room for more of the letter. */
const ROUND = 32;

/** The quick replies, which open under their row: three more and a line (quick-replies.css). */
export const CHOICES = 137;
/** And where they open over a button: what is round them as well. */
export const OVER = 143;

/** What the question before Go ahead takes more than the row, on a short screen. */
const ASKS = 36;

/** How far the picture has been brought down from the top of the view, for a question that needs more room over whoever asks it than the picture has. */
export const skyOf = (view: HTMLElement): number => parseFloat(view.style.getPropertyValue('--talk-sky')) || 0;

/**
 * The most the words may take up, clear of the speaker from head to foot, the letter's point and buttons, and a short question under it.
 * `long` is a letter that takes what room there is, for a question or because the user made it taller. Only then does it go over a speaker who is too far up the picture to stand under it.
 * `paper` is a question on the letter, which has the picture brought down for it rather than go over whoever asks.
 * `sent` is how tall what the user sent is, with what is being done about it. Over a phone's keyboard that comes before keeping clear of the speaker, or it would be cut.
 */
export function roomFor(room: number, host: Spot, phase: Phase, { long, tall, paper, aside, sent, choosing }: { long: boolean; tall: boolean; paper: boolean; aside: boolean; sent: number; choosing?: boolean }): number {
  const voice = phase === 'voice', tools = room < LOW || (voice && long) ? 0 : TOOLS;
  const clear = room - host.height - AIR - (voice ? tools + (long ? 30 : 47) + (aside ? 78 : 0) + (paper && !tall && room >= TIGHT ? ROUND : 0) : 34);
  // With a reply menu the space above the picture is available, as with a question.
  if (choosing) return clamp(clear, 42, 464);
  // The picture has a top, and they can be no lower in the view than they are from it.
  const sky = !tall && !paper ? host.top - host.height - AIR - tools - 21 : room;
  const most = Math.max(MOST_SENT, room / 2);
  if (!voice) return Math.floor(Math.max(42, Math.min(clear, most), Math.min(sent, room - 2 * MARGIN, most)));
  return Math.max(42, Math.min(clear, sky, long ? room : Math.min(464, room * 0.6)));
}

/**
 * Puts the words over the head of whoever is speaking, and what the user sends over the reply box. The picture is
 * moved to make room once, when there is something to read. After that the words keep still, and only their point
 * follows the speaker about. The user's own hand on the picture wins, and it goes back when the words are put away.
 */
export function useAnchor({ host, frame, scroller, phase, paper, box, still }: Room & { phase: Phase; paper: boolean; box: RefObject<HTMLDivElement | null>; still: boolean }): () => void {
  const held = useRef<{ top: number; left: number; width: number; byHand: boolean; /** Where the speaker's feet are in the view while there is something to read. */ feet?: number; pan?: { at: number; from: number } } | null>(null);
  const frameId = useRef(0), again = useRef<() => void>(() => {});
  useLayoutEffect(() => {
    const view = scroller.current;
    if (!view) return;
    held.current = { top: view.scrollTop, left: view.scrollLeft, width: view.clientWidth, byHand: false };
    const take = (): void => { if (held.current) held.current.byHand = true; };
    view.addEventListener('touchmove', take, { passive: true });
    view.addEventListener('wheel', take, { passive: true });
    return () => {
      view.removeEventListener('touchmove', take);
      view.removeEventListener('wheel', take);
      cancelAnimationFrame(frameId.current);
      const last = held.current;
      held.current = null;
      if (last && !last.byHand) view.scrollTo({ top: last.top, left: last.left, behavior: still ? 'auto' : 'smooth' });
      view.style.removeProperty('--talk-room');
      view.style.removeProperty('--talk-sky');
      view.removeAttribute('data-sky');
    };
  }, [scroller, still]);

  const place = useCallback(() => {
    const view = scroller.current, it = box.current, scene = frame.current, camera = held.current;
    if (!view || !it || !scene?.clientHeight || !host || !camera) return;
    // At another width the scene has laid the picture out afresh.
    if (camera.width !== view.clientWidth) Object.assign(camera, { top: view.scrollTop, left: view.scrollLeft, width: view.clientWidth, feet: undefined });
    const outbox = scene.querySelector<HTMLElement>('.talk-outbox');
    const room = scene.clientHeight - (outbox ? outbox.offsetHeight + 12 : 0), height = it.offsetHeight;
    const quick = it.hasAttribute('data-quick');
    const voice = phase === 'voice', over = it.hasAttribute('data-over'), tall = it.hasAttribute('data-expanded');
    const asked = scene.querySelector<HTMLElement>('.talk-asked')?.offsetHeight ?? 0;
    const tools = room < LOW || tall || it.hasAttribute('data-typing') ? 0 : TOOLS;
    const row = voice && it.querySelector('.letter-reply') !== null, replies = row && room >= TIGHT;
    // With less height only the question before Go ahead is more than the row. Where there isn't the room for that either, the words give it.
    const asks = it.hasAttribute('data-tight') && it.querySelector('[data-confirming]') ? ASKS : 0;
    const spare = !row ? 0 : replies ? (quick ? 0 : (over ? OVER : CHOICES) - asks) : ASKS - asks;
    // With room kept for the choices from the start, the letter's foot stays where it is when they open.
    const highest = Math.ceil(host.height + 6 + (voice ? height + spare + AIR + tools + 6 : 0));
    // Where the words come first, whoever says them is under the letter whole, or behind it whole: never a body without a head.
    const first = voice && it.hasAttribute('data-words-first'), behind = first && highest > room - MARGIN;
    const lowest = room - (first ? MARGIN : voice ? asked + (tall ? 8 : 24) : height + AIR + 10);
    view.style.setProperty('--talk-room', `${height + host.height + 100}px`);
    if (!voice) { camera.feet = undefined; camera.pan = undefined; }
    const kept = paper && camera.feet !== undefined ? Math.min(camera.feet, Math.max(highest, host.top)) : camera.feet;
    const feet = behind ? room - MARGIN - 9 : clamp(kept ?? host.top - view.scrollTop, Math.min(highest, lowest), lowest);
    // Also when the user had moved the picture before they went to write.
    if (behind) Object.assign(camera, { byHand: false, pan: undefined });
    if (!camera.byHand) {
      // Under nothing is sky: what a question needs over the top of the picture.
      const to = (paper || quick || replies || behind) && voice ? host.top - feet : Math.max(0, host.top - feet), now = view.scrollTop - skyOf(view);
      if (!still && voice && !behind && camera.feet === undefined && Math.abs(to - now) > 8) camera.pan = { at: performance.now(), from: now };
      let top = to;
      if (camera.pan) {
        const gone = (performance.now() - camera.pan.at) / PAN_MS;
        if (gone >= 1) camera.pan = undefined;
        else {
          top = to + (camera.pan.from - to) * (1 - gone) ** 3;
          cancelAnimationFrame(frameId.current);
          frameId.current = requestAnimationFrame(() => again.current());
        }
      }
      const sky = Math.max(0, -top);
      if (Math.abs(sky - skyOf(view)) > 0.51) {
        view.style.setProperty('--talk-sky', `${sky}px`);
        view.toggleAttribute('data-sky', sky > 0);
      }
      if (Math.abs(Math.max(0, top) - view.scrollTop) > 0.51) view.scrollTop = Math.max(0, top);
      const x = host.left - view.scrollLeft;
      const edge = behind ? it.offsetLeft + 30 : 30;
      if (x < edge || x > view.clientWidth - edge) view.scrollLeft = host.left - view.clientWidth / 2;
      // They come back to where they were from behind it.
      if (voice && !behind) camera.feet = Math.round(feet);
    }
    // The picture scrolls by whole pixels and whoever is speaking sways by less, which would shake the words.
    const at = host.top + skyOf(view) - view.scrollTop, y = !camera.byHand && camera.feet !== undefined && Math.abs(at - camera.feet) < 1 ? camera.feet : at;
    const x = host.left - view.scrollLeft - it.offsetLeft, moving = camera.pan !== undefined && !camera.byHand;
    const above = voice ? y - host.height - AIR - height : y + AIR;
    // A taller letter comes to here exactly when they stand under it, and stays there when they are still on their way.
    const highestTop = topOf(tall, tools);
    const top = !voice || behind ? room - height - MARGIN : moving ? above : clamp(above, highestTop, Math.max(highestTop, room - height - 9));
    it.toggleAttribute('data-side-tools', voice && (tall || (!quick && height >= SIDE_TOOLS)));
    // The buttons are on the other side from whoever is speaking, and don't change over for a step or two.
    it.toggleAttribute('data-tools-right', voice && x < (it.hasAttribute('data-tools-right') ? it.offsetWidth - 136 : 136));
    it.style.clipPath = moving ? `inset(${-top}px -8rem ${top + height - room}px)` : '';
    it.style.top = `${Math.round(top)}px`;
    it.style.setProperty('--tail', `${Math.round(clamp(x, 26, it.offsetWidth - 26))}px`);
    it.toggleAttribute('data-detached', Math.abs(top - above) > 16 || x < -2 || x > it.offsetWidth + 2);
  }, [host, scroller, box, frame, phase, paper, still]);
  useLayoutEffect(() => { again.current = place; }, [place]);
  return place;
}

/** On the same pixel grid as whoever it is for. */
function envelope(g: CanvasRenderingContext2D, moon: boolean): void {
  const paper = moon ? '#dcfffd' : '#fff1be', trim = moon ? '#59becf' : '#cd8248';
  const r = (x: number, y: number, w: number, h: number, colour: string): void => { g.fillStyle = colour; g.fillRect(x, y, w, h); };
  r(-8, -5, 16, 10, '#231931'); r(-7, -6, 14, 12, '#231931');
  r(-7, -4, 14, 9, trim); r(-7, -5, 14, 9, paper);
  for (let i = 0; i < 6; i++) {
    r(-7 + i, -5 + i, 2, 2, trim); r(5 - i, -5 + i, 2, 2, trim);
    if (i < 4) { r(-7 + i, 3 - i, 2, 1, trim); r(5 - i, 3 - i, 2, 1, trim); }
  }
  r(-6, -5, 12, 1, '#fff'); r(-2, -1, 4, 4, '#632846'); r(-3, 0, 6, 2, '#632846');
  r(-2, -1, 4, 3, moon ? '#1486d6' : '#e64823'); r(-1, -1, 2, 1, moon ? '#6effff' : '#ffbe56');
}

/** How long it is in the air, in seconds, and until the last of its light has gone. The catch in hello.ts keeps time with it. */
const FLIGHT = 0.56, GONE = 1.05;

/** What the user wrote, on its way from Send to the coordinator's hand. It flies once they have read it, to wherever they are by then. */
export function Post({ moon, host, frame, scroller }: Room & { moon: boolean }): JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null), to = useRef(host);
  to.current = host;
  useLayoutEffect(() => {
    const it = canvas.current, view = scroller.current, scene = frame.current, g = it?.getContext('2d');
    if (!it || !view || !scene || !g) return;
    const send = scene.parentElement?.querySelector('[data-testid=send-button]')?.getBoundingClientRect();
    const sx = (send ? send.left + send.width / 2 - scene.getBoundingClientRect().left : scene.clientWidth - 48) - 7;
    const light = moon ? '#66fdff' : '#ffbe57', glow = moon ? '#59dbff' : '#ff8823', began = performance.now();
    let next = 0;
    const draw = (now: number): void => {
      const host = to.current, t = Math.max(0, now - began) / 1000, dots = window.devicePixelRatio;
      const width = Math.round(scene.clientWidth * dots), height = Math.round(scene.clientHeight * dots);
      if (it.width !== width || it.height !== height) { it.width = width; it.height = height; }
      g.setTransform(dots, 0, 0, dots, 0, 0);
      g.clearRect(0, 0, scene.clientWidth, scene.clientHeight);
      if (!host || t > GONE) return;
      const scale = clamp(host.height / 32, 1.15, 2.15), sy = scene.clientHeight - 41;
      const tx = host.left - view.scrollLeft + 11 * scale, ty = host.top + skyOf(view) - view.scrollTop - 15 * scale;
      const along = (u: number): [number, number] => {
        const e = 1 - (1 - u) ** 1.3, arc = Math.sin(Math.PI * e);
        return [sx + (tx - sx) * e + arc * 40, sy + (ty - sy) * e - arc * 38];
      };
      const u = t / FLIGHT;
      g.save();
      g.shadowColor = glow;
      g.shadowBlur = 9 * dots;
      for (let i = 1; i <= 15; i++) {
        const k = u - i * 0.035;
        if (k < 0 || k >= 1) continue;
        const [x, y] = along(k), size = 5 - i / 4;
        g.globalAlpha = 1 - i / 16;
        g.fillStyle = i % 3 === 0 ? '#fff9d8' : light;
        g.fillRect(Math.round(x), Math.round(y), size, size);
      }
      if (u <= 1.06) {
        const s = scale * (1 + 0.8 * Math.sin(Math.PI * Math.min(1, u)));
        g.globalAlpha = 1;
        g.save();
        g.translate(...along(Math.min(1, u)));
        g.rotate(0.22 + 0.23 * Math.sin(u * 5.5) - u * 0.3);
        g.scale(s, s);
        envelope(g, moon);
        g.restore();
      }
      const caught = (t - 0.51) / 0.39;
      if (caught > 0 && caught < 1) {
        g.translate(tx, ty);
        g.globalAlpha = 0.7 * (1 - caught) ** 0.7;
        const haze = g.createRadialGradient(0, 0, 2, 0, 0, 23);
        haze.addColorStop(0, '#fffeea'); haze.addColorStop(0.4, `${light}ad`); haze.addColorStop(1, `${glow}00`);
        g.fillStyle = haze;
        g.fillRect(-34, -34, 68, 68);
        g.lineCap = 'round';
        g.lineWidth = 2.6;
        for (let i = 0; i < 5; i++) {
          const a = -1.14 + i * 0.57, from = 15 + 15 * caught;
          g.beginPath();
          g.moveTo(Math.cos(a) * from, Math.sin(a) * from);
          g.lineTo(Math.cos(a) * (from + 7), Math.sin(a) * (from + 7));
          g.strokeStyle = i % 2 === 0 ? '#fffce0' : light;
          g.stroke();
        }
      }
      g.restore();
      next = requestAnimationFrame(draw);
    };
    next = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(next);
  }, [frame, scroller, moon]);
  return <canvas ref={canvas} className="talk-post" aria-hidden />;
}
