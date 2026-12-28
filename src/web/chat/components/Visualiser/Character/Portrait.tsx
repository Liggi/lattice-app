import { type JSX, useLayoutEffect, useRef } from 'react';
import type { Habit, PersonBrief } from '@/types/character';
import { drawnAs } from '@/utils/cast';
import { habit } from '../Camp/habits';
import { pose } from '../Crew/acting';
import type { Part } from '../Crew/actors';
import { person } from '../Crew/crew';
import { wear } from '../Elsewhere/dress';
import { useBackdrop } from '../Packs/backdrop';
import { useDress } from '../Packs/here';
import { withHands } from '../Together/acting';
import { type Pen, surface } from '../Quayside/surface';

// A still from their own idle animation, painted by the same artist as the scene.
const MOMENT: Record<Habit, number> = { spyglass: 5.1, tea: 4.2, whittle: 4.45, harmonica: 3.08, juggle: 2.6 };

function setting(p: Pen, moon: boolean): void {
  const { r, oval, px, line, poly } = p;
  // A small patch of sky and the place where the boots meet the ground.
  const sky = moon ? ['#1e2955', '#344674', '#536a99', '#7ab0c6', '#90d1ce'] : ['#f78b68', '#ffa16c', '#ffbd74', '#ffda91', '#ffeaaf'];
  for (let v = 0; v < 37; v++) {
    const dx = Math.round(Math.sqrt(Math.max(0, 420 - (v - 20) ** 2)));
    r(23 - dx, v + 3, dx * 2 + 1, 1, sky[Math.floor(v / 8)]);
  }
  if (moon) {
    oval(34, 13, 6, 6, '#7ec4e2'); oval(36, 12, 5, 5, '#c6efe6');
    line(25, 16, 43, 9, '#5295ce', 2); line(25, 17, 44, 10, '#ffe0a3');
    for (const [x, y] of [[11,13],[7,20],[25,6],[29,9],[39,18],[17,7],[36,23],[9,15]]) px(x,y,'#fff');
    r(13,8,1,5,'#fff'); r(11,10,5,1,'#fff');
    poly('#486293', 2,29,8,24,13,29,18,26,24,30,36,27,42,22,44,34,2,34);
    poly('#213359', 4,32,14,27,18,31,30,35,44,26,45,31,38,37,11,38);
  } else {
    oval(34, 15, 6, 6, '#fff6bf');
    r(4,15,14,1,'#ffe7ad');r(8,13,6,2,'#ffe7ad'); r(31,19,14,1,'#fff4bf'); r(36,18,6,1,'#fff4bf');
    poly('#cc7271', 4,25,10,19,14,23,19,26,34,27,38,23,44,21,43,29,4,28);
    r(4,28,39,3,'#639597');r(6,31,35,4,'#3c7888');r(10,35,27,4,'#285569');
    r(33,28,7,1,'#fff0ba');r(32,30,4,1,'#ffcb87');r(36,32,2,1,'#ffbb76');
    r(7,22,3,9,'#793a54');r(7,22,2,6,'#fff1bb');r(7,24,2,2,'#dc5642');
    r(6,19,5,3,'#773349');r(7,18,3,2,'#773349');r(7,20,2,1,'#ffdf78');
    poly('#404459', 1,31,5,28,11,27,18,33,7,35);
  }
  const top = moon ? '#79b2c6' : '#f9ad68', edge = moon ? '#465985' : '#a35645', dark = moon ? '#242e56' : '#5e3644';
  r(6,35,35,5,dark); r(3,35,41,1,top); r(4,36,39,2,edge);
  r(9,40,30,1,dark);r(14,41,20,1,edge);
  for (const x of [5, 11, 32, 40]) r(x,37,4,1,top);
  for (const x of [6, 39]) {
    r(x,31,2,9,dark);r(x-1,30,4,1,dark);r(x,31,1,7,edge);r(x-1,29,4,1,top);
    if (moon) { r(x,31,2,2,'#9ffdf6'); r(x,33,2,1,'#45819c'); }
  }
}

/** Somebody in the middle of what they do with a quiet moment, somewhere in the world they are in. */
export function Portrait({ brief, moon }: { brief: PersonBrief; moon: boolean }): JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null), look = drawnAs(brief), dress = useDress(), backdrop = useBackdrop();
  useLayoutEffect(() => {
    const ink = ref.current!.getContext('2d')!, p = surface(48, 44);
    if (backdrop) p.g.drawImage(backdrop, 0, 0);
    else if (backdrop === undefined) setting(p, moon);
    const part: Part = { id: look, x: brief.habit === 'spyglass' ? 20 : 22, y: 35, open: 0, since: 0, replaced: false, bearing: 'resting', face: 'right', place: -1, habit: brief.habit };
    // A separate id for motion interpolation, so painting this still can't
    // pull a moving person's arms out of place on the main thread.
    const t = MOMENT[brief.habit], f = pose(part, t);
    f.cup = undefined;
    f.blink = false;
    f.flip = false;
    const hands = habit({ ...part, id: -1 - look }, f, t, moon);
    // Held clear of their face for the picture, with both hands still on it.
    if (brief.habit === 'tea' && hands.front) {
      const cup = hands.front;
      f.view = 'forward';
      hands.front = pen => pen.at(3, 2, false, () => cup(pen));
      for (const hand of hands.over) f[hand] = [f[hand][0] + 3, f[hand][1] + 2];
    }
    wear(dress, () => withHands(p, part, f, hands, moon, () => person(p, part, f, moon, t, hands.layers)));
    ink.clearRect(0, 0, p.w, p.h);
    ink.drawImage(p.canvas, 0, 0);
  }, [look, moon, brief.habit, dress, backdrop]);
  return <span className="person-portrait"><canvas width={48} height={44} ref={ref} aria-hidden /></span>;
}
