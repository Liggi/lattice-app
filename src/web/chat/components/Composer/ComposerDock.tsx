import { type CSSProperties, type JSX, type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { OpenQuestionStrip } from '../Decision/OpenQuestionStrip';
import './composer-dock.css';

/** The open question the chat has scrolled away from, while it is held above the composer. */
export interface HeldQuestion {
  id: string;
  question: string;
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
export function ComposerDock({ held, children }: { held: HeldQuestion | null; children: ReactNode }): JSX.Element {
  // The question last held, kept so the folding tab still has something to show.
  const [last, setLast] = useState<{ id: string; question: string } | null>(null);
  if (held && (held.id !== last?.id || held.question !== last.question)) setLast({ id: held.id, question: held.question });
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

  return (
    <div
      className="lattice-dock"
      data-question={held !== null && stripHeight !== null}
      style={stripHeight === null ? undefined : ({ '--lattice-dock-tab-full': `${stripHeight}px` } as CSSProperties)}
    >
      <div className="lattice-dock__ring" aria-hidden />
      <div className="lattice-dock__fill" aria-hidden />
      <div className="lattice-dock__tabwrap">
        <div className="lattice-dock__tab" inert={held === null}>
          {shown && (
            <div className="lattice-dock__strip" ref={stripRef}>
              <OpenQuestionStrip
                key={shown.id}
                question={shown.question}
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
