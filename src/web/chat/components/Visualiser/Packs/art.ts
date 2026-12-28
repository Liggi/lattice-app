/** The pictures of the worlds that have their own, fetched the first time one is shown. Only the painter's worker reads this. */
import { surface, type Pen } from '../Quayside/surface';
import type { PackWorld } from './pack';

const FILES = import.meta.glob<string>('./*/{desktop,phone}/**/*.png', { eager: true, query: '?url', import: 'default' });

export interface Art {
  /** What never hides anybody, and what always does. */
  back: ImageBitmap; front?: ImageBitmap;
  props: ReadonlyMap<string, ImageBitmap>;
  /** Multiplied over everything, people included, and what is added to that. */
  light?: ImageBitmap; glow?: ImageBitmap;
  water?: ImageBitmap;
}
const kept = new Map<string, Art>(), coming = new Map<string, Promise<void>>();
const keyOf = (world: PackWorld, phone: boolean): string => `${world}/${phone ? 'phone' : 'desktop'}`;
export const artOf = (world: PackWorld, phone: boolean): Art => kept.get(keyOf(world, phone))!;

// eslint-disable-next-line no-undef -- a worker has it, and the page list of globals does not
const fetched = async (url: string): Promise<ImageBitmap> => createImageBitmap(await (await fetch(url)).blob());
/** Null once it is here. One that couldn't be fetched is asked for again the next time. */
export function loadArt(world: PackWorld, phone: boolean): Promise<void> | null {
  const key = keyOf(world, phone);
  if (kept.has(key)) return null;
  let load = coming.get(key);
  if (!load) coming.set(key, load = (async () => {
    const at = `./${key}/`, urls = Object.entries(FILES).flatMap(([path, url]) => (path.startsWith(at) ? [[path.slice(at.length, -4), url] as const] : []));
    const all = new Map(await Promise.all(urls.map(async ([name, url]) => [name, await fetched(url)] as const)));
    kept.set(key, {
      back: all.get('back')!, front: all.get('front'), light: all.get('light'), glow: all.get('glow'), water: all.get('water'),
      props: new Map([...all].flatMap(([name, picture]) => (name.startsWith('props/') ? [[name.slice(6), picture] as const] : []))),
    });
  })().finally(() => { coming.delete(key); }));
  return load;
}

/** A picture as something the pens can add. */
export function penOf(picture: ImageBitmap): Pen {
  const pen = surface(picture.width, picture.height);
  pen.g.drawImage(picture, 0, 0);
  return pen;
}
