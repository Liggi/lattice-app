import { type JSX, useLayoutEffect, useRef } from 'react';
import { planet } from '../Orbit/sky';
import { light, surface } from '../Quayside/paint';

/** A tiny slice of the same sky as the scene, in the margin of the open journal. */
export function JournalSky({ moon }: { moon: boolean }): JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const width = 86, height = 64;
    const p = surface(width, height);
    const { r, px, oval, poly, line } = p;
    r(0, 0, width, height, moon ? '#172a50' : '#462538');
    light(p, 77, 52, 63, 76, moon ? '#9460db' : '#ee7445', .9);
    light(p, 81, 53, 49, 29, '#ff8755', .84);
    if (moon) {
      for (const [x, y] of [[18, 24], [46, 13], [77, 19], [28, 19], [48, 29], [58, 5], [76, 7], [37, 41], [39, 7], [68, 33], [81, 26]]) px(x, y, '#b2dcff');
      planet({ p, width, height, padX: 0, padY: 0, phone: true }, 61, 20, 12, {
        ink: [20, 27, 61], dusk: [54, 83, 147], ocean: [70, 137, 211], ice: [136, 226, 255],
        cream: [255, 245, 212], salmon: [160, 229, 228], lavender: [107, 139, 211], blush: [117, 113, 193],
        ring: [[114, 151, 216], [255, 186, 104]], halo: '#739bfc',
      });
    } else {
      oval(62, 24, 9, 9, '#ffd778');
      oval(63, 23, 8, 8, '#fff1b5');
      for (const [x, y] of [[40, 19], [52, 25], [68, 17], [74, 20], [60, 32]]) {
        r(x, y, 12, 1, '#ffc586'); r(x + 2, y - 1, 5, 1, '#ffdfad');
      }
    }
    const ridges = moon ? ['#685285', '#453d78', '#242952', '#172343'] : ['#a54d52', '#693448', '#4d2941', '#301f34'];
    poly(ridges[0], 21, 56, 42, 44, 58, 51, 71, 43, 80, 35, 86, 37, 86, 64, 21, 64);
    poly(ridges[1], 38, 64, 48, 49, 57, 53, 75, 47, 83, 40, 86, 43, 86, 64);
    poly(ridges[2], 16, 64, 41, 51, 53, 55, 72, 51, 86, 51, 86, 64);
    poly(ridges[3], 25, 64, 53, 59, 68, 54, 86, 56, 86, 64);
    // The marker on the near ridge is for the current assignment.
    line(70, 38, 70, 55, '#fbd182');
    px(70, 38, '#fff8cf');
    for (const [x,y] of [[67,55],[69,54],[71,54],[73,55],[68,55]]) px(x,y,'#544879');
    line(69, 39, 69, 55, ridges[3]);
    poly('#ef5937', 71, 39, 75, 40, 81, 39, 78, 42, 81, 45, 75, 46, 71, 45);
    poly('#b33a4f', 71, 43, 75, 45, 79, 44, 81, 45, 75, 46, 71, 45);
    r(72, 40, 1, 4, '#ff8b39');
    line(71, 39, 76, 40, '#ffab50'); line(77, 40, 81, 39, '#ffab50');
    canvas.current!.getContext('2d')!.drawImage(p.canvas, 0, 0);
  }, [moon]);
  return <canvas aria-hidden width={86} height={64} ref={canvas} />;
}
