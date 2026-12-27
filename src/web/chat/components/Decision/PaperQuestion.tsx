import { type ComponentProps, type JSX, type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { History, Images } from 'lucide-react';
import { DecisionCard } from '@liggi/agent-ui-toolkit';
import type { DecisionAskedData } from '@/types/decisions';
import { ArtifactBlock, ContextBlock, MetricsBlock } from '../Inbox/InboxActions';
import { ImageViewer } from '../MessageList/ImageViewer';
import { picturesOf } from './Collection/collection';
import './paper-question.css';

/** Pinned, the question takes at most this much of the letter. A longer one scrolls away with the rest. */
const MOST_PINNED = 0.4;

/** Clear of where the letter fades out over what comes after the question. */
const CLEAR = 12;

/**
 * A question written on the letter of whoever asks it: the question, why they
 * ask, what there is to look at, and an answer to a tap. The question stays at
 * the top of a letter that scrolls, with its pictures in reach.
 *
 * A picture captioned with an option's label goes with that option, and two
 * options with one each stand side by side. The rest belong to the question
 * as a whole.
 */
export function PaperQuestion({ decision, card, onEarlier }: { decision: DecisionAskedData; card: ComponentProps<typeof DecisionCard>; onEarlier?: () => void }): JSX.Element {
  const { artifact, options } = decision, images = artifact?.images ?? [];
  const [viewing, setViewing] = useState<number | null>(null);
  const { byOption, rest } = picturesOf(options, images);
  const captionOf = (at: number): string => images[at].caption ?? artifact!.label;
  const indexOf = ({ src }: { src: string }): number => images.findIndex((image) => image.src === src);
  const count = `${rest.length} ${rest.length === 1 ? 'image' : 'images'}`;
  const look = (): void => setViewing(indexOf(rest[0]));

  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const it = root.current, list = it?.closest<HTMLElement>('.talk-list');
    if (!it || !list) return;
    const update = (): void => {
      const head = it.querySelector<HTMLElement>('.ask-head');
      if (!head) return;
      const view = list.getBoundingClientRect(), links = it.querySelector('.paper-links')?.getBoundingClientRect();
      it.toggleAttribute('data-loose', head.offsetHeight > list.clientHeight * MOST_PINNED);
      it.toggleAttribute('data-stuck', !it.hasAttribute('data-loose') && it.getBoundingClientRect().top < view.top - 1);
      it.toggleAttribute('data-away', links !== undefined && (links.bottom < head.getBoundingClientRect().bottom + 14 || links.top > view.bottom - 14));
    };
    update();
    list.addEventListener('scroll', update, { passive: true });
    // Writing on it, Send stays in sight as a phone's keyboard comes up under it and the words get longer.
    const laid = (): void => {
      update();
      const foot = it.querySelector('.ask-foot');
      if (foot && document.activeElement?.tagName === 'TEXTAREA' && it.contains(document.activeElement)) list.scrollTop += Math.max(0, foot.getBoundingClientRect().bottom + CLEAR - list.getBoundingClientRect().bottom);
    };
    list.addEventListener('laidout', laid);
    return () => { list.removeEventListener('scroll', update); list.removeEventListener('laidout', laid); };
  }, []);

  const optionMedia: Record<string, ReactNode> = {};
  for (const [label, [first, ...more]] of byOption) {
    const at = indexOf(first);
    optionMedia[label] = (
      <button type="button" onClick={() => setViewing(at)} aria-label={`Open ${captionOf(at)}`}>
        <img src={first.src} alt="" draggable={false} onLoad={({ currentTarget: { naturalWidth, naturalHeight, parentElement } }) => parentElement!.toggleAttribute('data-wide', naturalWidth > naturalHeight)} />
        {more.length > 0 && <span>{more.length + 1}</span>}
      </button>
    );
  }
  const pair = options.length === 2 && options.every(({ label }) => byOption.get(label)?.length === 1);
  const told = [...(decision.context ?? []), ...(decision.recommendation ? [decision.recommendation] : []), ...(decision.evidence ?? []), ...(decision.ifUnanswered ? [`If you don’t answer: ${decision.ifUnanswered}`] : [])];

  return (
    <div ref={root} className="paper" data-pair={pair || undefined}>
      <DecisionCard
        {...card}
        bare
        optionMedia={optionMedia}
        beside={rest.length > 0 && <button type="button" className="paper-mini" onClick={look} aria-label={`Open ${count}`}><Images size={17} aria-hidden />{rest.length}</button>}
        material={
          <>
            {decision.change && <p className="paper-change"><strong>Updated</strong> {decision.change}</p>}
            <ContextBlock bullets={told} />
            <MetricsBlock metrics={decision.metrics} />
            {artifact && images.length === 0 && <ArtifactBlock artifact={artifact} />}
            {(rest.length > 0 || onEarlier) && (
              <div className="paper-links">
                {rest.length > 0 && (
                  <button type="button" className="paper-images" onClick={look}>
                    <span aria-hidden>{rest.slice(0, 3).map(({ src }) => <img key={src} src={src} alt="" draggable={false} />)}</span>{count}
                  </button>
                )}
                {onEarlier && <button type="button" className="paper-earlier" onClick={onEarlier}><History size={15} aria-hidden />Previous reply</button>}
              </div>
            )}
          </>
        }
      />
      {viewing !== null && <ImageViewer items={images.map(({ src }, at) => ({ src, alt: captionOf(at) }))} start={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}
