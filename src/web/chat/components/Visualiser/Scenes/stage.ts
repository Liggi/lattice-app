/** Draws either world with the same company in it. */

import { paintBoat } from '../Arrivals/boat';
import type { Ride } from '../Arrivals/ride';
import { makeShuttleFly, paintShuttle } from '../Arrivals/shuttle';
import { STILL, type Layout, type Part } from '../Crew/actors';
import { returnTicket } from '../Jobs/paint';
import { deliveredAt } from '../Jobs/return';
import { engaged } from '../Jobs/station';
import { paintCast, paintThoughts, type Lying, type Screen } from '../Crew/cast';
import { pointer } from '../Crew/thoughts';
import { stations as portStations } from '../Orbit/places';
import { canPortMove, makePortMovable, paintPort, portFor } from '../Orbit/spaceport';
import { stations as quayStations } from '../Quayside/places';
import { canMove, hangHarbour, makeMovable, paintHarbour, steps, type Hung } from '../Quayside/stage';
import { studio, type Studio } from '../Quayside/paint';
import { farOff } from '../Quayside/quay';
import { wear } from '../Elsewhere/dress';
import { dressOf } from '../Elsewhere/lands';
import { nearStations } from '../Elsewhere/nook';
import { isPack, mapOf } from '../Packs/pack';
import { setPack } from '../Packs/stage';
import type { Crop, Setting, View } from './scene';

const layoutOf = ({ world, phone, place }: Setting): Layout => ({ moon: world === 'moon', phone, map: mapOf(world, phone), stations: mapOf(world, phone)?.spots ?? (place?.near ? nearStations(phone, place.near) : (world === 'moon' ? portStations : quayStations)(phone)) });

/** The bubbles, over everything the light of either world has touched. */
const glass = new Map<boolean, Studio>();
function glassFor(phone: boolean): Studio {
  let s = glass.get(phone);
  if (!s) glass.set(phone, s = studio(phone));
  return s;
}

/** What a setting needs, in the order it is needed: the first picture takes one step, and moving may take more. A step that says so has to be taken again. */
export const prepareSteps = ({ world, phone, place }: Setting): (() => boolean | void)[] => isPack(world) ? [] : world === 'moon' ? [() => { portFor(phone, false, place); }] : steps(phone, false, place);

/** The rest of what a land's places have in common, beyond what a still picture of one takes: where its water is. */
export const finishLand = ({ world, phone, place }: Setting): void => { if (world !== 'moon' && !isPack(world)) wear(dressOf(place), () => farOff(phone, true, place)); };

export interface Stage {
  size: { width: number; height: number };
  layout: Layout;
  /** Whether it can move yet, and the next part of what to do first if it can't, which says whether there may be more: the first picture doesn't wait for that. */
  canMove: () => boolean;
  makeMovable: () => boolean;
  /** `sec` is null for a picture that stays still. The first picture is the whole one, whatever is in sight. `lying` is what people have put down. `screens` are for when somebody is walking, and `ride` for when somebody is being brought or fetched. `parked` is for a still picture with the shuttle on its pad, which `ride` has there by itself. */
  draw: (target: OffscreenCanvasRenderingContext2D, parts: readonly Part[], sec: number | null, sight: Crop, screens: readonly Screen[] | undefined, lying: Lying, ride?: Ride, parked?: boolean) => void;
}

export function setStage(set: Omit<View, 'people' | 'crop' | 'landed' | 'news' | 'owed' | 'handwork' | 'machine' | 'keeps' | 'brings' | 'marked'>): Stage {
  const { world, phone, running, place } = set;
  if (isPack(world)) return setPack(world, layoutOf(set));
  const layout = layoutOf(set);
  const over = glassFor(phone);
  const { w, h } = over.p;
  const whole: Crop = [0, 0, w, h];
  let hung: Hung | null = null;
  return {
    size: { width: w, height: h },
    layout,
    canMove: () => (world === 'moon' ? canPortMove(phone, place) : canMove(phone, place)),
    makeMovable: () => {
      if (world !== 'moon') return makeMovable(phone, place);
      if (makePortMovable(phone, place)) return true;
      if (!place?.near) wear(dressOf(place), () => makeShuttleFly(layout));
      return false;
    },
    draw(target, parts, sec, sight, screens, lying, ride, parked) {
      const t = sec ?? STILL;
      const turning = running && (!lying.machine || engaged(lying.machine, sec ?? 0));
      const people = (s: Studio): void => paintCast(s.p, layout, parts, t, screens, lying, ride && ((p, riders) => (ride.moon ? paintShuttle(p, layout, ride, t, riders) : paintBoat(p, ride, t, riders))), parked);
      // The Moon's light is already in what stands still, so drawing all of it costs little.
      const crop = world === 'moon' || !hung ? whole : sight;
      if (world === 'moon') paintPort(phone, turning, target, t, people, parked, place);
      else {
        if (!hung || hung.milling !== turning || hung.crop.some((n, i) => n !== crop[i])) hung = hangHarbour(phone, turning, crop, place);
        paintHarbour(hung, target, sec, people);
      }
      over.p.g.clearRect(-over.padX, -over.padY, w, h);
      wear(dressOf(place), () => {
        // What they were at makes way for the result that lands over them.
        const recipient = deliveredAt(lying.machine, t);
        paintThoughts(over.p, layout, recipient === undefined ? parts : parts.filter(a => a.id !== recipient || a.bearing === 'asking' || a.unheard));
        if (lying.machine?.result) returnTicket(over.p, lying.machine, layout.moon, t, parts);
        for (const a of parts) if (a.marked) pointer(over.p, a, layout);
      });
      // Only over what was just drawn: the glass is see-through, and would thicken anywhere else.
      target.drawImage(over.p.canvas, ...crop, ...crop);
    },
  };
}
