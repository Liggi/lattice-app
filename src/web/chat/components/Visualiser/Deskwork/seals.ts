import type { Pen } from '../Quayside/paint';
import type { Gesture } from '@/utils/work-gestures';
import { RELEASES } from './places';

/** Hand-inked thumbnails inside the normal glass. Keep this a still symbol so
 * your eye can follow the hands below. The open branch never joins the stem. */
export function seal(p: Pen, kind: Gesture, t: number): void {
  const { r, px, line, oval } = p;
  const ink = '#171631', white = '#fff8e5';
  if (kind === 'web') {
    oval(0, 0, 7, 7, ink);
    oval(0, 0, 6, 6, '#60e5ff');
    oval(0, 0, 5, 5, '#175297');
    for (const dir of [-1, 1]) {
      r(dir * 3, -2, 1, 5, white);
      r(dir * 2, -4, 1, 2, white);
      r(dir * 2, 3, 1, 2, white);
      px(dir, 5, white);
      px(dir, -5, white);
      r(-5, dir * 2, 11, 1, '#83fcf2');
    }
    return;
  }
  if (kind === 'slack') {
    // Four pairs with a dark seam between them, still legible at 1x.
    r(-6, -3, 6, 3, '#47dcff'); r(-3, -6, 3, 2, '#47dcff');
    r(1, -6, 3, 6, '#55e0a5'); r(5, -3, 2, 3, '#55e0a5');
    r(1, 1, 6, 3, '#ffc342'); r(1, 5, 3, 2, '#ffc342');
    r(-3, 1, 3, 6, '#ff467c'); r(-6, 1, 2, 3, '#ff467c');
    r(-5, -3, 4, 1, '#a9feff'); r(1, -5, 1, 4, '#c0ffdb');
    r(-3, 2, 1, 4, '#ff8f9c'); r(2, 1, 4, 1, '#fff493');
    return;
  }
  if (kind === 'pr') {
    r(-5, -4, 2, 9, white);
    r(1, -5, 4, 2, '#72ffff'); r(4, -4, 2, 8, '#72ffff');
    line(0, -5, 2, -7, '#72ffff'); line(0, -4, 2, -2, '#72ffff');
    for (const [x, y] of [[-4, 4], [-4, -4], [4, 4]]) {
      oval(x, y, 2, 2, x < 0 ? white : '#72ffff'); px(x, y, ink);
    }
    return;
  }
  // A courier's pennant above the direction of travel. The lower arrow turns
  // only when the response leaves the writer's hands.
  r(-5, -6, 1, 9, white); r(-4, -6, 10, 7, '#aa7bff');
  line(6, -6, 3, -3, ink); line(6, -1, 4, -3, ink); r(5, -4, 2, 3, ink);
  r(-3, -5, 4, 1, white); r(-3, -4, 1, 4, white); r(-3, -3, 3, 1, white);
  p.at(0, 4, kind === 'reply' && t < RELEASES.reply, () => {
    const tint = kind === 'reply' && t < RELEASES.reply ? '#ffb388' : '#8cfff7';
    r(-5, 0, 10, 2, tint); line(2, -2, 4, 0, tint, 2); line(2, 2, 4, 0, tint, 2);
  });
}
