import { type JSX, useLayoutEffect, useRef } from 'react';
import { portrait } from '../Crew/portrait';
import { surface } from '../Quayside/surface';

const SIZE = 28;

/** Somebody's face, at a whole number of its own pixels. */
export function Face({ look, moon, scale }: { look: number; moon: boolean; scale: number }): JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const pen = surface(SIZE, SIZE), to = canvas.current!.getContext('2d')!;
    pen.at(13, 17, false, () => portrait(pen, look, moon, { view: 'near', blink: false, gaze: 0, loose: 0, smile: true }));
    to.clearRect(0, 0, SIZE, SIZE);
    to.drawImage(pen.canvas, 0, 0);
  }, [look, moon]);
  return <canvas ref={canvas} className="character-face" aria-hidden width={SIZE} height={SIZE} style={{ width: SIZE * scale, height: SIZE * scale }} />;
}
