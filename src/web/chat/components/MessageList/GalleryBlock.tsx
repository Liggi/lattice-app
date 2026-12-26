import React, { type JSX, useRef, useState } from 'react';
import { parseGalleryBlock, type GalleryImage as GalleryImageData } from '@/utils/gallery-block';
import { ViewableImage } from './ImageViewer';
import { MissingImage } from './MissingImage';
import { useReservedSize } from './use-reserved-size';

type ImageUrl = (path: string) => string | undefined;

/**
 * A ```lattice-gallery fence: the agent's screenshots as a series, each with
 * its caption, opening in the viewer with the agent's notes drawn on them.
 * A stepper shows its images one at a time in a single frame instead.
 * A block that cannot be read says why, above its source.
 */
export function GalleryBlock({ source, imageUrl }: { source: string; imageUrl: ImageUrl }): JSX.Element {
  const parsed = parseGalleryBlock(source);
  if (!parsed.ok) {
    return (
      <div className="not-prose my-3 rounded-md border border-line" data-gallery-error>
        <div className="border-b border-line px-3 py-2 text-xs text-danger">Couldn't show this gallery: {parsed.error}</div>
        <pre className="m-0 overflow-x-auto px-3 py-2 text-xs text-fg-2">{source}</pre>
      </div>
    );
  }
  if (parsed.mode === 'stepper') return <GalleryStepper images={parsed.images} imageUrl={imageUrl} />;
  return <GalleryList images={parsed.images} imageUrl={imageUrl} />;
}

const notesLabel = (count: number) => (count === 1 ? '1 note' : `${count} notes`);

function GalleryList({ images, imageUrl }: { images: GalleryImageData[]; imageUrl: ImageUrl }): JSX.Element {
  return (
    <div className="not-prose my-3 flex flex-col gap-4" data-gallery-block
      data-portraits={images.length > 1 && images.every(({ size }) => size && size.h > 1.45 * size.w) || undefined}>
      {images.map((image, i) => {
        const url = imageUrl(image.path);
        const count = image.notes.length;
        return (
          <figure key={`${i}-${image.path}`} className="m-0 flex flex-col gap-1.5"
            style={image.size ? { '--image-ratio': `${image.size.w} / ${image.size.h}` } as React.CSSProperties : undefined}>
            <GalleryImage url={url} image={image} />
            {(image.caption || count > 0) && (
              <figcaption className="text-[13px] leading-snug text-fg-2">
                {image.caption}
                {count > 0 && <span className={`text-fg-3 ${image.caption ? 'ml-2.5' : ''}`}>{notesLabel(count)}</span>}
              </figcaption>
            )}
          </figure>
        );
      })}
    </div>
  );
}

function GalleryImage({ url, image }: { url: string | undefined; image: GalleryImageData }): JSX.Element {
  const [failed, setFailed] = useState(false);
  if (failed) return <MissingImage alt={image.caption} />;
  return (
    <ViewableImage src={url} alt={image.caption} notes={image.notes} size={image.size} className="inline-block max-w-full cursor-zoom-in">
      <GalleryPicture url={url} path={image.path} alt={image.caption} onError={() => setFailed(true)}
        className="block max-w-full h-auto max-h-[70vh] rounded-md border border-line" />
    </ViewableImage>
  );
}

/**
 * The image as shown in the thread: a phone asks for figkit's stacked phone
 * layout, as a markdown image does. The viewer opens the file itself, the one
 * the agent measured its note boxes on.
 */
function GalleryPicture({ url, path, alt, className, onError, onLoad, loading = 'lazy' }: {
  url: string | undefined;
  path: string;
  alt: string;
  className: string;
  onError: () => void;
  onLoad?: (img: HTMLImageElement) => void;
  loading?: 'lazy' | 'eager';
}): JSX.Element {
  const reserved = useReservedSize(url);
  return (
    <picture>
      {url?.startsWith('/api/images?') && /\.png$/i.test(path) && (
        <source media="(max-width: 639px)" srcSet={`${url}&variant=phone`} />
      )}
      <img src={url} alt={alt} loading={loading} draggable={false} onError={onError} onLoad={(e) => { reserved.onLoad(); onLoad?.(e.currentTarget); }} style={reserved.style} className={className} />
    </picture>
  );
}

/**
 * A figure's views as steps in one frame (on a phone, as wide as the message,
 * since figkit's phone layout is tall): every image sits in the same grid
 * cell and is loaded up front, so a step swaps instantly and nothing below
 * moves; captions share a cell too, so the tallest one holds the space.
 * The frame opens the viewer at the step shown. Images that turn out not to
 * share a size, or that fail, are shown as a gallery instead.
 */
