/**
 * Working with a project's screenshots outside the chat.
 *
 * - The viewer opens an image with the gallery its reply showed it in, the
 *   agent's notes on it, Add note tied to that reply, and Go to reply, which
 *   jumps the chat to the message even when it is older than the loaded tail.
 * - All outputs: every screenshot, the ones shown to you apart from those in
 *   worker reports, fetched only when opened, each thumbnail loaded lazily.
 * - Compare: two images side by side, or flipped in one frame. Offered on an
 *   image whose reply showed others (the previous one in that reply), or on
 *   any two you choose in All outputs; never guessed from similar captions.
 */

import React, { createContext, type JSX, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Columns2, CornerUpLeft, Layers, X } from 'lucide-react';
import { ImageViewer, type ViewerImage } from '../MessageList/ImageViewer';
import { localImageUrl } from '../MessageList/MessageItem';
import type { OutputGallery, OutputImage, ProjectOutputs } from './project-outputs';
import { mergeAllOutputs } from '@/services/sessions/project-outputs-index';

/** A message in this conversation, as the chat renders it, and the seq its log entry starts at. */
export interface OutputMessageTarget {
  messageId: string;
  seq?: number;
}

/** What the Outputs surfaces need from the conversation they sit in. */
export interface OutputsActions {
  conversationId: string;
  /** Closes what covers the chat and jumps it to the message. */
  showSource: (target: OutputMessageTarget) => Promise<'shown' | 'missing'>;
  /** The loaded messages' outputs, every image, for All outputs to put ahead of the server's read. */
  freshAll: () => ProjectOutputs;
}

export const OutputsActionsContext = createContext<OutputsActions | null>(null);

/** The image's address as its message loads it, so a note drawn here is the note the chat shows. */
export function outputImageUrl(path: string, gallery: Pick<OutputGallery, 'messageId' | 'source'>): string {
  // Replies ask for their images under their own message id (ImageVersionContext); worker reports do not.
  return localImageUrl(path, gallery.source === 'reply' ? gallery.messageId : undefined)!;
}

function fileName(path: string): string {
  return path.split('/').pop() ?? path;
}

function viewerItems(gallery: OutputGallery): ViewerImage[] {
  return gallery.images.map((image) => ({
    src: outputImageUrl(image.path, gallery),
    alt: image.caption || image.label || fileName(image.path),
    ...(image.notes ? { notes: image.notes } : {}),
    ...(image.size ? { size: image.size } : {}),
  }));
}

/** A single-image gallery for an image whose message the browser has not got a gallery for. */
function galleryFor(image: OutputImage, galleries: Record<string, OutputGallery> | undefined): OutputGallery {
  const known = galleries?.[image.messageId];
  if (known && known.images.some((entry) => entry.path === image.path)) return known;
  return { messageId: image.messageId, seq: image.seq, source: image.source, worker: image.worker, mode: 'gallery', images: [{ path: image.path, caption: image.caption }] };
}

interface CompareSide {
  src: string;
  caption: string;
  target: OutputMessageTarget;
}

type Open =
  | { kind: 'viewer'; gallery: OutputGallery; index: number }
  | { kind: 'compare'; a: CompareSide; b: CompareSide };

const barButton = 'flex h-11 shrink-0 items-center gap-1.5 rounded-md px-3 text-[15px] font-medium text-fg hover:bg-white/10';

/**
 * The viewer and compare overlays for one Outputs surface, and the way to
 * open them. A jump that finds no message says so in the bar and leaves the
 * viewer open.
 */
