import type { Station } from '../Jobs/station';
import type { Bringing, Handwork, Member, News } from '../Together/company';
import type { Place } from '@/utils/project-places';
import type { Land } from '../Elsewhere/kept-lands';

/** Where a conversation can be shown as a picture. */
export type World = 'harbour' | 'moon' | 'rome';
/** Which of its drawings: the world, laid out for a phone or a wider page. */
export interface Setting { world: World; phone: boolean; place?: Place }
export type Crop = readonly [x: number, y: number, w: number, h: number];
/** What to draw. */
export interface View extends Setting {
  people: Member[];
  /** Whose card is open. */
  marked?: number;
  /** What its jobs run on. Nobody's own corner has one. */
  machine?: Station;
  /** The project's jobs are moving, so the mill turns, or the receiver listens. */
  running: boolean;
  /** Somebody has been sent out at some time, so the shuttle is on its pad for someone who asked for less motion. For everybody else it is there only while it brings or fetches somebody. */
  landed: boolean;
  /** What has passed between them while this was watched, oldest first, and how many reports have not been seen to. */
  news: News[];
  owed: number;
  /** The last thing each of them did while this was watched that shows in their hands. */
  handwork: Handwork[];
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
  /** A picture of a place with nobody in it, to have ready. `parked` is whether the shuttle is on its pad there. */
  | { type: 'still'; setting: Setting; parked: boolean }
  /** What the painter that works ahead has painted of the lands, to keep. */
  | { type: 'lands'; lands: Land[] }
  | { type: 'rest' };
/** Where someone is drawn, in the picture's own pixels, and whether that is on the way somewhere. Some still have a bubble over them then, as on a visit to somebody. */
export interface Whereabouts { who: number; x: number; y: number; walking: boolean; bubble?: boolean }
/** `drawn` answers a request, whose number is `asked`. `moved` comes with each picture that somebody walking has moved in. */
export type FromPainter =
  | { type: 'drawn'; setting: Setting; asked: number; at: Whereabouts[] }
  /** That picture has since reached the screen, which the word of it can be ahead of. `sky` is the colour along its top. */
  | { type: 'up'; setting: Setting; asked: number; sky: string }
  | { type: 'moved'; asked: number; at: Whereabouts[] }
  | { type: 'still'; setting: Setting; picture: ImageBitmap }
  /** Follows each still, with what it has painted of the lands since the last. */
  | { type: 'lands'; lands: Land[] }
  /** Everything it had painted has gone, so it stops. The page starts another. */
  | { type: 'gone' }