function GalleryStepper({ images, imageUrl }: { images: GalleryImageData[]; imageUrl: ImageUrl }): JSX.Element {
  const [active, setActive] = useState(0);
  const [loaded, setLoaded] = useState<Record<number, string>>({});
  const [broken, setBroken] = useState(false);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const frames = useRef<(HTMLDivElement | null)[]>([]);

  const sizes = new Set(Object.values(loaded));
  if (broken || sizes.size > 1) return <GalleryList images={images} imageUrl={imageUrl} />;

  const count = images.length;
  const go = (next: number) => {
    const to = Math.min(count - 1, Math.max(0, next));
    if (to === active) return;
    // Focus follows the step, so a held arrow key keeps working once the old step is hidden.
    const onTab = tabs.current.includes(document.activeElement as HTMLButtonElement);
    const onFrame = frames.current[active]?.contains(document.activeElement);
    setActive(to);
    requestAnimationFrame(() => {
      if (onTab) tabs.current[to]?.focus();
      else if (onFrame) frames.current[to]?.querySelector<HTMLElement>('[data-viewable-image]')?.focus();
    });
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    // The viewer, once open, pages with the same keys.
    if (document.querySelector('[data-image-viewer]') || e.altKey || e.metaKey || e.ctrlKey) return;
    const to = { ArrowLeft: active - 1, ArrowRight: active + 1, Home: 0, End: count - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    go(to);
  };

  const label = (i: number) => images[i]!.label ?? String(i + 1);

  return (
    <figure
      className="not-prose my-3 m-0 flex w-full max-w-full flex-col gap-2 sm:w-fit"
      data-gallery-block
      data-gallery-stepper="tabs"
      onKeyDown={onKeyDown}
    >
      <div role="tablist" aria-label="Steps" className="flex flex-wrap items-end gap-x-4 gap-y-1 border-b border-line select-none">
        {images.map((_, i) => (
          <button
            key={i}
            ref={(el) => { tabs.current[i] = el; }}
            type="button"
            role="tab"
            aria-selected={i === active}
            tabIndex={i === active ? 0 : -1}
            onClick={() => setActive(i)}
            data-gallery-step-tab={i + 1}
            style={{ WebkitTapHighlightColor: 'transparent' }}
            className={`-mb-px border-b px-0.5 pb-1.5 text-[13px] select-none transition-colors focus-visible:outline-none focus-visible:text-fg ${
              i === active ? 'border-accent text-fg' : 'border-transparent text-fg-3 hover:text-fg-2'
            }`}
          >
            {label(i)}
          </button>
        ))}
      </div>
      <div className="grid isolate" data-gallery-stepper-frame>
        {images.map((step, i) => {
          const url = imageUrl(step.path);
          const alt = step.caption || label(i);
          return (
            <div
              key={`${i}-${step.path}`}
              ref={(el) => { frames.current[i] = el; }}
              aria-hidden={i !== active}
              className={`[grid-area:1/1] ${i === active ? 'relative z-[1]' : 'invisible pointer-events-none'}`}
              data-gallery-step={i + 1}
            >
              <ViewableImage src={url} alt={alt} notes={step.notes} size={step.size} className="block max-w-full cursor-zoom-in">
                <GalleryPicture
                  url={url}
                  path={step.path}
                  alt={alt}
                  loading="eager"
                  onError={() => setBroken(true)}
                  onLoad={(img) => setLoaded((all) => ({ ...all, [i]: `${img.naturalWidth}x${img.naturalHeight}` }))}
                  className="block h-auto w-full max-w-full rounded-md border border-line max-sm:!w-full sm:w-auto sm:max-h-[70vh]"
                />
              </ViewableImage>
            </div>
          );
        })}
      </div>
      {images.some((step) => step.caption || step.notes.length > 0) && (
        <div className="grid text-[13px] leading-snug text-fg-2">
          {images.map((step, i) => (
            <div key={i} className={`[grid-area:1/1] ${i === active ? '' : 'invisible'}`} aria-hidden={i !== active} data-gallery-caption={i + 1}>
              {step.caption}
              {step.notes.length > 0 && (
                <span className={`text-fg-3 ${step.caption ? 'ml-2.5' : ''}`}>{notesLabel(step.notes.length)}</span>
              )}
            </div>
          ))}
        </div>
      )}
    </figure>
  );
}
