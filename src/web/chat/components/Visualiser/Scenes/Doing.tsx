/** What someone is doing: the drawing in the bubble over them, small, and a line on it. */

import { type JSX, useLayoutEffect, useRef } from 'react';
import type { Activity } from '@/utils/work-activity';
import { miniature } from '../Crew/miniatures';
import type { Pen } from '../Quayside/surface';
import { ACTIVITY_WORDS } from './activity';

/** Room for the largest of them and its outline. */
const SIZE = 15;

function Miniature({ activity }: { activity: Activity }): JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const ink = canvas.current?.getContext('2d');
    if (!ink) return;
    ink.setTransform(1, 0, 0, 1, 0, 0);
    ink.clearRect(0, 0, SIZE, SIZE);
    ink.translate((SIZE - 1) / 2, (SIZE - 1) / 2);
    const r = (x: number, y: number, w: number, h: number, colour: string): void => { ink.fillStyle = colour; ink.fillRect(x, y, w, h); };
    miniature({ r, px: (x: number, y: number, colour: string) => r(x, y, 1, 1, colour) } as Pen, activity, 'full');
  }, [activity]);
  return <canvas ref={canvas} width={SIZE} height={SIZE} aria-hidden />;
}

/** Says no more than the activity's name does, and was written up to two minutes ago: "Investigating", "Starting up". Somebody with an activity has started. */
const SAYS_NO_MORE = /^\S+$|^(?:starting|beginning|getting (?:started|ready|going))\b/i;

/**
 * What they are doing, in one line: the worker's own where it says what the
 * work is on, and otherwise the activity's name. Never both. The name is of
 * their last few steps and the line is of the task, so that somebody reading a
 * file to check a page would be "Researching" and "Checking the page". The
 * drawing beside it is the activity's either way.
 */
export const doingWords = (activity: Activity, line: string | null): string => (line && !SAYS_NO_MORE.test(line.trim()) ? line : ACTIVITY_WORDS[activity]);

export function Doing({ activity, line }: { activity: Activity; line: string | null }): JSX.Element {
  return (
    <span className="scene-doing" data-activity={activity}>
      <Miniature activity={activity} />
      <span>{doingWords(activity, line)}</span>
    </span>
  );
}
