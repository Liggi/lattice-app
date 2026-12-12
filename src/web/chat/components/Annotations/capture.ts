/**
 * Screenshots of the page for an annotation, taken in the browser: the page is
 * rendered once at the viewport's size, then cut into a close-up of the picked
 * spot (with some of what surrounds it) and the whole screen, each with the
 * spot outlined.
 *
 * modern-screenshot clones the page into an SVG foreignObject, so the browser
 * paints it with its own CSS engine: oklch colours, custom properties, web
 * fonts and SVG icons come out as they show. It is loaded only when the user
 * picks something, so the main bundle does not carry it.
 *
 * Before cloning, the library waits for every <img> and <video> in the page to
 * load. A chat's galleries keep their other slides as lazy images that never
 * load, so on such a chat that wait always ran to its 30 s default (30 s of a
 * 31 s capture, measured on a long chat with four gallery images). The page
 * is captured as it shows, so the capture does not wait for media.
 */

import type { AnnotationRect } from '@/types/annotations';
import { OVERLAY_ATTR } from './page-context';

/** Context kept around the picked spot in the close-up, in CSS pixels. */
const CROP_PADDING = 32;
const OUTLINE = '#22d3ee';
/**
 * The whole capture. Measured at about 1 s on a long chat (1440 × 900 at 2x,
 * headless Chromium); past this the note card offers Retry instead of a spinner
 * that never ends, and the note still saves with the page details.
 */
export const CAPTURE_TIMEOUT_MS = 10_000;
/**
 * Fetches of the fonts and images the copy embeds. Half the whole capture's
 * limit, so one slow asset is left blank rather than failing the screenshot.
 */
const ASSET_TIMEOUT_MS = CAPTURE_TIMEOUT_MS / 2;

export interface CaptureResult {
  cropPng: string;
  fullPng: string;
}

function pageBackground(): string {
  const body = getComputedStyle(document.body).backgroundColor;
  if (body && body !== 'rgba(0, 0, 0, 0)' && body !== 'transparent') return body;
  return getComputedStyle(document.documentElement).backgroundColor || '#0b0d10';
}

function outline(ctx: CanvasRenderingContext2D, rect: AnnotationRect, scale: number, offsetX = 0, offsetY = 0): void {
  ctx.save();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2 * scale;
  const box = outlineBox(rect, scale, ctx.canvas.width, ctx.canvas.height, offsetX, offsetY);
  ctx.strokeRect(box.x, box.y, box.width, box.height);
  ctx.restore();
}

/**
 * The outline's rectangle in canvas pixels: a few pixels outside the spot so
 * the line never sits on its text, but pulled in at the image's edges so all
 * four sides stay visible when the spot touches the edge of the screen.
 */
export function outlineBox(rect: AnnotationRect, scale: number, canvasWidth: number, canvasHeight: number, offsetX = 0, offsetY = 0): AnnotationRect {
  const half = scale; // half of the 2px line, in canvas pixels
  const gap = half + 3 * scale;
  const left = Math.max(half, (rect.x - offsetX) * scale - gap);
  const top = Math.max(half, (rect.y - offsetY) * scale - gap);
  const right = Math.min(canvasWidth - half, (rect.x - offsetX + rect.width) * scale + gap);
  const bottom = Math.min(canvasHeight - half, (rect.y - offsetY + rect.height) * scale + gap);
  return { x: left, y: top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}

/** The close-up's frame: the spot plus padding, kept inside the viewport. */
export function cropFrame(rect: AnnotationRect, viewport: { width: number; height: number }, padding = CROP_PADDING): AnnotationRect {
  const x = Math.max(0, Math.floor(rect.x - padding));
  const y = Math.max(0, Math.floor(rect.y - padding));
  const right = Math.min(viewport.width, Math.ceil(rect.x + rect.width + padding));
  const bottom = Math.min(viewport.height, Math.ceil(rect.y + rect.height + padding));
  return { x, y, width: Math.max(1, right - x), height: Math.max(1, bottom - y) };
}

function withTimeout<T>(work: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(message)), ms); });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

export function captureSpot(rect: AnnotationRect): Promise<CaptureResult> {
  return withTimeout(renderSpot(rect), CAPTURE_TIMEOUT_MS, `it took longer than ${CAPTURE_TIMEOUT_MS / 1000} seconds`);
}

async function renderSpot(rect: AnnotationRect): Promise<CaptureResult> {
  const { createContext, destroyContext, domToCanvas } = await import('modern-screenshot');
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  // A phone's 3x screen keeps its sharpness; the store's 12 MB cap per image bounds the rare large one.
  const scale = Math.min(3, window.devicePixelRatio || 1);
  const context = await createContext(document.documentElement, {
    width: viewport.width,
    height: viewport.height,
    scale,
    backgroundColor: pageBackground(),
    // The library's media wait uses this timeout; 1 ms passes it at once (0 would mean no limit).
    timeout: 1,
    // A copy of a scrolled list starts at its scroll origin; this shifts each scrolled box's children by its scroll offset, so a chat scrolled up shows the messages on screen, not its newest ones.
    features: { restoreScrollPosition: true },
    filter: (node) => !(node instanceof Element && node.hasAttribute(OVERLAY_ATTR)),
    // The copy loses the page's ::-webkit-scrollbar styling and would paint
    // plain white scrollbars; the live page shows them thin or not at all.
    onCloneNode: (cloned) => {
      if (!(cloned instanceof Element)) return;
      const style = document.createElement('style');
      style.textContent = '*{scrollbar-width:none!important}*::-webkit-scrollbar{display:none!important}';
      cloned.appendChild(style);
    },
  });
  context.timeout = ASSET_TIMEOUT_MS;
  let page: HTMLCanvasElement;
  try {
    page = await domToCanvas(context);
  } finally {
    destroyContext(context);
  }

  const frame = cropFrame(rect, viewport);
  const crop = document.createElement('canvas');
  crop.width = Math.round(frame.width * scale);
  crop.height = Math.round(frame.height * scale);
  const cropCtx = crop.getContext('2d');
  if (!cropCtx) throw new Error('This browser cannot draw the screenshot');
  cropCtx.drawImage(page, frame.x * scale, frame.y * scale, crop.width, crop.height, 0, 0, crop.width, crop.height);
  outline(cropCtx, rect, scale, frame.x, frame.y);

  const fullCtx = page.getContext('2d');
  if (!fullCtx) throw new Error('This browser cannot draw the screenshot');
  outline(fullCtx, rect, scale);

  return { cropPng: crop.toDataURL('image/png'), fullPng: page.toDataURL('image/png') };
}