export function useOutputOverlays(onLeave?: () => void): {
  openImage: (image: OutputImage, galleries: Record<string, OutputGallery> | undefined) => void;
  compare: (a: CompareSide, b: CompareSide) => void;
  overlay: JSX.Element | null;
  covering: boolean;
} {
  const actions = useContext(OutputsActionsContext);
  const [open, setOpen] = useState<Open | null>(null);
  const [missing, setMissing] = useState(false);
  const close = useCallback(() => { setOpen(null); setMissing(false); }, []);
  const goTo = useCallback(async (target: OutputMessageTarget) => {
    if (!actions) return;
    setMissing(false);
    const shown = await actions.showSource(target);
    if (shown === 'missing') { setMissing(true); return; }
    setOpen(null);
    onLeave?.();
  }, [actions, onLeave]);

  const openImage = useCallback((image: OutputImage, galleries: Record<string, OutputGallery> | undefined) => {
    const gallery = galleryFor(image, galleries);
    setMissing(false);
    setOpen({ kind: 'viewer', gallery, index: Math.max(0, gallery.images.findIndex((entry) => entry.path === image.path)) });
  }, []);
  const compare = useCallback((a: CompareSide, b: CompareSide) => { setMissing(false); setOpen({ kind: 'compare', a, b }); }, []);

  let overlay: JSX.Element | null = null;
  if (open?.kind === 'viewer') {
    const { gallery } = open;
    const target = { messageId: gallery.messageId, ...(gallery.seq !== undefined ? { seq: gallery.seq } : {}) };
    const side = (i: number): CompareSide => ({ src: outputImageUrl(gallery.images[i]!.path, gallery), caption: gallery.images[i]!.caption || gallery.images[i]!.label || fileName(gallery.images[i]!.path), target });
    overlay = (
      <ImageViewer
        key={`${gallery.messageId}:${open.index}`}
        items={viewerItems(gallery)}
        start={open.index}
        messageId={gallery.messageId}
        onClose={close}
        actions={(index) => (
          <>
            {missing && <span data-outputs-missing className="shrink-0 self-center text-[13px] text-fg-3 max-sm:order-3 max-sm:basis-full max-sm:pb-1 max-sm:pl-2">That reply is no longer in this conversation</span>}
            {gallery.images.length > 1 && (
              <button
                type="button"
                data-outputs-compare-previous
                aria-label={index === 0 ? 'Compare with the next image' : 'Compare with the previous image'}
                title={index === 0 ? 'Compare with the next image in this reply' : 'Compare with the previous image in this reply'}
                onClick={() => compare(side(index === 0 ? 0 : index - 1), side(index === 0 ? 1 : index))}
                className={barButton}
              >
                <Columns2 size={18} aria-hidden />
                <span className="hidden sm:inline">Compare</span>
              </button>
            )}
            {actions && (
              <button type="button" data-outputs-go-to-reply aria-label={gallery.source === 'report' ? 'Go to report' : 'Go to reply'} onClick={() => void goTo(target)} className={barButton}>
                <CornerUpLeft size={18} aria-hidden />
                <span className="hidden sm:inline">{gallery.source === 'report' ? 'Go to report' : 'Go to reply'}</span>
              </button>
            )}
          </>
        )}
      />
    );
  } else if (open?.kind === 'compare') {
    overlay = <CompareView a={open.a} b={open.b} onClose={close} onGoTo={actions ? (target) => void goTo(target) : undefined} missing={missing} />;
  }
  return { openImage, compare, overlay, covering: open !== null };
}

/**
 * Two images: side by side on a wide screen, or in one frame with A and B to
 * flip between, which shows what moved. A phone has only the flip.
 */
