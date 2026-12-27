import { type Frame, path } from '../Crew/acting';
import type { Part } from '../Crew/actors';
import { grip } from '../Crew/crew';
import type { Hands } from '../Together/acting';
import { type Pen, light } from '../Quayside/paint';
import { coin, copper, ease, glass, ink, pose, snow } from './tools';

/** A ribbon of old messages with alternating speech tails. It comes from
 * one roller, disappears onto another and can wind backwards. */
function ribbon(p: Pen, moon: boolean, turn: number): void {
  const { r, px, line, oval } = p;
  const trim = moon ? '#7ad8e9' : '#e89552', stock = moon ? '#343863' : '#582c51';
  r(12, -41, 28, 33, ink); r(13, -40, 26, 31, stock);
  r(14, -39, 24, 28, '#251635');
  r(13, -40, 1, 30, trim); r(38, -40, 1, 30, moon ? '#758db8' : copper);
  const position = Math.round(turn * 17.5);
  p.g.save(); p.g.beginPath(); p.g.rect(14, -39, 24, 28); p.g.clip();
  for (let i = -1; i < 7; ++i) {
    const y = -37 + i * 14 - position;
    if (y < -51 || y > -10) continue;
    const right = i % 2 !== 0, width = [14, 16, 15, 14, 16, 13][(i + 6) % 6];
    const tint = ['#7beaff', '#ff99b7', '#ffcf68', '#60eebe'][(i + 4) % 4];
    // Stagger the two speakers. Their tails sit in the gutter, clear of
    // the previous message even while the glass passes over the reel.
    const x = right ? 36 - width : 16;
    r(x, y + 2, width, 5, tint); r(x + 1, y + 1, width - 2, 7, tint);
    r(x + 2, y, width - 4, 9, tint); r(x + 3, y, width - 6, 1, snow);
    for (let j = 0; j < 4; ++j) {
      r(right ? x + width - 6 + j : x + 2, y + 8 + j, 4 - j, 1, tint);
    }
    r(x + 3, y + 3, width - 6, 1, '#382043');
    r(x + 3, y + 5, width - 9, 1, '#764270');
  }
  p.g.restore();
  for (const y of [-40, -10]) {
    r(11, y - 2, 30, 4, ink); r(12, y - 1, 28, 2, trim);
    r(14, y - 1, 23, 1, moon ? snow : coin);
    r(13, y - 1, 2, 2, stock); r(37, y - 1, 2, 2, stock);
  }
  // The near end of the reel. Its brass peg turns with the wrist.
  oval(12, -15, 5, 5, ink); oval(12, -15, 4, 4, trim); oval(12, -15, 3, 3, stock);
  const [x, y] = crank(turn);
  line(12, -15, x, y, coin, 2); px(12, -15, snow);
}

function crank(turn: number): [number, number] {
  return [12 + Math.round(3 * Math.cos(turn * Math.PI * 2)), -15 + Math.round(4 * Math.sin(turn * Math.PI * 2))];
}

export function slack(a: Part, f: Frame, moon: boolean, t: number): Hands {
  const turn = 2.8 * ease(t, .69, 2.26) - 1.28 * ease(t, 2.45, 3.25) + .08 * ease(t, 3.42, 3.75);
  const [x, y] = crank(turn);
  const up = ease(t, .18, .64) - ease(t, 4.84, 5.34);
  const look = ease(t, 3.24, 3.65) - ease(t, 4.49, 4.89);
  pose(f, t, [
    [0, 0, 0, 0, 0, 6, -7, -5, -7], [.34, 2, 2, 1, 1, 10, -10, 4, -9],
    [.66, 1, 0, 0, -1, 15, -15, 9, -10], [1.37, 2, 1, 1, 0, 12, -16, 9, -10],
    [1.8, 1, -1, 0, -1, 12, -12, 10, -10], [2.32, 0, 1, -1, 1, 12, -14, 8, -10],
    [2.79, 1, 0, 0, 0, 12, -17, 8, -9], [3.24, 2, -1, 0, -1, 9, -16, 9, -10],
    [3.66, 2, -1, 1, -1, 10, -17, 8, -9], [4.15, 3, -1, 1, -1, 15, -21, 8, -10],
    [4.51, 1, 0, -1, 0, 10, -16, 8, -9], [4.85, 0, 0, 0, 0, 9, -12, 8, -10],
    [5.27, 2, 2, 1, 1, 11, -10, 8, -10], [5.6, 0, 0, 0, 0, 6, -7, -5, -7],
  ]);
  if (t >= .66 && t <= 3.24) f.wrist = [x, y];
  f.gaze = t > 1.32 && t < 1.54 || t > 2.02 && t < 2.36 ? 1 : -1;
  f.down = t < .54 || t > 4.76;
  f.view = (.58 < t && t < 2.22) || (2.65 < t && t < 4.52) ? 'side' : 'near';
  return { over: [], behind: p => light(p, 22, -23, 25, 26, '#f685ff', .28 * up), layers: {
    mid: p => {
      if (up <= 0) return;
      p.g.save(); p.g.beginPath(); p.g.rect(5, -45, 37, 38); p.g.clip();
      p.at(0, 36 * (1 - up), false, () => ribbon(p, moon, turn));
      p.g.restore();
    },
    last: p => {
      if (!look) return;
      glass(p, ...f.wrist, 5, -Math.round(7 * look), moon);
      grip(p, a.id, ...f.wrist, moon);
    },
  } };
}

