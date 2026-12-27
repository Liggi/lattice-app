/**
 * The working icons' loops, drawn once and then only moved.
 *
 * Every other state rests, but Working runs for as long as the work does: a
 * light round a solid, a wave through a lattice's 27 nodes. Left to CSS those
 * animate parts of an svg, which no browser can hand to the compositor, so each
 * working icon had the whole page restyled and repainted on every frame, and
 * anything else that moved (a drawer, a menu) competed with it.
 *
 * Here one loop is drawn frame by frame into a sheet, and each icon shows the
 * sheet through a window one frame wide, stepping along its rows and down its
 * columns with transforms. The compositor plays that by itself. The motion is
 * the one `session-state-icon.css` describes, which still plays in any icon a
 * sheet has not been drawn for.
 */

import { type RefObject, useEffect, useLayoutEffect, useRef } from 'react';
import { LATTICE, edgeOpacity, nodeOpacity, nodeRadius } from './lattice';
import { SOLIDS, type SolidShape } from './solids';

export interface WorkingLoop {
  draws: 'lattice' | SolidShape;
  level: 1 | 2 | 3;
}

/** The screen's usual rate. A sheet holds this many frames for each second of its loop. */
const FRAMES_PER_SECOND = 60;

/** Seconds for the wave to pass through a lattice (`--ssi-period`), by level. */
const WAVE = { 1: 1.7, 2: 1.2, 3: 0.85 };
/** Seconds for the light to run once round a solid, by level. */
const TRACE = { 1: 3.2, 2: 2.4, 3: 1.8 };

type Ink = (name: '--c' | '--v' | '--a') => string;

interface Drawing {
  seconds: number;
  /** How far the drawing reaches past the icon's 24-unit box, for a glow or a line's own width. */
  spill: number;
  /** Lines that stay still through the loop, in the icon's units, and how strongly they show as one group. */
  still?: { draw: (ctx: CanvasRenderingContext2D, ink: Ink) => void; opacity: number };
  /** Draws the moment `at` (0 to 1) of the loop over them. */
  draw: (ctx: CanvasRenderingContext2D, at: number, ink: Ink) => void;
  /** A glow round everything drawn, as a drop shadow: its blur in the icon's units, and its colour. */
  glow?: (at: number) => { blur: number; color: string };
}

const mix = (from: number, to: number, by: number) => from + (to - from) * by;

/** A CSS cubic-bezier's progress at `x`. */
function bezier(x1: number, y1: number, x2: number, y2: number, x: number): number {
  const at = (a: number, b: number, t: number) => 3 * (1 - t) ** 2 * t * a + 3 * (1 - t) * t * t * b + t ** 3;
  let low = 0;
  let high = 1;
  for (let i = 0; i < 24; i++) {
    const t = (low + high) / 2;
    if (at(x1, x2, t) < x) low = t;
    else high = t;
  }
  return at(y1, y2, (low + high) / 2);
}
const easeOut = (x: number) => bezier(0, 0, 0.58, 1, x);
const easeInOut = (x: number) => bezier(0.42, 0, 0.58, 1, x);

/** `@keyframes ssi-flash`: a node lights by 30% of its turn and fades over the rest. */
function flash(turn: number): number {
  return turn < 0.3 ? easeOut(turn / 0.3) : 1 - easeOut((turn - 0.3) / 0.7);
}

/** The wave through the lattice, back to front; from level 2 the logo's other colours, at 3 the glow. */
function lattice(level: WorkingLoop['level']): Drawing {
  // Safari puts a filter on neither a part of an svg nor a canvas, so the lattice has never glowed there.
  const glows = level === 3 && 'filter' in CanvasRenderingContext2D.prototype;
  const waves = glows ? 2 : 1; // The glow takes two waves to come round.
  return {
    seconds: WAVE[level] * waves,
    spill: glows ? 5 : 0,
    still: {
      opacity: level === 1 ? 0.45 : 0.6,
      draw: (ctx, ink) => {
        ctx.lineWidth = 0.8;
        ctx.lineCap = 'round';
        ctx.strokeStyle = ink('--c');
        for (const edge of LATTICE.edges) {
          ctx.globalAlpha = edgeOpacity(edge);
          ctx.stroke(new Path2D(edge.d));
        }
      },
    },
    draw: (ctx, at, ink) => {
      for (const node of LATTICE.nodes) {
        const lit = flash((((at * waves - node.depth * 0.7) % 1) + 1) % 1);
        ctx.globalAlpha = nodeOpacity(node) * mix(0.3, 1, lit);
        ctx.fillStyle = ink(level > 1 && node.y === 0 ? '--v' : level === 3 && node.y === -1 ? '--a' : '--c');
        ctx.beginPath();
        ctx.arc(node.sx, node.sy, nodeRadius(node) * mix(0.92, 1.61, lit), 0, 2 * Math.PI);
        ctx.fill();
      }
    },
    // `@keyframes ssi-glow-c`: cyan at rest, violet and wider at its height.
    glow: glows
      ? (at) => {
        const by = at < 0.5 ? easeInOut(at * 2) : 1 - easeInOut(at * 2 - 1);
        const alpha = mix(0.5, 0.9, by);
        const channel = (from: number, to: number) => Math.round(mix(from * 0.5, to * 0.9, by) / alpha);
        return { blur: mix(1, 3.5, by), color: `rgb(${channel(34, 168)} ${channel(211, 85)} ${channel(238, 247)} / ${alpha})` };
      }
      : undefined,
  };
}