function CompareView({ a, b, onClose, onGoTo, missing }: { a: CompareSide; b: CompareSide; onClose: () => void; onGoTo?: (target: OutputMessageTarget) => void; missing: boolean }): React.ReactPortal {
  const [layout, setLayout] = useState<'side' | 'flip'>(() => (window.matchMedia?.('(min-width: 768px)').matches ? 'side' : 'flip'));
  const [showing, setShowing] = useState<'a' | 'b'>('a');
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
      if (layout === 'flip' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === ' ')) { e.preventDefault(); setShowing((s) => (s === 'a' ? 'b' : 'a')); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [layout, onClose]);
  const sides = { a, b };
  const current = sides[showing];
  const segment = (on: boolean) => `h-9 rounded-md px-3 text-[14px] font-medium ${on ? 'bg-white/15 text-fg' : 'text-fg-2 hover:text-fg'}`;
  return createPortal(
    <div data-outputs-compare role="dialog" aria-modal="true" aria-label="Compare images" className="fixed inset-0 z-[100] flex flex-col" style={{ background: '#000' }}>
      <div className="flex items-center gap-2 px-2 pt-[var(--app-safe-area-top)]">
        <p className="min-w-0 flex-1 py-[11px] pl-2 text-[15px] font-medium text-fg">Compare</p>
        {missing && <span data-outputs-missing className="shrink-0 text-[13px] text-fg-3">That reply is no longer in this conversation</span>}
        <div className="hidden items-center gap-1 rounded-lg bg-white/5 p-0.5 md:flex" role="group" aria-label="Layout">
          <button type="button" aria-pressed={layout === 'side'} onClick={() => setLayout('side')} className={segment(layout === 'side')}>
            <span className="flex items-center gap-1.5"><Columns2 size={16} aria-hidden />Side by side</span>
          </button>
          <button type="button" aria-pressed={layout === 'flip'} onClick={() => setLayout('flip')} className={segment(layout === 'flip')}>
            <span className="flex items-center gap-1.5"><Layers size={16} aria-hidden />Flip</span>
          </button>
        </div>
        <button type="button" data-outputs-compare-close aria-label="Close" onClick={onClose} className={barButton}>
          <X size={18} aria-hidden />
          <span className="hidden sm:inline">Close</span>
        </button>
      </div>
      {layout === 'side' ? (
        <div className="grid min-h-0 flex-1 grid-cols-2 gap-3 p-3">
          {(['a', 'b'] as const).map((key) => (
            <figure key={key} className="m-0 flex min-h-0 flex-col gap-2">
              <figcaption className="flex items-baseline gap-2 text-[13px] leading-snug text-fg-2">
                <span className="font-mono text-fg-3">{key.toUpperCase()}</span>
                <span className="min-w-0 flex-1 break-words">{sides[key].caption}</span>
                {onGoTo && <button type="button" onClick={() => onGoTo(sides[key].target)} className="shrink-0 text-fg-3 hover:text-fg">Go to reply</button>}
              </figcaption>
              <div className="min-h-0 flex-1 overflow-auto rounded-md bg-white/[0.03]">
                <img src={sides[key].src} alt={sides[key].caption} className="mx-auto block max-w-full" />
              </div>
            </figure>
          ))}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-2 p-3">
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 rounded-lg bg-white/5 p-0.5" role="group" aria-label="Image shown">
              {(['a', 'b'] as const).map((key) => (
                <button key={key} type="button" data-outputs-flip={key} aria-pressed={showing === key} onClick={() => setShowing(key)} className={`${segment(showing === key)} min-w-[44px]`}>
                  {key.toUpperCase()}
                </button>
              ))}
            </div>
            <p className="min-w-0 flex-1 break-words text-[13px] leading-snug text-fg-2">{current.caption}</p>
            {onGoTo && <button type="button" onClick={() => onGoTo(current.target)} className="shrink-0 px-1 text-[13px] text-fg-3 hover:text-fg">Go to reply</button>}
          </div>
          {/* Both stay mounted in one frame, so flipping never reflows or reloads. */}
          <div className="min-h-0 flex-1 overflow-auto rounded-md bg-white/[0.03]">
            <button type="button" aria-label="Flip between A and B" onClick={() => setShowing((s) => (s === 'a' ? 'b' : 'a'))} className="relative block w-full">
              {(['a', 'b'] as const).map((key) => (
                <img key={key} src={sides[key].src} alt={sides[key].caption} className={`mx-auto block max-w-full ${showing === key ? '' : 'invisible absolute inset-x-0 top-0'}`} />
              ))}
            </button>
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}

/** One tile: the thumbnail and its caption, clamped to two lines with the whole caption on hover. */
function OutputTile({ image, label, selected, onOpen }: { image: OutputImage; label: string; selected?: 'A' | 'B' | null; onOpen: () => void }): JSX.Element {
  const src = outputImageUrl(image.path, image);
  return (
    <figure className="m-0 min-w-0">
      <button
        type="button"
        data-outputs-tile={image.path}
        aria-pressed={selected === undefined ? undefined : Boolean(selected)}
        aria-label={image.caption || fileName(image.path)}
        onClick={onOpen}
        className={`relative block w-full overflow-hidden rounded-md border bg-surface ${selected ? 'border-accent ring-1 ring-accent' : 'border-line hover:border-line-2'}`}
      >
        <span className="block aspect-[16/10]">
          <img src={src} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover object-top" />
        </span>
        {selected && <span className="absolute left-1.5 top-1.5 grid h-6 w-6 place-items-center rounded-full bg-accent font-mono text-[12px] font-medium text-bg">{selected}</span>}
      </button>
      <figcaption title={image.caption} className="line-clamp-2 break-words pt-1.5 text-[12px] leading-snug text-fg-3">{label}</figcaption>
    </figure>
  );
}

/**
 * Every screenshot the conversation has produced: shown to you first, then
 * those from worker reports. Choose two to compare.
 */
export function OutputsBrowser({ onClose, onLeave }: { onClose: () => void; onLeave?: () => void }): React.ReactPortal {
  const actions = useContext(OutputsActionsContext);
  const [indexed, setIndexed] = useState<ProjectOutputs | null>(null);
  const [failed, setFailed] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [chosen, setChosen] = useState<OutputImage[]>([]);
  const leave = useCallback(() => { onClose(); onLeave?.(); }, [onClose, onLeave]);
  const overlays = useOutputOverlays(leave);

  useEffect(() => {
    if (!actions) return;
    let live = true;
    fetch(`/api/conv/${encodeURIComponent(actions.conversationId)}/outputs?all=1`)
      .then(async (response) => {
        if (!response.ok) throw new Error(String(response.status));
        const body = await response.json() as ProjectOutputs;
        if (live) setIndexed(body);
      })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [actions]);

  const all = useMemo(() => mergeAllOutputs(actions?.freshAll() ?? null, indexed), [actions, indexed]);
  const replies = all?.images.filter((image) => image.source === 'reply') ?? [];
  const reports = all?.images.filter((image) => image.source === 'report') ?? [];

  const { covering } = overlays;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !covering) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, covering]);

  const side = (image: OutputImage): CompareSide => ({
    src: outputImageUrl(image.path, image),
    caption: image.caption || fileName(image.path),
    target: { messageId: image.messageId, ...(image.seq !== undefined ? { seq: image.seq } : {}) },
  });
  const pick = (image: OutputImage) => {
    if (!choosing) { overlays.openImage(image, all?.galleries); return; }
    const already = chosen.some((entry) => entry.path === image.path);
    const next = already ? chosen.filter((entry) => entry.path !== image.path) : [...chosen, image].slice(-2);
    setChosen(next);
    if (next.length === 2) {
      overlays.compare(side(next[0]!), side(next[1]!));
      setChosen([]);
      setChoosing(false);
    }
  };
  const mark = (image: OutputImage): 'A' | 'B' | null | undefined => {
    if (!choosing) return undefined;
    const at = chosen.findIndex((entry) => entry.path === image.path);
    return at === 0 ? 'A' : at === 1 ? 'B' : null;
  };
  const grid = (images: OutputImage[]) => (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {images.map((image) => <OutputTile key={image.path} image={image} label={image.caption || fileName(image.path)} selected={mark(image)} onOpen={() => pick(image)} />)}
    </div>
  );

  return createPortal(
    <div data-outputs-browser role="dialog" aria-modal="true" aria-label="All outputs" className="fixed inset-0 z-[90] flex flex-col bg-bg">
      <div className="flex items-center gap-2 border-b border-line px-3 pt-[var(--app-safe-area-top)]">
        <h2 className="min-w-0 flex-1 py-3 pl-1 text-[16px] font-medium text-fg">All outputs</h2>
        <button
          type="button"
          data-outputs-choose
          aria-pressed={choosing}
          onClick={() => { setChoosing((c) => !c); setChosen([]); }}
          className={`flex h-11 items-center gap-1.5 rounded-md px-3 text-[14px] font-medium hover:bg-surface-2 ${choosing ? 'text-accent' : 'text-fg-2'}`}
        >
          <Columns2 size={17} aria-hidden />
          {choosing ? 'Cancel' : 'Compare two'}
        </button>
        <button type="button" data-outputs-browser-close aria-label="Close" onClick={onClose} className="flex h-11 items-center gap-1.5 rounded-md px-3 text-[14px] font-medium text-fg-2 hover:bg-surface-2">
          <X size={17} aria-hidden />
          <span className="hidden sm:inline">Close</span>
        </button>
      </div>
      {choosing && <p className="px-4 pt-3 text-[13px] text-fg-2">{chosen.length === 0 ? 'Choose the first image' : 'Choose the image to compare it with'}</p>}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-4">
        <div className="mx-auto flex max-w-[1100px] flex-col gap-8">
          {!all && !failed && <p className="text-[13px] text-fg-3">Loading</p>}
          {failed && !all?.images.length && <p className="text-[13px] text-fg-3">Outputs could not be loaded</p>}
          {replies.length > 0 && (
            <section data-outputs-shown className="flex flex-col gap-3">
              <h3 className="text-[13px] font-medium text-fg-2">Shown to you</h3>
              {grid(replies)}
            </section>
          )}
          {reports.length > 0 && (
            <section data-outputs-reports className="flex flex-col gap-3">
              <h3 className="text-[13px] font-medium text-fg-2">From worker reports</h3>
              {grid(reports)}
            </section>
          )}
          {all && all.images.length === 0 && <p className="text-[13px] text-fg-3">No screenshots yet</p>}
        </div>
      </div>
      {overlays.overlay}
    </div>,
    document.body,
  );
}
