/** How an image sits in the viewer's stage: its fitted size, how it opens, and how far it moves and zooms. */

export type Size = { w: number; h: number };
export type Point = { x: number; y: number };
/** The image's top-left corner in the stage, and its scale over the fitted size. */
export type View = { s: number; x: number; y: number };

/** Space kept between the image and the stage's edges. */
export const PAD = 12;

/** Fit a long image to its width, and scroll, when fitting it whole would show it under this share of that width. */
const LONG_SHARE = 0.6;
/** The largest phone screens are 1320 pixels across, and the tallest about 2.4 times as tall as wide. A screenshot of one is shown whole; anything longer or wider is a page to scroll. */
const PHONE_SCREEN = { w: 1320, ratio: 2.4 };
/** On a phone a wide image opens at most this much over its fitted size. It is what makes a 16:10 screen fill the height, and keeps over a third of the width in view. */
const WIDE_OPEN = 2.7;

export interface Fit {
  /** The size at scale 1, which the Fit button returns to: the whole image, or a long one at its full width. */
  size: Size;
  /** Opens enlarged on a phone, with the overview: a landscape image that would be under half its pixels across when whole. */
  wide: boolean;
  /** The scale it opens at. */
  open: number;
  /** The scale a double tap goes to. */
  near: number;
  max: number;
}

/** `small` is a phone's screen, either way up; `phone` is one held upright. */
export function fitImage(natural: Size, stage: Size, { small, phone }: { small: boolean; phone: boolean }): Fit {
  const room = { w: Math.max(1, stage.w - 2 * PAD), h: Math.max(1, stage.h - 2 * PAD) };
  const across = Math.min(1, room.w / natural.w);
  const whole = Math.min(across, room.h / natural.h);
  const long = natural.h > natural.w && whole < across * LONG_SHARE
    && (natural.w > PHONE_SCREEN.w || natural.h > natural.w * PHONE_SCREEN.ratio);
  // On a small screen an image that runs down the screen uses its full width, edge to edge.
  const edgeToEdge = Math.min(1, stage.w / natural.w);
  const k = long ? (small ? edgeToEdge : across) : whole;
  const wide = phone && natural.w > natural.h && natural.w >= 2 * stage.w;
  let open = 1;
  if (wide) open = Math.max(1, Math.min(1 / k, room.h / (natural.h * k), WIDE_OPEN));
  else if (small && whole < across) open = edgeToEdge / k;
  return {
    size: { w: natural.w * k, h: natural.h * k },
    wide,
    open,
    near: Math.max(2.5, open * 1.6),
    // Six times the fitted size, or more when that is still short of the image's own pixels.
    max: Math.max(6, 1 / k),
  };
}

/** Centres an axis the image fits on; otherwise keeps the image's edges from leaving the stage's. */
export function clampAxis(pos: number, length: number, room: number): number {
  if (length <= room + 0.5) return (room - length) / 2;
  return Math.min(PAD, Math.max(room - PAD - length, pos));
}
