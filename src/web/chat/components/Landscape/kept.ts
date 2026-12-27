/**
 * Whether the pictures a painter keeps are still there. WebKit holds the pixels
 * of every canvas in a process of its own, which iOS stops when it wants the
 * memory back. They are all blank then, no event or error says so, and drawing
 * goes on working. One pixel, kept like the rest of them, tells.
 */
let pixel: OffscreenCanvasRenderingContext2D | null = null;
const isThere = (): boolean => pixel!.getImageData(0, 0, 1, 1).data.some((n) => n !== 0);

/** How often a picture that stands still is looked at: the longest it can be blank. A moving one is looked at every time it is drawn. */
export const LOOK_MS = 1000;

export function keptAreGone(): boolean {
  if (pixel) return !isThere();
  pixel = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })!;
  pixel.fillRect(0, 0, 1, 1);
  return false;
}
