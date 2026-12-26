import { useEffect, useState, type CSSProperties } from 'react';

interface Size { width: number; height: number }

/** Matches max-h-[70vh] on the images themselves. */
const MAX_HEIGHT_VH = 70;
/** The images' 1px border, on both sides: their boxes include it. */
const BORDERS = 2;
/** Matches the media query on their phone-layout <source>. */
const PHONE = '(max-width: 639px)';

/** Paths go in the URL, which Node caps at 16 KB with the headers. */
const BATCH = 40;

const known = new Map<string, Promise<Size | null>>();
let queue: Array<{ path: string; resolve: (size: Size | null) => void }> = [];

async function ask(batch: typeof queue): Promise<void> {
  const query = new URLSearchParams(batch.map(({ path }) => ['path', path]));
  if (window.matchMedia(PHONE).matches) query.set('variant', 'phone');
  let sizes: Array<Size | null> = [];
  try {
    const response = await fetch(`/api/images/sizes?${query}`);
    if (response.ok) sizes = ((await response.json()) as { sizes: Array<Size | null> }).sizes;
  } catch {
    // Without a size the image takes its space when it arrives, as any image does.
  }
  batch.forEach(({ resolve }, i) => resolve(sizes[i] ?? null));
}

/** Images that render together are asked about together. */
function sizeOf(url: string): Promise<Size | null> {
  let size = known.get(url);
  if (!size) {
    const path = new URLSearchParams(url.slice(url.indexOf('?') + 1)).get('path') ?? '';
    size = new Promise((resolve) => {
      if (queue.length === 0) void Promise.resolve().then(() => {
        const asked = queue;
        queue = [];
        for (let i = 0; i < asked.length; i += BATCH) void ask(asked.slice(i, i + BATCH));
      });
      queue.push({ path, resolve });
    });
    known.set(url, size);
  }
  return size;
}

/**
 * Holds the space a local image will take before its file arrives, so the
 * words around it do not move when it does. The styles come off once the
 * image is in, leaving its own size in charge.
 */
export function useReservedSize(url: string | undefined): { style: CSSProperties | undefined; onLoad: () => void; loaded: boolean } {
  const [size, setSize] = useState<Size | null>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!url?.startsWith('/api/images?')) return;
    let current = true;
    void sizeOf(url).then((next) => { if (current) setSize(next); });
    return () => { current = false; };
  }, [url]);
  const width = (size?.width ?? 0) + BORDERS;
  const height = (size?.height ?? 0) + BORDERS;
  return {
    loaded,
    style: size && !loaded
      ? { width: `min(${width}px, ${(MAX_HEIGHT_VH * width) / height}vh)`, aspectRatio: `${width} / ${height}` }
      : undefined,
    onLoad: () => setLoaded(true),
  };
}