/** Two facing versions held against the light. Their spines never meet.
 * The baton follows the existing type without making a mark on it. */
function sheets(p: Pen, rise: number, open: number, moon: boolean): void {
  const { r, line } = p;
  const height = Math.round(24 * rise), opposite = Math.round(15 * open);
  const trim = moon ? '#8fe3fd' : coin;
  r(11, -11, 17 + opposite, 3, ink);
  r(12, -10, 15 + opposite, 1, trim);
  for (const side of [1, 0]) {
    if (side && opposite === 0) continue;
    const x = 12 + opposite * side, y = -10 - height;
    const rule = side ? '#087374' : '#b1344b';
    r(x - 1, y - 1, 16, height + 1, ink);
    r(x, y, 14, height, side ? '#baf4df' : '#ffe1c3');
    r(x, y, 14, 8, rule);
    r(x + 1, y, 12, 1, side ? '#51edcf' : '#ff795a');
    r(x + 4, y + 4, 6, 2, snow);
    if (side) r(x + 6, y + 2, 2, 6, snow);
    for (let i = 0; i < 5; ++i) {
      const indent = i === 1 || i === 2 ? 4 : 2;
      const width = i === 3 ? 10 : i === 2 ? side ? 8 : 4 : i === 4 ? 6 : 7;
      if (i === 2) r(x + 1, y + 9 + i * 3, 12, 3, side ? '#68dcad' : '#ff9b87');
      r(x + indent, y + 10 + i * 3, width, 1, i === 2 ? rule : '#555374');
    }
    line(x + 12, y + height - 2, x + 13, y + height - 3, rule);
    r(x + 12, y + height - 1, 2, 1, rule);
  }
}
export function review(a: Part, f: Frame, moon: boolean, t: number): Hands {
  const rise = ease(t, .2, .65) - ease(t, 4.94, 5.55), open = ease(t, .7, 1.16);
  pose(f, t, [
    [0, 0, 0, 0, 0, 6, -7, -5, -7], [.33, 2, 2, 1, 1, 11, -10, 8, -10],
    [.74, -1, -1, 0, 0, 11, -13, 9, -11], [1.08, 2, 0, 1, 0, 14, -16, 11, -11],
    [1.46, -1, 0, -1, -1, 7, -12, 9, -11], [2.05, 3, -1, 1, -1, 15, -14, 9, -11],
    [2.45, 3, 0, 1, 0, 14, -13, 9, -11], [2.8, -1, 1, -1, 1, 7, -10, 9, -11],
    [3.12, -1, 2, -1, 1, 8, -9, 9, -11], [3.54, 3, 1, 1, 0, 15, -11, 9, -11],
    [3.95, 3, 1, 1, 0, 16, -10, 9, -11], [4.31, 1, -1, 0, -1, 9, -10, 9, -11],
    [4.74, 0, 0, 0, 0, 7, -9, 7, -10], [5.12, 1, 0, 0, 0, 12, -14, 7, -10],
    [5.51, 2, 2, 1, 1, 11, -10, 10, -10], [5.8, 0, 0, 0, 0, 6, -7, -5, -7],
  ]);
  f.view = t > 1.8 && t < 2.56 || t > 3.28 && t < 4.13 ? 'side' : 'near';
  f.down = t < .65 || t > 4.85;
  f.gaze = t < 2.54 || t > 4 ? -1 : 0;
  f.foot = f.view === 'side' ? 1 : 0;
  return { over: [], behind: p => light(p, 25, -21, 29, 21, '#ffdd99', .32 * rise), layers: {
    mid: p => {
      if (!rise) return;
      p.g.save(); p.g.beginPath(); p.g.rect(10, -39, 34, 33); p.g.clip();
      sheets(p, rise, open, moon);
      p.g.restore();
    },
    last: p => {
      if (t < 1.1 || t > 4.72) return;
      const [x, y] = f.wrist;
      const [u, v] = path(t, [
        [1.1, 17, -15], [1.37, 16, -24], [1.6, 20, -24], [2.03, 30, -24], [2.23, 33, -24],
        [2.5, 30, -21], [2.84, 16, -18], [3.1, 19, -18], [3.49, 30, -18], [3.96, 34, -18],
        [4.32, 22, -27], [4.56, 15, -22], [4.72, 11, -13],
      ]);
      p.line(x - 1, y - 1, u - 1, v - 1, ink, 3); p.line(x, y, u, v, moon ? '#6feaff' : coin);
      p.r(u - 1, v - 1, 3, 3, ink); p.px(u, v, snow);
      grip(p, a.id, x, y, moon);
    },
  } };
}
