import type { Station } from '../Jobs/station';
import type { Bringing, Member, News } from '../Together/company';
import type { Place } from '@/utils/project-places';

/** Where a conversation can be shown as a picture. */
export type World = 'harbour' | 'moon';
/** Which of its drawings: the world, laid out for a phone or a wider page. */
export interface Setting { world: World; phone: boolean; place?: Place }
export type Crop = readonly [x: number, y: number, w: number, h: number];
/** What to draw. */
export interface View extends Setting {
  people: Member[];
  /** What its jobs run on. Nobody's own corner has one. */
  machine?: Station;
  /** The project's jobs are moving, so the mill turns, or the receiver listens. */
  running: boolean;
  /** Somebody has been sent out at some time, so the shuttle is on its pad. */
  landed: boolean;
  /** What has passed between them while this was watched, oldest first, and how many reports have not been seen to. */
  news: News[];
  owed: number;
  /** What whoever the conversation is with keeps on the stump or the table, or the lantern a new project has there. */
  keeps?: Bringing['what'];
  /** Something of that which has just come. It is brought in once, however often this says so. */
  brings?: Bringing;
  /** The part of the picture in sight, in the canvas's own pixels. The rest keeps what was last drawn there. */
  crop: Crop;
}
export type ToPainter =
  | { type: 'hang'; canvas: OffscreenCanvas }
  /** Paints what this setting needs, so that its first view is quick. */
  | { type: 'prepare'; setting: Setting }
  /**
   * Draws this now, and goes on moving while `awake`. `still` is for someone
   * who asked for less motion. `fresh` is the first view of a visit: everyone
   * is where they are, with nothing to say how they got there.
   */
  | { type: 'show'; view: View; awake: boolean; still: boolean; fresh: boolean; asked: number }
  /** A picture of a place with nobody in it, to have ready. */
  | { type: 'still'; setting: Setting }
  | { type: 'rest' };
/** Where someone is drawn, in the picture's own pixels, and whether that is on the way somewhere. */
export interface Whereabouts { who: number; x: number; y: number; walking: boolean }
/** `drawn` answers a request, whose number is `asked`. `moved` comes with each picture that somebody walking has moved in. */
export type FromPainter =
  | { type: 'drawn'; setting: Setting; asked: number; at: Whereabouts[] }
  | { type: 'moved'; asked: number; at: Whereabouts[] }
  | { type: 'still'; setting: Setting; picture: ImageBitmap }
