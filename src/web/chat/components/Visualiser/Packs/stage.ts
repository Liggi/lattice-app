/**
 * Puts a world of its own together: its ground, then its things and the people
 * in the order they stand, then the light over all of them, so that whoever
 * walks out of the shade is lit as the ground there is.
 */
import type { Ride } from '../Arrivals/ride';
import { hullAt, plankAt, underway } from '../Arrivals/ride';
import { STILL, type Layout, type Part } from '../Crew/actors';
import { paintCast, paintThoughts, type Lying, type PaintRide, type Scenery } from '../Crew/cast';
import { pointer } from '../Crew/thoughts';
import { wear } from '../Elsewhere/dress';
import { returnTicket } from '../Jobs/paint';
import { deliveredAt } from '../Jobs/return';
import { lattice, light, studio, type Pen, type Studio } from '../Quayside/paint';
import type { Stage } from '../Scenes/stage';
import { createAside } from './clear';
import { artOf, penOf, type Art } from './art';
import type { PackMap, PackWorld } from './pack';
import { looksOf, type Looks } from './looks';

interface Kit { s: Studio; over: Studio; art: Art; back: Pen; ground: Uint32Array; frame: ImageData; wet: Uint32Array; water: Uint8Array; looks: Looks; scenery: Scenery }
const kits = new Map<string, Kit>();

function kitFor(world: PackWorld, map: PackMap, phone: boolean): Kit {
  const key = `${world} ${phone}`;
  let kit = kits.get(key);
  if (kit) return kit;
  const art = artOf(world, phone), s = studio(phone), over = studio(phone), { w, h } = s.p, back = studio(phone).p, looks = looksOf(world);
  back.g.resetTransform();
  back.g.drawImage(art.back, 0, 0);
  // Under the reply box the ground goes on as it ends.
  for (let y = art.back.height; y < h; y++) back.g.drawImage(art.back, 0, art.back.height - 1, w, 1, 0, y, w, 1);
  const image = back.g.getImageData(0, 0, w, h), ground = new Uint32Array(image.data.buffer), water = new Uint8Array(w * h);
  if (art.water) {
    const { data } = penOf(art.water).g.getImageData(0, 0, art.water.width, art.water.height);
    for (let i = 0; i < data.length / 4; i++) if (data[i * 4 + 3] > 127 && data[i * 4] > 127) water[i] = 1;
  }
  const things = map.props.flatMap(({ name, x, y, base }) => {
    const picture = art.props.get(name);
    return picture ? [{ y: base, draw: (p: Pen) => p.g.drawImage(picture, x, y) }] : [];
  });
  kits.set(key, kit = {
    s, over, art, back, ground, water, looks, frame: new ImageData(w, h), wet: Uint32Array.from(ground.keys()).filter((i) => water[i]),
    scenery: { things, fittings: looks.fittings, machine: looks.machine },
  });
  return kit;
}

const STRETCH = 48;
/** The water's own rows slide a pixel or two each way, as the harbour's do. */
function waver({ s, ground, water, wet, frame }: Kit, sec: number): void {
  const { w, h } = s.p, into = new Uint32Array(frame.data.buffer), stretches = Math.ceil(w / STRETCH), slide = new Int8Array(stretches * h);
  into.set(ground);
  for (let y = 0; y < h; y++) for (let k = 0; k < stretches; k++) slide[y * stretches + k] = Math.round(Math.sin(sec * 1.8 + y * 0.78 + k * 2.1) + 0.6 * Math.sin(sec * 2.9 + y * 0.37 + k * 1.3));
  for (const i of wet) {
    const x = i % w, y = (i - x) / w, from = i + slide[y * stretches + Math.floor(x / STRETCH)];
    if (water[from]) into[i] = ground[from];
  }
}
function glimmer({ s, wet }: Kit, sec: number): void {
  const { p, padX, padY } = s;
  for (let i = 0; i < wet.length / 260; i++) {
    const lasts = 1.6 + lattice(i, 11) * 2.2, u = sec / lasts + lattice(i, 12), n = Math.floor(u), t = u - n, at = wet[Math.floor(lattice(i * 3 + 1, n) * wet.length)];
    p.g.globalAlpha = Math.sin(t * Math.PI) * 0.55;
    p.r(at % p.w - padX + (t - 0.5) * 7, Math.floor(at / p.w) - padY, 2 + lattice(i, 13) * 6, 1, '#fff3d0');
  }
  p.g.globalAlpha = 1;
}

/** Whatever brings people, with them between its far side and its near one. */
function vehicle({ looks }: Kit, ride: Ride, sec: number): PaintRide {
  return (p, riders) => {
    const at = hullAt(ride, sec);
    if (at) looks.ride(p, at, { sec, speed: underway(ride, sec), plank: plankAt(ride, sec), riders });
  };
}

export function setPack(world: PackWorld, layout: Layout): Stage {
  const map = layout.map!, { phone } = layout, kit = kitFor(world, map, phone), { s, over, art, looks, scenery } = kit, { p, padX, padY } = s, { g, w, h } = p, { dress } = looks, aside = createAside();
  return {
    size: { width: w, height: h }, layout,
    canMove: () => true, makeMovable: () => false,
    draw(target, parts, sec, _sight, _screens, lying: Lying, ride) {
      const t = sec ?? STILL;
      if (sec === null || !kit.wet.length) g.drawImage(kit.back.canvas, -padX, -padY);
      else { waver(kit, sec); g.putImageData(kit.frame, 0, 0); glimmer(kit, sec); }
      wear(dress, () => {
        looks.under?.(p, map, t);
        paintCast(p, layout, parts, t, undefined, lying, ride && vehicle(kit, ride, t), false, scenery);
      });
      if (art.front) g.drawImage(art.front, -padX, -padY);
      wear(dress, () => looks.above?.(p, map, t));
      if (art.light) { g.globalCompositeOperation = 'multiply'; g.drawImage(art.light, -padX, -padY); g.globalCompositeOperation = 'source-over'; }
      if (art.glow) { g.globalCompositeOperation = 'lighter'; g.drawImage(art.glow, -padX, -padY); g.globalCompositeOperation = 'source-over'; }
      map.lights.forEach(([x, y, radius, strength, colour = '#ff9440'], i) => light(p, x, y, radius, radius, colour, strength * (0.85 + 0.1 * Math.sin(t * 4.1 + i * 2) + 0.07 * Math.sin(t * 6.7 - i))));
      const o = over.p;
      o.g.clearRect(-padX, -padY, w, h);
      wear(dress, () => thoughts(o, layout, aside(parts, phone ? 228 : 552, sec === null), lying, t));
      target.drawImage(p.canvas, 0, 0);
      target.drawImage(o.canvas, 0, 0);
    },
  };
}
function thoughts(o: Pen, layout: Layout, parts: readonly Part[], lying: Lying, t: number): void {
  const recipient = deliveredAt(lying.machine, t);
  paintThoughts(o, layout, recipient === undefined ? parts : parts.filter((a) => a.id !== recipient || a.bearing === 'asking' || a.unheard));
  if (lying.machine?.result) returnTicket(o, lying.machine, false, t, parts);
  for (const a of parts) if (a.marked) pointer(o, a, layout);
}
