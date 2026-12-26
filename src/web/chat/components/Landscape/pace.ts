/** When a moving picture is drawn again: in step with the screen, up to sixty times a second. */

const FRAME_MS = 1000 / 60;
/** How much of the time drawing may take. Past this a slow picture now and then misses its turn, and an even thirty a second looks better than an uneven sixty. */
const SHARE = 0.6;
/** Twelve a second, which the scenes were first drawn at. However slow the device, it isn't asked for fewer. */
const SLOWEST = 5;
/** Each picture takes the turn nearest to when it is due. Turns come 15ms apart in WebKit, and 13ms apart on a screen of 75Hz. */
const EARLY_MS = 4;
/** Any nearer than this is on time, so that a screen a hair off sixty never has to skip a turn to make up for it. */
const ON_TIME_MS = 1;
/** Any later than this, and a turn was missed. It isn't made up for, which would only bring the next picture too soon. */
const MISSED_MS = 12;
/** How many pictures it goes by. The one in the middle counts, so a single slow one changes nothing. */
const SAMPLE = 24;

export interface Pace {
  /** Has the next picture drawn when it is due. */
  next: (draw: () => void) => void;
  stop: () => void;
}

export function createPace(): Pace {
  let request: number | null = null;
  /** When the next picture is due. */
  let dueAt = -Infinity;
  /** How many sixtieths of a second there are from one picture to the next. */
  let every = 1;
  let costs: number[] = [];

  function note(cost: number): void {
    costs.push(cost);
    if (costs.length < SAMPLE) return;
    const wants = costs.sort((a, b) => a - b)[SAMPLE / 2] / (FRAME_MS * SHARE);
    costs = [];
    // It takes some room to spare to go faster again, so that it doesn't swing between two paces.
    if (wants > every || wants < (every - 1) * 0.8) every = Math.min(SLOWEST, Math.max(1, Math.ceil(wants)));
  }

  return {
    next(draw) {
      // By the screen's own time rather than when this gets to run, so that being kept waiting once doesn't cost a turn.
      const take = (turn: number): void => {
        if (turn < dueAt - EARLY_MS) {
          request = requestAnimationFrame(take);
          return;
        }
        request = null;
        // Counted from when this one was due, so that a faster screen comes to sixty a second as well.
        const off = turn - dueAt;
        dueAt = (Math.abs(off) < ON_TIME_MS || off > MISSED_MS ? turn : dueAt) + every * FRAME_MS;
        const from = performance.now();
        draw();
        note(performance.now() - from);
      };
      request = requestAnimationFrame(take);
    },
    stop() {
      if (request !== null) cancelAnimationFrame(request);
      request = null;
    },
  };
}
