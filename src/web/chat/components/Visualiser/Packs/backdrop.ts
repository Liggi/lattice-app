/** What is behind somebody on their card in a world of its own, instead of the harbour's jetty. */
import { useContext, useEffect, useState } from 'react';
import type { PackWorld } from './pack';
import { PackContext } from './here';

const FILES = import.meta.glob<string>('./*/portrait.png', { eager: true, query: '?url', import: 'default' });
const kept = new Map<PackWorld, HTMLImageElement>();

/** Undefined where there is none, and null until it is here. */
export function useBackdrop(): HTMLImageElement | null | undefined {
  const pack = useContext(PackContext), url = pack ? FILES[`./${pack}/portrait.png`] : undefined, [, seen] = useState(0);
  useEffect(() => {
    if (!pack || !url || kept.has(pack)) return;
    let on = true;
    const image = new Image();
    image.src = url;
    void image.decode().then(() => { kept.set(pack, image); if (on) seen((n) => n + 1); });
    return () => { on = false; };
  }, [pack, url]);
  return pack && url ? kept.get(pack) ?? null : undefined;
}
