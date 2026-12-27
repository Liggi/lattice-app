/**
 * Pictures of the places that are one tap away, with nobody in them yet. Going
 * to one of them shows its picture in the same moment as its name, and whoever
 * is there comes into it once the painter has drawn them. They are painted by a
 * painter of their own, so that the scene being watched is never held up.
 */
import { keyOf } from '@/utils/project-places';
import type { Land } from '../Elsewhere/kept-lands';
import type { FromPainter, Setting, ToPainter } from './scene';

const nameOf = ({ world, phone, place }: Setting): string => `${world} ${phone} ${keyOf(place)}`;
const stills = new Map<string, ImageBitmap>();
const waiting = new Set<() => void>();
let wanted: Setting[] = [], parked = false, painter: Worker | null = null;

/** Who has the lands it paints on the way. */
let heir: ((lands: Land[]) => void) | null = null;
export const leaveLandsTo = (whom: (lands: Land[]) => void): void => { heir = whom; };

export const stillOf = (setting: Setting): ImageBitmap | undefined => stills.get(nameOf(setting));
/** Hears of every one that comes in. */
export function onStill(heard: () => void): () => void {
  waiting.add(heard);
  return () => { waiting.delete(heard); };
}

function next(): void {
  const setting = wanted.find((it) => !stills.has(nameOf(it)));
  if (setting) { painter!.postMessage({ type: 'still', setting, parked } satisfies ToPainter); return; }
  // What it keeps to paint with is worth more than the moment it takes to start again.
  stopAhead();
}

/** Leaves the rest for later. Safari paints for one painter at a time, so somebody going to a place would wait for whatever is being painted ahead. */
export function stopAhead(): void {
  painter?.terminate();
  painter = null;
}

/** They went with everything else that was painted. The next place somebody goes to has them painted again. */
export function dropStills(): void {
  stopAhead();
  for (const picture of stills.values()) picture.close();
  stills.clear();
}

/** Has these ready, the first of them first, and lets go of any others. `still` is for someone who asked for less motion, who has the shuttle on its pad. */
export function keepReady(settings: readonly Setting[], still: boolean): void {
  if (parked !== still) dropStills();
  parked = still;
  wanted = [...settings];
  const names = new Set(wanted.map(nameOf));
  for (const [name, picture] of stills) if (!names.has(name)) { picture.close(); stills.delete(name); }
  if (painter || typeof Worker === 'undefined' || wanted.every((it) => stills.has(nameOf(it)))) return;
  painter = new Worker(new URL('./scene.worker.ts', import.meta.url), { type: 'module' });
  painter.onmessage = ({ data }: MessageEvent<FromPainter>) => {
    if (data.type === 'lands') {
      if (data.lands.length) heir?.(data.lands);
      next();
    }
    if (data.type !== 'still') return;
    if (wanted.some((it) => nameOf(it) === nameOf(data.setting))) stills.set(nameOf(data.setting), data.picture); else data.picture.close();
    for (const heard of waiting) heard();
  };
  // Without them a place is only a moment later in coming up.
  painter.onerror = (event) => { console.error('[Scene] could not paint ahead:', event.message); painter?.terminate(); painter = null; wanted = []; };
  next();
}
