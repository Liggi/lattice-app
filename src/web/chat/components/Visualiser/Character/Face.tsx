import { type JSX, useLayoutEffect, useRef } from 'react';
import { portrait } from '../Crew/portrait';
import { wear } from '../Elsewhere/dress';
import { useDress } from '../Packs/here';
import { surface } from '../Quayside/surface';

const SIZE = 28;
/** Room all round for a wide brim or a tall hat, which takes up none on the page. */
const OVER = 4;

/** Somebody's face, at a whole number of its own pixels. */
export function Face({ look, moon, scale }: { look: number; moon: boolean; scale: number }): JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null), whole = SIZE + OVER * 2, dress = useDress();
  useLayoutEffect(() => {
    const pen = surface(whole, whole), to = canvas.current!.getContext('2d')!;
    pen.at(13 + OVER, 17 + OVER, false, () => wear(dress, () => portrait(pen, look, moon, { view: 'near', blink: false, gaze: 0, loose: 0, smile: true })));
    to.clearRect(0, 0, whole, whole);
    to.drawImage(pen.canvas, 0, 0);
  }, [look, moon, whole, dress]);
  return (
    <span className="character-face" aria-hidden style={{ width: SIZE * scale, height: SIZE * scale }}>
      <canvas ref={canvas} width={whole} height={whole} style={{ inset: -OVER * scale, width: whole * scale, height: whole * scale }} />
    </span>
  );
}
