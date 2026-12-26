/** The kind of work someone is on, as in the bubble over them: its drawing, small, and its name in the drawing's colour. */

import { type JSX, useLayoutEffect, useRef } from 'react';
import type { Activity } from '@/utils/work-activity';
import { miniature } from '../Crew/miniatures';
import type { Pen } from '../Quayside/surface';
import { ACTIVITY_WORDS } from './activity';

/** Each from its own drawing: the red cover, the pencil, what is in the flask, the lens, the brass and the chains. All read on the card. */
const COLOURS: Record<Activity, string> = { read: '#ff9475', make: '#ffac57', check: '#81ffce', look: '#4db4f7', direct: '#ffda84', weigh: '#b8cce6' };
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

/** The activity's name, then the worker's own line on it. A line that opens with the name already says both. */
export function doingWords(activity: Activity, line: string | null): string[] {
  const name = ACTIVITY_WORDS[activity];
  return !line ? [name] : line.toLowerCase().startsWith(`${name.toLowerCase()} `) ? [line] : [name, line];
}

export function Doing({ activity, line }: { activity: Activity; line: string | null }): JSX.Element {
  const [first, second] = doingWords(activity, line), { length } = ACTIVITY_WORDS[activity];
  return (
    <>
      <span className="scene-doing" data-activity={activity}>
        <Miniature activity={activity} />
        <span><b style={{ color: COLOURS[activity] }}>{first.slice(0, length)}</b>{first.slice(length)}</span>
      </span>
      {second && <span>{second}</span>}
    </>
  );
}
