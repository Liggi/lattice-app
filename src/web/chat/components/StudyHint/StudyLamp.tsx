/**
 * The lamp under a reply that has a hint, and the note it opens. The lamp is
 * the same for every hint and says nothing about this one, so that the reader
 * can think of it first. Left alone, it scrolls away with the reply.
 */
import { type JSX, type MouseEvent, useContext, useLayoutEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import * as PopoverPrimitive from '@radix-ui/react-popover';
import type { StudyHint } from '@/types/study-hint';
import { surface, type Pen } from '../Visualiser/Quayside/surface';
import { OnLetterContext } from './hints';
import { lamp, LAMP, PICTURE, PICTURES } from './pictures';
import './study-hint.css';

function Drawing({ size: { w, h }, draw }: { size: { w: number; h: number }; draw: (pen: Pen) => void }): JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const pen = surface(w, h), to = canvas.current!.getContext('2d')!;
    draw(pen);
    to.clearRect(0, 0, w, h);
    to.drawImage(pen.canvas, 0, 0);
  }, [w, h, draw]);
  return <canvas ref={canvas} width={w} height={h} style={{ width: w, height: h }} aria-hidden />;
}
const onPage = (pen: Pen): void => lamp(pen, false), onPaper = (pen: Pen): void => lamp(pen, true);

/** Keeps the reply box's focus, and a phone's keyboard, through a press. */
const keepFocus = (event: MouseEvent): void => event.preventDefault();

/** Room between the lamp and its note, besides the note's point, which Radix adds. */
const GAP = 2;
/**
 * On a letter it goes underneath, where the letter can still be read: clear of whoever
 * wrote it when there is room for that, and over the lamp when there is no room at all.
 */
function placeFor(button: HTMLElement, height: number): { side: 'top' | 'bottom'; sideOffset: number } {
  const letter = button.closest('.talk'), above = { side: 'top', sideOffset: GAP } as const;
  if (!letter) return above;
  const edges = (from: ParentNode, what: string, edge: 'top' | 'bottom'): number[] => [...from.querySelectorAll(what)].map((each) => each.getBoundingClientRect()[edge]);
  const column = letter.closest('.lattice-chat-column') ?? document;
  const under = Math.max(letter.getBoundingClientRect().bottom, ...edges(letter, '.talk-tools', 'bottom'));
  const clear = Math.max(under, ...edges(column, '.scene-spot[data-who="0"][data-place]', 'bottom'));
  const foot = Math.min(window.innerHeight, ...edges(column, '.talk-asked, .talk-outbox, .lattice-chat-footer', 'top'));
  const top = [clear, under].find((each) => each + height + 28 <= foot);
  return top === undefined ? above : { side: 'bottom', sideOffset: top + 4 - button.getBoundingClientRect().bottom };
}

export function StudyLamp({ hint, small = false }: { hint: StudyHint; small?: boolean }): JSX.Element {
  const letter = useContext(OnLetterContext), look = letter ? (letter.moon ? 'moon' : 'harbour') : undefined;
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const [note, setNote] = useState<HTMLElement | null>(null);
  /** Opened with the keyboard, the note takes the focus and gives it back to the lamp. Opened with a press it leaves the focus where it was. */
  const byKey = useRef(false);
  const [place, setPlace] = useState<ReturnType<typeof placeFor>>({ side: 'top', sideOffset: GAP });
  useLayoutEffect(() => { if (note && button.current) setPlace(placeFor(button.current, note.offsetHeight)); }, [note]);
  return (
    <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
      <PopoverPrimitive.Trigger ref={button} type="button" className="study-lamp" data-letter={look} data-small={small || undefined} data-testid="study-lamp" aria-label="From your study: show a connection" onMouseDown={keepFocus} onClick={(event) => { byKey.current = event.detail === 0; }}>
        <Drawing size={LAMP} draw={letter ? onPaper : onPage} />
        {!small && 'From your study'}
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          ref={setNote}
          className="study-note"
          data-letter={look}
          data-testid="study-note"
          aria-label="From your study"
          align="start"
          alignOffset={letter ? -2 : 6}
          {...place}
          collisionPadding={letter ? 22 : 16}
          arrowPadding={14}
          onOpenAutoFocus={(event) => { if (!byKey.current) event.preventDefault(); }}
          onFocusOutside={(event) => { if (!byKey.current) event.preventDefault(); }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (byKey.current && document.activeElement === document.body) button.current?.focus({ preventScroll: true });
          }}
          onEscapeKeyDown={(event) => event.stopPropagation()}
        >
          <Drawing size={PICTURE} draw={PICTURES[hint.picture]} />
          <div>
            <h3>{hint.title}</h3>
            <p>{hint.note.split(/\*\*(.+?)\*\*/).map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part))}</p>
          </div>
          <PopoverPrimitive.Close type="button" aria-label="Close" onMouseDown={keepFocus}><X size={17} aria-hidden /></PopoverPrimitive.Close>
          <PopoverPrimitive.Arrow asChild><span className="study-point" /></PopoverPrimitive.Arrow>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
