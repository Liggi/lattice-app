/**
 * The six countries as the harbour is drawn in each: what the ground, the
 * leaves, the water and the light are made of. What stands behind the quay in
 * each of them is in `backdrops.ts`.
 */
import { clamp, lattice, light, noise, random, type Pen } from '../Quayside/paint';
import type { Dress } from './dress';
import { keyOf, personIn, type Country, type Place } from '@/utils/project-places';

const pick = <T>(list: readonly T[], n: number): T => list[Math.max(0, Math.min(list.length - 1, Math.floor(n)))];

/** Laid stones in other colours, with whatever has come down on them. */
function stones(warm: readonly string[], cool: readonly string[], joint: string, shine: string, litter: readonly string[], much: number): NonNullable<Dress['floor']> {
  return (p, x, y, w, h, sunny) => {
    const { r, px } = p, R = random(x + 2707 + y * 3137), colours = sunny ? warm : cool;
    r(x, y, w, h, colours[2]);
    for (let j = 0; j < h; j += 6) for (let i = 0, high = Math.min(h - j, 6); i < w;) {
      const a = x + i, b = y + j, len = Math.min(w - i, Math.round(6 + R() * 11));
      r(a, b, len, high, pick(colours, clamp(noise(a / 58, b / 22) * 4 + R() * 2 - .28, 0, 5)));
      if (R() < .67) r(a, b, len - 1, 1, joint + '52');
      if (R() < .7) r(a, b, 1, high, joint + '4a');
      if (R() < .66) r(a + 1, b + 1, Math.max(1, R() * (len - 1)), 1, shine + '42');
      if (R() < .22) r(a + len * .54, b + 3, 2, 1, joint + '3b');
      i += len;
    }
    for (let n = 0; n < w * h * much / 100; n++) {
      const a = x + R() * w, b = y + R() * h;
      // They gather where the ground meets something.
      if (noise(a / 23, b / 13) < .43 && R() < .75) continue;
      r(a, b + 1, 2, 1, joint + '55'); r(a, b, 1 + R() * 2, 1, pick(litter, R() * litter.length)); if (R() < .4) px(a + 1, b - 1, pick(litter, R() * litter.length));
    }
  };
}
/** Snow, trodden down along the ways people go. */
const snowfield: NonNullable<Dress['floor']> = (p, x, y, w, h) => {
  const { r, px } = p, R = random(x + 31 + y * 71);
  for (let j = 0; j < h; j++) for (let i = 0; i < w;) {
    const a = x + i, b = y + j, len = Math.min(w - i, 2 + Math.floor(R() * 5)), lie = noise(a / 44, b / 15) * .62 + noise(a / 9, b / 3.4) * .3 + R() * .1;
    r(a, b, len, 1, pick(['#7d88bd', '#8d99c9', '#9eabd6', '#b0bce1', '#c3cfec', '#d6e1f5', '#e8f1fc'], lie * 8.4 - .9));
    i += len;
  }
  for (let n = 0; n < w * h / 160; n++) { const a = x + R() * w, b = y + R() * h; r(a, b, 2, 1, '#6f79b288'); r(a, b - 1, 2, 1, '#eef6ff'); }
  for (let n = 0; n < w * h / 420; n++) px(x + R() * w, y + R() * h, '#ffffff');
};
/** Only what has come down, for ground that is drawn already. */
const litter = (colours: readonly string[], much: number): NonNullable<Dress['floor']> => (p, x, y, w, h) => {
  const R = random(x + 11 + y * 23);
  for (let n = 0; n < w * h * much / 100; n++) { const a = x + R() * w, b = y + R() * h; p.r(a, b + 1, 2, 1, '#2a183055'); p.r(a, b, 1 + R() * 2, 1, pick(colours, R() * colours.length)); }
};
/** Water standing on hard ground. */
const puddles: NonNullable<Dress['floor']> = (p, x, y, w, h) => {
  p.r(x, y, w, h, '#2c6480');
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i += 3) { const n = noise((x + i) / 15, (y + j) / 2.4); if (n > .5) p.r(x + i, y + j, 3, 1, n > .74 ? '#b4f4ea' : n > .62 ? '#5cb4c0' : '#3a829a'); }
};
/** Short grass with a worn way through it, and what flowers there. */
const grass: NonNullable<Dress['floor']> = (p, x, y, w, h, warm) => {
  const { r, px } = p, R = random(x + 91 + y * 17);
  const green = ['#3c7a55', '#4a8f58', '#5da45a', '#74b85c', '#8fca62', '#aedb6e'], sand = ['#a98560', '#bd976a', '#cfab78', '#ddbd88', '#e9cf9c', '#f3dfb2'];
  for (let j = 0; j < h; j++) for (let i = 0; i < w;) {
    const a = x + i, b = y + j, len = Math.min(w - i, 1 + Math.floor(R() * 4)), lie = noise(a / 40, b / 16) * .5 + noise(a / 7, b / 3) * .28 + R() * .22;
    const worn = warm ? Math.abs(b - 141 - noise(a / 26, 5) * 9 + 4) / 15 : Math.abs(b - (y < 160 ? 232 : 230) - noise(a / 26, 8) * 12 + 6) / 17, path = clamp(1.25 - worn + (noise(a / 5, b / 3) - .5) * .5);
    r(a, b, len, 1, pick(path > .5 ? sand : green, lie * 6.4 - .3));
    i += len;
  }
  for (let n = 0; n < w * h / 26; n++) { const a = x + R() * w, b = y + R() * h, k = noise(a / 40, b / 16); r(a, b, 1, 2, k > .5 ? '#b9e27a' : '#5fae60'); }
  for (let n = 0; n < w * h / 150; n++) { const a = x + R() * w, b = y + R() * h; if (noise(a / 19, b / 11) < .5) continue; px(a, b, pick(['#fff6d8', '#ffd95c', '#ff9fb0', '#d9b8ff'], R() * 4)); px(a, b + 1, '#3f7d4f'); }
};
/** Grass that nobody has walked on. */
const lawn: NonNullable<Dress['floor']> = (p, x, y, w, h) => {
  const R = random(x + 91 + y * 17), green = ['#3f8a56', '#54a05a', '#6cb65c', '#88cc64', '#a8e070'];
  for (let j = 0; j < h; j++) for (let i = 0; i < w;) { const len = 1 + Math.floor(R() * 4); p.r(x + i, y + j, Math.min(len, w - i), 1, pick(green, (noise((x + i) / 30, (y + j) / 12) * .55 + R() * .42) * 5.2)); i += len; }
  for (let n = 0; n < w * h / 90; n++) { const a = x + R() * w, b = y + R() * h; p.px(a, b, pick(['#fff6d8', '#ffd95c', '#ff9fb0', '#ffffff'], R() * 4)); p.px(a, b + 1, '#3f7d4f'); }
};
/** Pale boards laid over the shallows. */
const boards: NonNullable<Dress['floor']> = (p, x, y, w, h, warm) => {
  const { r, px } = p, R = random(x + 5 + y * 41), wood = warm ? ['#dc9c84', '#e8aa8c', '#f2b894', '#f8c49c', '#ffd2a8'] : ['#cc8a80', '#da9886', '#e6a68e', '#eeb296', '#f6c0a0'];
  r(x, y, w, h, wood[1]);
  for (let j = 0; j < h; j += 5) {
    const high = Math.min(5, h - j);
    for (let i = -Math.floor(R() * 30); i < w;) {
      const len = 26 + Math.floor(R() * 44), a = Math.max(0, i), b = Math.min(w, i + len - 1);
      if (b > a) {
        r(x + a, y + j, b - a, high, pick(wood, R() * 5)); r(x + a, y + j, b - a, 1, '#fbe3c680'); r(x + a, y + j + high - 1, b - a, 1, '#9c5a7080');
        for (let n = 0; n < (b - a) / 9; n++) r(x + a + R() * (b - a - 6), y + j + 1 + R() * 2, 2 + R() * 6, 1, R() < .5 ? '#f6dcc070' : '#b0707866');
        px(x + a + 1, y + j + 2, '#7c4664'); px(x + b - 2, y + j + 2, '#7c4664');
      }
      i += len;
    }
  }
};

