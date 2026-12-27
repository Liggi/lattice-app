import { type CSSProperties, type JSX, type RefObject, type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { OpenQuestionStrip } from '../Decision/OpenQuestionStrip';
import './composer-dock.css';

/** The open question the chat has scrolled away from, while it is held above the composer. */
export interface HeldQuestion {
  id: string;
  question: string;
  /** How many more are open. */
  others?: number;
  onJump: () => void;
  onDismiss: () => Promise<void>;
}

/**
 * The composer with its held question joined to its top edge as one outline
 * (composer-dock.css). The question rises as a tab when its card scrolls out
 * of sight and folds back in when the card returns or the question is settled;
 * the last question stays drawn while the tab folds, so it leaves rather than
 * vanishes.
 */
export function ComposerDock({ held, children, columnRef }: { columnRef?: RefObject<HTMLDivElement | null>; held: HeldQuestion | null; children: ReactNode }): JSX.Element {
  // The question last held, kept so the folding tab still has something to show.
  const [last, setLast] = useState<Pick<HeldQuestion, 'id' | 'question' | 'others'> | null>(null);
  if (held && (held.id !== last?.id || held.question !== last.question || held.others !== last.others)) setLast({ id: held.id, question: held.question, others: held.others });
  const shown = held ?? last;

  // The outline needs the question's height as a length; the question wraps, so measure it.
  const stripRef = useRef<HTMLDivElement | null>(null);
  const [stripHeight, setStripHeight] = useState<number | null>(null);
  const shownId = shown?.id;
  useLayoutEffect(() => {
    const node = stripRef.current;
    if (!node) return;
    const measure = () => setStripHeight(node.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [shownId]);

  const height = held ? stripHeight ?? 0 : 0;
  useLayoutEffect(() => {
    const column = columnRef?.current;
    if (!column) return;
    column.style.setProperty('--lattice-dock-tab-h', `${height}px`);
    return () => { column.style.removeProperty('--lattice-dock-tab-h'); };
  }, [columnRef, height]);

  return (
    <div
      className="lattice-dock"
      data-shared-height={columnRef ? true : undefined}
      data-question={held !== null && stripHeight !== null}
      style={stripHeight === null ? undefined : ({ '--lattice-dock-tab-full': `${stripHeight}px` } as CSSProperties)}
    >
      <div className="lattice-dock__ring" aria-hidden />
      <div className="lattice-dock__sweep" aria-hidden />
      <div className="lattice-dock__fill" aria-hidden />
      <div className="lattice-dock__tabwrap">
        <div className="lattice-dock__tab" inert={held === null}>
          {shown && (
            <div className="lattice-dock__strip" ref={stripRef}>
              <OpenQuestionStrip
                key={shown.id}
                question={shown.question}
                others={shown.others}
                onJump={() => held?.onJump()}
                onDismiss={() => held?.onDismiss() ?? Promise.resolve()}
              />
            </div>
          )}
        </div>
      </div>
      <div className="lattice-dock__body">{children}</div>
    </div>
  );
}
