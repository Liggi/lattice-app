import React, { type JSX } from 'react';
import { ChevronLeft, ChevronRight, Expand, Minus, Plus } from 'lucide-react';
import type { Point, Size, View } from './viewer-geometry';

/** What one press of Zoom in or Zoom out multiplies or divides the scale by. */
export const ZOOM_STEP = 1.35;

const BUTTON = 'flex h-11 min-w-11 shrink-0 touch-manipulation items-center justify-center rounded-md text-[15px] font-medium text-fg hover:bg-white/10 disabled:opacity-30 disabled:hover:bg-transparent';

/** Zoom out, a slider, Zoom in and Fit. With two images on a phone, Previous and Next sit at its ends instead of in a strip of their own. */
export function ZoomBar({ scale, max, onScale, onFit, paging }: {
  scale: number;
  max: number;
  onScale: (scale: number) => void;
  onFit: () => void;
  paging?: { index: number; count: number; go: (step: number) => void };
}): JSX.Element {
  return (
    <div data-image-viewer-zoom className="flex items-center justify-center gap-0.5 max-sm:w-full max-sm:px-1.5">
      {paging && (
        <button type="button" aria-label="Previous image" data-image-viewer-prev className={BUTTON} disabled={paging.index === 0} onClick={() => paging.go(-1)}>
          <ChevronLeft size={22} aria-hidden />
        </button>
      )}
      <button type="button" aria-label="Zoom out" className={BUTTON} disabled={scale <= 1} onClick={() => onScale(scale / ZOOM_STEP)}>
        <Minus size={18} aria-hidden />
      </button>
      <input
        type="range"
        aria-label="Zoom"
        aria-valuetext={`${Math.round(scale * 100)}%`}
        min={1}
        max={max}
        step={0.01}
        value={scale}
        onChange={(e) => onScale(Number(e.currentTarget.value))}
        // The arrow keys go back to paging once the slider is let go; reached with Tab, it keeps them.
        onPointerUp={(e) => e.currentTarget.blur()}
        className="h-11 w-[200px] [color-scheme:dark] min-w-0 cursor-pointer touch-none accent-[#e8e5df] max-sm:w-auto max-sm:max-w-[48vw] max-sm:flex-1"
      />
      <button type="button" aria-label="Zoom in" className={BUTTON} disabled={scale >= max} onClick={() => onScale(scale * ZOOM_STEP)}>
        <Plus size={18} aria-hidden />
      </button>
      <button type="button" data-image-viewer-fit className={`${BUTTON} gap-1.5 px-2 sm:px-3`} disabled={scale <= 1} onClick={onFit}>
        <Expand size={16} aria-hidden />
        Fit
      </button>
      {paging && (
        <button type="button" aria-label="Next image" data-image-viewer-next className={BUTTON} disabled={paging.index === paging.count - 1} onClick={() => paging.go(1)}>
          <ChevronRight size={22} aria-hidden />
        </button>
      )}
    </div>
  );
}

/**
 * The whole image in small, with the part on screen outlined; a tap or a drag on it moves there.
 * It keeps its space when the whole image is on screen, so zooming doesn't move what is being read.
 */
export function Overview({ src, image, view, stage, onMove }: {
  src: string;
  /** The image's size at scale 1. */
  image: Size;
  view: View;
  stage: Size;
  /** Given the point pressed, as a fraction of the image. */
  onMove: (to: Point) => void;
}): JSX.Element {
  const w = image.w * view.s;
  const h = image.h * view.s;
  const left = Math.max(0, -view.x / w);
  const top = Math.max(0, -view.y / h);
  const right = Math.min(1, (stage.w - view.x) / w);
  const bottom = Math.min(1, (stage.h - view.y) / h);
  const move = (e: React.PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const share = (n: number) => Math.min(1, Math.max(0, n));
    onMove({ x: share((e.clientX - r.left) / r.width), y: share((e.clientY - r.top) / r.height) });
  };
  return (
    <div
      data-image-viewer-overview
      aria-hidden
      className="relative mx-auto mt-1.5 shrink-0 cursor-crosshair touch-none overflow-hidden rounded-[5px] ring-1 ring-white/20"
      style={{
        aspectRatio: image.w / image.h,
        width: `min(100% - 24px, min(104px, 12.5dvh) * ${image.w / image.h})`,
        visibility: view.s > 1 ? undefined : 'hidden',
      }}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); move(e); }}
      onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) move(e); }}
    >
      <img src={src} alt="" draggable={false} className="pointer-events-none block h-full w-full select-none" />
      <div
        data-image-viewer-region
        className="pointer-events-none absolute rounded-[3px] border-[1.5px] border-accent"
        style={{
          left: `${left * 100}%`, top: `${top * 100}%`, width: `${(right - left) * 100}%`, height: `${(bottom - top) * 100}%`,
          boxShadow: '0 0 0 500px rgba(0,0,0,0.5)',
        }}
      />
    </div>
  );
}