const pine = [
  ['#141b3a', '#1c2d50', '#26466a', '#3f6c8c', '#a9c4e4', '#f1f8ff'], ['#151b3b', '#202a52', '#324072', '#56669a', '#b7c3ea', '#fbfdff'], ['#1a1a3c', '#2c2b58', '#474c85', '#7f8cc0', '#c4d2f0', '#ffffff'],
  ['#121733', '#182644', '#203b5c', '#2f5a7a', '#8fb0d4', '#e2eefb'], ['#191a3c', '#2b2d57', '#4a5085', '#8290c4', '#cbd8f4', '#ffffff'], ['#171b38', '#24304f', '#3b5272', '#6f8fb0', '#bfd6ee', '#ffffff'],
];

export const LANDS: Record<Country, Dress> = {
  /** Late autumn at dusk. The leaves are down all over the stones. */
  maple: {
    moon: {
      leaves: [['#24122c', '#4a1c34', '#7c2c3a', '#b0463a', '#da703e', '#f8a652', '#ffdc92'], ['#2a1230', '#5c1c3c', '#94303c', '#cc4a34', '#f07a34', '#ffb050', '#ffe49c'], ['#201430', '#3c2440', '#66384c', '#985250', '#c87a58', '#f0ac6c', '#ffdca0'], ['#26142e', '#54202e', '#8a342c', '#c4562c', '#ee8a34', '#ffbc58', '#ffe9a4']],
      tiles: [['#6e4c54', '#604350', '#7a565a', '#6a4a54'], ['#865c56', '#744f52', '#90665a', '#7c5654'], '#40283c'], channel: [[30, 18, 44], [124, 58, 62], [214, 120, 84]], grade: [1.04, .02, 0, 4, 0, .95, 0, 0, -.02, .02, .88, 0], turf: [litter(['#d2502e', '#f0823a', '#ffb94e', '#a93431'], 3), .52],
    },
    tones: [
      ['#1c1430', '#3a1d38', '#6b2a3a', '#963b38', '#c65a38', '#f39b4a'], ['#191430', '#2b1c3b', '#452843', '#5d374a', '#8a5048', '#cf8a52'], ['#2c1433', '#5c2138', '#93332f', '#cc5a2c', '#f0883a', '#ffcc6c'],
      ['#171330', '#231a39', '#382344', '#4d2e4a', '#6d3f4b', '#a5644c'], ['#271636', '#4a2440', '#7c3a48', '#ad5a50', '#d98a5c', '#ffd08e'], ['#25192f', '#4b3135', '#7d5434', '#b28236', '#dcae48', '#ffe184'],
    ],
    blooms: ['#a8432f', '#f08a3c', '#c98a2c', '#ffd766'],
    floor: stones(['#6d4b50', '#7a5452', '#875e55', '#946857', '#a17458', '#ae805b'], ['#4e3a4a', '#5a434d', '#684c50', '#755753', '#835f54', '#916a57'], '#2a1830', '#ffc98a', ['#d2502e', '#f0823a', '#ffb94e', '#a93431', '#e8a23e'], 2.6),
    wall: { stones: ['#4d3844', '#573f46', '#453142', '#63494c'], edge: '#80605a', coping: ['#a07a62', '#5f4348', '#e0a56a', '#73524c'] },
    water: { stream: ['#17253f', '#1d3650', '#254a5f', '#2f5f6b', '#3d7472', '#568874', '#7a9a76'], bay: [[26, 22, 52], [58, 74, 102], [236, 126, 74]], sparks: ['#ffc774b0', '#ff9548c8', '#ffe0a0c0', '#e8623f90'] },
    planks: ['#7c4a48', '#875349', '#744349', '#935b4b', '#9c644c'],
    roofs: [['#2c1a33', '#46273b', '#643741', '#7f4a44', '#9a5e47', '#b5754b', '#d2935a', '#ffce7c'], ['#2c1a33', '#46273b', '#643741', '#7f4a44', '#9a5e47', '#b5754b', '#d2935a', '#ffce7c'], ['#2c1a33', '#46273b', '#643741', '#7f4a44', '#9a5e47', '#b5754b', '#d2935a', '#ffce7c']],
    grade: [1.03, .02, 0, 3, .0, .97, .0, 0, -.02, .02, .9, 0], corners: .6, veil: .6, veilOf: '#2a1440',
  },
  /** Deep winter in the blue hour. The ground is the brightest thing there. */
  snow: {
    moon: {
      leaves: [['#1a2450', '#2c3f76', '#48649c', '#7492c0', '#a9c4e2', '#dcebf9', '#ffffff'], ['#1e2454', '#3a4480', '#6474ac', '#96a8d4', '#c6d6f0', '#eef5fd', '#ffffff'], ['#16264e', '#245078', '#3a80a0', '#62b0c4', '#9cdcdc', '#d6f6f0', '#ffffff'], ['#202654', '#40508a', '#7086bc', '#a2b6de', '#d0dff4', '#f2f8ff', '#ffffff']],
      tiles: [['#6c7cb0', '#6272a6', '#7888ba', '#7080b2'], ['#7a8abc', '#6e7eb2', '#8696c6', '#7c8cbe'], '#465488'], channel: [[22, 32, 80], [66, 112, 172], [150, 176, 222]], grade: [.95, 0, .02, 2, 0, 1.02, .02, 3, 0, .06, 1.02, 6], turf: [snowfield, .6],
    },
    tones: pine, blooms: ['#7f8cc4', '#e6effc', '#8fa6d4', '#ffffff'], floor: snowfield,
    wall: { stones: ['#4a5288', '#525b92', '#434a7d', '#5d689e'], edge: '#8a98cc', coping: ['#dde8fa', '#8593c8', '#ffffff', '#b2c0e4'] },
    water: { stream: ['#24386c', '#2f4b80', '#3d6294', '#5480ab', '#75a2c4', '#9cc3da', '#cbe5f0'], bay: [[28, 38, 86], [84, 124, 178], [196, 206, 238]], sparks: ['#dcecffb0', '#ffc88ab8', '#ffffffc0', '#a9c6f0a0'] },
    falls: { falling: ['#8fb8dc', '#a8cce8', '#7fa6d0', '#c4e0f2', '#b2d4ea'], lit: ['#f4fbff', '#d8ecf8', '#7d9fce'], still: true },
    planks: ['#8890bd', '#949dc8', '#7f87b4', '#a3add4', '#b0badd'],
    roofs: [['#2b3468', '#5b69a4', '#93a3d0', '#b9c7e8', '#d3dff4', '#e8f0fb', '#f6faff', '#ffffff'], ['#2b3468', '#5b69a4', '#93a3d0', '#b9c7e8', '#d3dff4', '#e8f0fb', '#f6faff', '#ffffff'], ['#2b3468', '#5b69a4', '#93a3d0', '#b9c7e8', '#d3dff4', '#e8f0fb', '#f6faff', '#ffffff']],
    grade: [.95, 0, .02, 2, 0, 1.02, .02, 3, 0, .06, 1.02, 6], corners: .4, shade: .45, veil: .6, veilOf: '#1a2468', lamps: .85, petals: null,
  },
  /** A wet summer night. Everything shines. */
  rain: {
    moon: {
      leaves: [['#0c1c38', '#123a54', '#186068', '#24887e', '#48b494', '#98e4b8', '#e2ffe0'], ['#0e1e40', '#1a3e66', '#28668a', '#3c92a8', '#66c0c0', '#a8ecdc', '#ecfff4'], ['#0a1a38', '#10405c', '#14707c', '#20a498', '#56d8b8', '#aefadc', '#f0fff4'], ['#102040', '#1e4664', '#30747e', '#4ca490', '#80d09c', '#c4f4bc', '#f6ffe0']],
      tiles: [['#33526e', '#2c4863', '#3a5b76', '#365670'], ['#3d5f78', '#34546e', '#446882', '#3e627c'], '#1a2e4e'], channel: [[10, 24, 54], [26, 112, 130], [70, 160, 168]], grade: [.84, .02, 0, -6, .02, 1.03, 0, 2, 0, .05, 1.0, 3], turf: [puddles, .3], pool: '#ffa860',
    },
    tones: [
      ['#0d1a33', '#10294a', '#134258', '#17605f', '#2b8a72', '#7fd0a0'], ['#0d1833', '#12264a', '#173a5c', '#1f5470', '#357e8c', '#83c6bf'], ['#0f1c38', '#133152', '#184d68', '#1f7078', '#36a08c', '#9ce8bd'],
      ['#0b162e', '#0e223f', '#123550', '#164b5b', '#236c69', '#4fa386'], ['#101c3a', '#1a3158', '#254d74', '#357490', '#56a6b0', '#b4efdc'], ['#0e1a30', '#17344a', '#22555a', '#377c66', '#61ab78', '#c1eca0'],
    ],
    blooms: ['#2b7f9a', '#7fe6e0', '#3f9f8e', '#c9ffe2'],
    floor: (p, x, y, w, h, warm) => {
      stones(['#2f4a66', '#35546f', '#3c5f78', '#446b81', '#4d778a', '#5b8794'], ['#243b59', '#2a4561', '#304f6a', '#385b73', '#40677c', '#4c7686'], '#0c1a34', '#9fe0e0', ['#6fd0c8'], .1)(p, x, y, w, h, warm);
      // Standing water keeps a piece of the sky.
      const R = random(x * 3 + y);
      for (let n = 0; n < w * h / 1500; n++) {
        const a = x + 8 + R() * (w - 16), b = y + 5 + R() * (h - 10), rx = 6 + R() * 13, ry = 2 + R() * 2.5;
        p.oval(a, b, rx, ry, '#1c3a5e'); p.oval(a, b + .5, rx - 1, ry - 1, '#4f9db0'); p.oval(a - rx * .2, b, rx * .5, Math.max(1, ry - 2), '#a5efe2');
      }
    },
    wall: { stones: ['#263c5a', '#2c4562', '#213450', '#36526e'], edge: '#53809a', coping: ['#5d8b9e', '#2c4a66', '#a8e4e0', '#3f6a82'] },
    water: { stream: ['#0f2e4e', '#144362', '#1a5c74', '#227883', '#33988f', '#58b99d', '#93dcb4'], bay: [[12, 26, 58], [30, 116, 134], [96, 196, 186]], sparks: ['#9ff0dca0', '#ffc67ab0', '#d5fff0b0', '#49b8b888'] },
    planks: ['#3b5368', '#435e72', '#344a60', '#4c6a7c', '#567686'],
    roofs: [['#0f1f3a', '#17335a', '#1f4a70', '#286484', '#368096', '#4c9da6', '#76c0b8', '#d2ffe8'], ['#0f1f3a', '#17335a', '#1f4a70', '#286484', '#368096', '#4c9da6', '#76c0b8', '#d2ffe8'], ['#0f1f3a', '#17335a', '#1f4a70', '#286484', '#368096', '#4c9da6', '#76c0b8', '#d2ffe8']],
    grade: [.86, .02, 0, -6, .02, 1.02, .0, 0, 0, .04, 1.0, 2], corners: .6, veil: .7, veilOf: '#0c2450', petals: null,
  },
  /** The middle of a spring morning, and the only one of them in daylight. */
  meadow: {
    moon: {
      leaves: [['#1f4a4a', '#2c6a50', '#3f8a55', '#62a95a', '#93cb63', '#d8f08a', '#fbffd0'], ['#7a3f68', '#b8587e', '#e2809a', '#f7a9b2', '#ffd0cc', '#fff0e6', '#ffffff'], ['#1d5058', '#28766c', '#3c9e7c', '#64c48c', '#9ce4a4', '#d8fbc8', '#ffffff'], ['#4a5a3a', '#7a8a44', '#a8b654', '#d4d468', '#f2ea8a', '#ffffc8', '#ffffff']],
      tiles: [['#b4b2a8', '#a8a69e', '#c0beb0', '#b0aea4'], ['#c4beac', '#b8b2a2', '#d0cab6', '#c0baa8'], '#8c8a88'], channel: [[44, 120, 156], [96, 196, 206], [196, 232, 216]], grade: [.98, .04, .02, 8, 0, 1.03, 0, 6, 0, 0, .94, 2], turf: [lawn, .56], pool: '#ffe9a8',
    },
    tones: [
      ['#1f4a4a', '#2c6a50', '#3f8a55', '#62a95a', '#93cb63', '#d8f08a'], ['#2f4a5a', '#4a7a62', '#79a86a', '#b0cf78', '#dbe894', '#fbffc4'], ['#7a3f68', '#b8587e', '#e2809a', '#f7a9b2', '#ffd0cc', '#fff0e6'],
      ['#1d4550', '#266052', '#357c55', '#52995a', '#7cb962', '#bfe07a'], ['#8a5a8a', '#c286a4', '#eab0ba', '#fbd0cc', '#ffe9dc', '#ffffff'], ['#4a5a3a', '#7a8a44', '#a8b654', '#d4d468', '#f2ea8a', '#ffffc8'],
    ],
    blooms: ['#e0668a', '#ffb3c0', '#f0a830', '#fff08a'], floor: grass,
    wall: { stones: ['#8f8a86', '#9b958c', '#837f80', '#aaa396'], edge: '#cfc8b0', coping: ['#9cc466', '#6f9a58', '#c8e680', '#84b05c'] },
    water: { stream: ['#2c7fa0', '#3595ac', '#44acb6', '#5cc2be', '#7ed4c6', '#a6e4d0', '#d4f4e0'], bay: [[46, 122, 160], [110, 206, 206], [240, 246, 220]], sparks: ['#ffffffb0', '#fff3c4a8', '#eafff0c0', '#bff0e890'] },
    falls: { falling: ['#7fd0e0', '#94dce6', '#6cc0d8', '#b4eaee', '#a2e0e8'], lit: ['#ffffff', '#dffaf6', '#58aece'] },
    planks: ['#c49468', '#cfa074', '#b98a62', '#daae82', '#e3bb90'],
    roofs: [['#5a2f3c', '#8a4440', '#b85e48', '#d67a54', '#e89866', '#f4b27c', '#fccb98', '#fff0cc'], ['#3a4a6a', '#4f6e8c', '#6a92aa', '#88b2c0', '#a6cbd0', '#c2dfdc', '#ddf0e8', '#ffffff'], ['#5a2f3c', '#8a4440', '#b85e48', '#d67a54', '#e89866', '#f4b27c', '#fccb98', '#fff0cc']],
    grade: [.96, .04, .02, 2, .0, 1.03, .0, 2, 0, .0, .93, 0], corners: 0, shade: .4, veil: 0, lamps: .3, petals: ['#ffd0d8', '#ffffff'], pool: '#ffe9a8',
  },
  /** A warm night at a fair, all paper lanterns and wisteria. */
  lantern: {
    moon: {
      leaves: [['#1d0f38', '#38185c', '#5c267e', '#883a9c', '#bc5cb8', '#f2a2d8', '#ffe0f4'], ['#2c0f3e', '#5a1a5c', '#8f2a74', '#c84488', '#f0709c', '#ffbcc0', '#fff0e8'], ['#1b1040', '#342064', '#54348c', '#7e54b4', '#ae82d8', '#deb8f8', '#fbe8ff'], ['#2a0f3c', '#5c1c54', '#9c2e68', '#d84c7c', '#ff8090', '#ffbca8', '#fff0d0']],
      tiles: [['#5c3f80', '#523876', '#66488a', '#5e4284'], ['#6e4688', '#623e7e', '#7a5092', '#6c488a'], '#34205c'], channel: [[26, 16, 68], [96, 54, 156], [186, 92, 170]], grade: [1.0, 0, .03, 2, 0, .9, .02, -2, .03, 0, 1.06, 6], turf: [litter(['#ff8ac0', '#ffc4e0', '#c478e8'], 1.4), .5], pool: '#ff5aa0',
    },
    tones: [
      ['#1d0f38', '#34175a', '#552379', '#7f3597', '#b558b4', '#f4a4d8'], ['#1b1038', '#2f1b58', '#4b2b7a', '#6d43a0', '#9d6cc8', '#dcb4f4'], ['#2c0f3e', '#5a1a5c', '#8f2a74', '#c84488', '#f0709c', '#ffbcc0'],
      ['#170d30', '#28134a', '#3f1c62', '#5c2a7a', '#843f92', '#bf6fb4'], ['#25113f', '#4a2068', '#7a3890', '#b05cb4', '#e08cd0', '#ffd0ee'], ['#20123a', '#3c2360', '#62408a', '#9068b4', '#c49adc', '#f8dcff'],
    ],
    blooms: ['#c43c8c', '#ff8ac0', '#8a5ce0', '#dcc0ff'],
    floor: stones(['#5a3a78', '#643f80', '#704689', '#7d4e90', '#8b5897', '#9a659e'], ['#432d68', '#4c3270', '#563878', '#624080', '#6f4988', '#7d5490'], '#1a0d34', '#f8a8e0', ['#ff8ac0', '#ffc4e0', '#c478e8', '#ffd890'], 1.2),
    wall: { stones: ['#432a66', '#4b2f6e', '#3a245c', '#573a7a'], edge: '#8458a0', coping: ['#9a5ea8', '#54347a', '#f8a0d4', '#6e4490'] },
    water: { stream: ['#1d1650', '#291f6a', '#3a2c86', '#5240a2', '#745cbc', '#9c80d2', '#ccb0e8'], bay: [[24, 16, 66], [92, 52, 152], [246, 96, 160]], sparks: ['#ff9cd0b8', '#ffc078c0', '#ffd8f0c0', '#a878ff90'] },
    falls: { falling: ['#5a4ab4', '#6a58c4', '#4c3ea4', '#8a78d8', '#7a66cc'], lit: ['#ffe4fa', '#c8a8f0', '#3c3090'] },
    planks: ['#6c3a70', '#784278', '#62336a', '#864c80', '#925688'],
    roofs: [['#2a1244', '#4c1c60', '#74287a', '#9c3a88', '#c25092', '#e06ea0', '#f69ab4', '#ffdcc8'], ['#1e1448', '#30246c', '#483a90', '#6454ae', '#8474c8', '#a898de', '#ccc0f0', '#ffe4f8'], ['#2a1244', '#4c1c60', '#74287a', '#9c3a88', '#c25092', '#e06ea0', '#f69ab4', '#ffdcc8']],
    grade: [.99, 0, .03, 0, 0, .9, .02, -2, .03, 0, 1.06, 6], pool: '#ff5aa0', corners: .6, veil: .7, veilOf: '#2a1258', petals: ['#ff9ad8', '#d0a0ff'],
  },
  /** First light on the salt marsh, with the mist still down. */
  dawn: {
    moon: {
      leaves: [['#6a4068', '#944e6c', '#bc6a70', '#dc9076', '#f4bc80', '#ffe4a0', '#fffbe0'], ['#7c4870', '#ac5e78', '#d47c80', '#f0a084', '#ffc894', '#ffecb8', '#ffffff'], ['#7a5468', '#a87a64', '#d4a464', '#f0c86c', '#ffe48c', '#fff8bc', '#ffffff'], ['#96406c', '#cc5a78', '#f07c82', '#ffa68c', '#ffcca0', '#fff0cc', '#ffffff']],
      tiles: [['#d4a49c', '#c89890', '#deb0a4', '#d0a098'], ['#e2b2a0', '#d6a698', '#ecbeaa', '#deac9e'], '#a8747c'], channel: [[148, 104, 156], [226, 152, 164], [255, 212, 164]], grade: [.98, .03, 0, 12, 0, .98, 0, 8, 0, 0, .95, 9], pool: '#ffc890',
    },
    tones: [
      ['#6a4068', '#944e6c', '#bc6a70', '#dc9076', '#f4bc80', '#ffe4a0'], ['#7c4870', '#ac5e78', '#d47c80', '#f0a084', '#ffc894', '#ffecb8'], ['#96406c', '#cc5a78', '#f07c82', '#ffa68c', '#ffcca0', '#fff0cc'],
      ['#5e3c64', '#80506c', '#a46872', '#c88876', '#e4b080', '#fcd89c'], ['#8a4c7a', '#c06c8c', '#ea9098', '#ffb8a4', '#ffdcb8', '#fff6dc'], ['#7a5468', '#a87a64', '#d4a464', '#f0c86c', '#ffe48c', '#fff8bc'],
    ],
    blooms: ['#e8607c', '#ffb0a8', '#e8a040', '#fff0a0'], floor: boards,
    wall: { stones: ['#9c6478', '#a86e7c', '#8e5a74', '#ba7e82'], edge: '#e8a898', coping: ['#ffd0a4', '#b0707c', '#fff4cc', '#d89488'] },
    water: { stream: ['#a87aa4', '#c48aa8', '#dc9ea8', '#f0b6a8', '#ffcea8', '#ffe2b0', '#fff4cc'], bay: [[150, 104, 158], [240, 158, 162], [255, 222, 152]], sparks: ['#fff4d0c8', '#ffd090c0', '#ffffffc0', '#f094a0a0'] },
    falls: { falling: ['#e4a8b8', '#ecb6bc', '#d89ab4', '#f8ccc4', '#f0c0c0'], lit: ['#fffaf0', '#ffe4d4', '#c088ac'] },
    planks: ['#d08c80', '#dc9884', '#c4807a', '#e8a88c', '#f2b898'],
    roofs: [['#6a3c64', '#944e6c', '#bc6a70', '#d88874', '#eca87c', '#fcc88c', '#ffe2a4', '#fff8d4'], ['#6a3c64', '#944e6c', '#bc6a70', '#d88874', '#eca87c', '#fcc88c', '#ffe2a4', '#fff8d4'], ['#6a3c64', '#944e6c', '#bc6a70', '#d88874', '#eca87c', '#fcc88c', '#ffe2a4', '#fff8d4']],
    grade: [.94, .03, 0, 9, .0, .98, .0, 5, .0, .0, .96, 7], corners: 0, shade: .3, veil: .12, veilOf: '#7a3a70', lamps: .45, petals: ['#fff2c8', '#ffd0b0'], pool: '#ffc890',
  },
};