/** `@keyframes ssi-trace`: a light 22% of the outline long, once round. */
function trace(shape: SolidShape, level: WorkingLoop['level']): Drawing {
  const { outline } = SOLIDS[shape];
  const path = new Path2D(outline);
  const measured = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  measured.setAttribute('d', outline);
  const length = measured.getTotalLength();
  return {
    seconds: TRACE[level],
    spill: 0,
    draw: (ctx, at, ink) => {
      ctx.lineWidth = 1.8;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.strokeStyle = ink('--c');
      ctx.setLineDash([0.22 * length, 0.78 * length]);
      ctx.lineDashOffset = (1 - at) * length;
      ctx.stroke(path);
    },
  };
}

interface Sheet {
  canvas: HTMLCanvasElement;
  seconds: number;
  /** The window onto one frame, in device pixels from the icon's top left corner. */
  left: number;
  side: number;
  columns: number;
  rows: number;
}

const sheets = new Map<string, Sheet | null>();

/** The sheet for a loop at one size and pixel density, in one set of colours, drawn the first time it is asked for. */
function sheetFor(loop: WorkingLoop, size: number, density: number, ink: Ink): Sheet | null {
  const key = `${loop.draws} ${loop.level} ${size} ${density} ${ink('--c')} ${ink('--v')} ${ink('--a')}`;
  let sheet = sheets.get(key);
  if (sheet === undefined) sheets.set(key, sheet = drawSheet(loop, size, density, ink));
  return sheet;
}

function drawSheet({ draws, level }: WorkingLoop, size: number, density: number, ink: Ink): Sheet | null {
  const { seconds, spill, still, draw, glow } = draws === 'lattice' ? lattice(level) : trace(draws, level);
  const count = Math.round(seconds * FRAMES_PER_SECOND);
  // A full grid, as near square as the count divides, so every row takes as long as the next.
  let rows = Math.floor(Math.sqrt(count));
  while (count % rows !== 0) rows--;
  const columns = count / rows;
  const scale = (size / 24) * density;
  // Whole device pixels, so every frame meets the screen's grid where the svg does.
  const left = Math.floor(-spill * scale);
  const side = Math.ceil((24 + spill) * scale) - left;
  const width = columns * side;
  const height = rows * side;
  const canvas = document.createElement('canvas');
  Object.assign(canvas, { width, height });
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  /** Goes through the sheet's frames in turn, painting each inside its own square. */
  const eachFrame = (on: CanvasRenderingContext2D, paint: (at: number, x: number, y: number) => void) => {
    for (let i = 0; i < count; i++) {
      const x = (i % columns) * side;
      const y = Math.floor(i / columns) * side;
      on.save();
      on.beginPath();
      on.rect(x, y, side, side);
      on.clip();
      paint(i / count, x, y);
      on.restore();
    }
  };
  const toIcon = (x: number, y: number) => ctx.setTransform(scale, 0, 0, scale, x - left, y - left);

  if (still) {
    eachFrame(ctx, (_, x, y) => { toIcon(x, y); still.draw(ctx, ink); });
    // Dimmed together, so where two lines meet is no brighter.
    ctx.save();
    ctx.globalCompositeOperation = 'destination-in';
    ctx.globalAlpha = still.opacity;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }
  eachFrame(ctx, (at, x, y) => { toIcon(x, y); draw(ctx, at, ink); });
  if (!glow) return { canvas, seconds, left, side, columns, rows };

  const glowing = document.createElement('canvas');
  Object.assign(glowing, { width, height });
  const lit = glowing.getContext('2d');
  if (!lit) return null;
  eachFrame(lit, (at, x, y) => {
    const { blur, color } = glow(at);
    lit.filter = `drop-shadow(0 0 ${blur * scale}px ${color})`;
    lit.drawImage(canvas, x, y, side, side, x, y, side, side);
  });
  return { canvas: glowing, seconds, left, side, columns, rows };
}