const dresses = new Map<string, Dress>();
/** Everything a place changes about how its picture is drawn. */
export function dressOf(place?: Place): Dress | null {
  if (!place) return null;
  const key = keyOf(place);
  let it = dresses.get(key);
  if (!it) dresses.set(key, it = { ...LANDS[place.country], key, country: place.country, near: place.near !== undefined, looks: (id) => personIn(place, id) });
  return it;
}

/** Lit paper, hung on a line. */
export function paperLantern(p: Pen, x: number, y: number, size: number, colour: readonly [string, string, string], amount = .5): void {
  const { r, oval } = p;
  r(x, y - size - 3, 1, 3, '#2a1530');
  oval(x, y, size * .82, size, '#2a1436'); oval(x, y, size * .82 - 1, size - 1, colour[0]); oval(x, y, size * .5, size - 1, colour[1]); oval(x, y + size * .1, Math.max(1, size * .24), size * .6, colour[2]);
  r(x - size * .4, y - size - 1, size * .8 + 1, 2, '#3a1c40'); r(x - size * .4, y + size, size * .8 + 1, 1, '#3a1c40'); r(x, y + size + 1, 1, 2, colour[0]);
  light(p, x, y, size * 3.4, size * 3.2, colour[0], amount);
}
export { lattice };