/**
 * Holds each of `count` places in turn, `apart` pixels apart. Not `steps()`,
 * which Safari plays on the main thread; and along the rows and down the columns
 * apart, because whenever something an icon sits in moves, Safari goes through
 * every keyframe against every other. One list of the whole grid made a drawer
 * with five icons in it take 7ms a frame to drag.
 */
function heldSteps(axis: 'X' | 'Y', count: number, apart: number): Keyframe[] {
  return Array.from({ length: count }, (_, i) => {
    const transform = `translate${axis}(${-i * apart}px)`;
    return [{ transform, offset: i / count }, { transform, offset: i === count - 1 ? 1 : (i + 1) / count - 1e-7 }];
  }).flat();
}

/**
 * Plays an icon's working loop in the window the returned ref is put on, over
 * the svg beside it, which hides its own copy (`data-loop`). Nothing plays when
 * `loop` is null, under reduced motion, or while the icon is not laid out: a
 * project's panel is in the page twice, once for each screen size.
 */
export function useWorkingLoop(loop: WorkingLoop | null, size: number): RefObject<HTMLSpanElement | null> {
  const windowRef = useRef<HTMLSpanElement | null>(null);
  const shown = useRef(false);
  const draws = loop?.draws;
  const level = loop?.level;

  useLayoutEffect(() => {
    const view = windowRef.current;
    const box = view?.parentElement;
    if (!view || !box || !draws || !level) return;
    // An icon that was already on screen takes up the loop as its colours turn; one that arrives working just is.
    const turning = shown.current;
    let resolution: MediaQueryList | null = null;
    let playing: Animation[] = [];

    const play = () => {
      stop();
      const density = window.devicePixelRatio;
      const styles = getComputedStyle(box.firstElementChild!);
      const sheet = sheetFor({ draws, level }, size, density, (name) => styles.getPropertyValue(name).trim());
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (!sheet || !ctx) return;
      canvas.width = sheet.canvas.width;
      canvas.height = sheet.canvas.height;
      canvas.style.width = `${canvas.width / density}px`;
      canvas.style.height = `${canvas.height / density}px`;
      ctx.drawImage(sheet.canvas, 0, 0);
      const row = document.createElement('span');
      row.append(canvas);
      Object.assign(view.style, {
        left: `${sheet.left / density}px`,
        top: `${sheet.left / density}px`,
        width: `${sheet.side / density}px`,
        height: `${sheet.side / density}px`,
      });
      view.append(row);
      const apart = sheet.side / density;
      const duration = sheet.seconds * 1000;
      playing = [
        row.animate(heldSteps('Y', sheet.rows, apart), { duration, iterations: Infinity }),
        canvas.animate(heldSteps('X', sheet.columns, apart), { duration: duration / sheet.rows, iterations: Infinity }),
      ];
      // On one clock, so a row never turns before or after the last frame in it.
      for (const animation of playing) animation.startTime = document.timeline.currentTime;
      box.dataset.loop = turning ? 'turning' : '';
      // Zoomed, or moved to a screen of another density: draw it again at that one.
      resolution = window.matchMedia(`(resolution: ${density}dppx)`);
      resolution.addEventListener('change', play);
    };
    const stop = () => {
      resolution?.removeEventListener('change', play);
      // The svg's own light goes on, or fades out, from where this one got to.
      const light = box.querySelector<SVGElement>('.ssi-trace');
      if (light && playing[0]) light.style.animationDelay = `${-Number(playing[0].currentTime ?? 0)}ms`;
      playing = [];
      view.replaceChildren();
      delete box.dataset.loop;
    };

    // Runs before the first paint for an icon that is laid out, and later for one that comes to be.
    const laidOut = new ResizeObserver(() => {
      if (box.offsetWidth === 0 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) stop();
      else if (view.childElementCount === 0) play();
    });
    laidOut.observe(box);
    return () => { laidOut.disconnect(); stop(); };
  }, [draws, level, size]);

  useEffect(() => { shown.current = true; }, []);
  return windowRef;
}
