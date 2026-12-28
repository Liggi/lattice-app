/**
 * The foot of the letter: the quick replies, and quoting a sentence of it. What the user writes is written in the reply
 * box, the one place for it, which says over the draft who it goes to.
 */
import { type JSX, type RefObject, useLayoutEffect, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { Pencil, Reply } from 'lucide-react';
import { earlierDraft, setQuote, useQuote, type Passage } from '../../../project/quoted';
import { findQuoteRange, normalizeForMatch } from '../../../utils/annotation-range';
import { useVisualViewport } from '../../../hooks/useVisualViewport';
import { spendTap } from '../../../navigation/PhoneSwitcher';
import type { StudyHint } from '@/types/study-hint';
import type { ComposerRef } from '../../Composer';
import { StudyLamp } from '../../StudyHint/StudyLamp';
import { QuickReplies, type Quick } from './QuickReplies';
import './reply.css';

/** The reply box, as the letter uses it. */
export interface LetterReply {
  session: string;
  /** Over the draft, inside the box. */
  above: HTMLElement | null;
  editor: RefObject<ComposerRef | null>;
  /** The quick replies open over a button of their own, and the empty box says who it goes to. */
  over?: boolean;
}

const WORDS = '.talk-line[data-by=them]:not([data-card]) .prose';
const BLOCKS = ':is(p, li, h1, h2, h3, h4, figcaption, td, th, pre code)';
/** A message this short is quoted whole, without asking which of its sentences is meant. */
const SHORT = 112;
/** With less of the page than this over a phone's keyboard, saying who a draft is for left two lines of what it answers: 65 px of it with 293 px in sight, where four lines need 96. */
const NAMED = 330;
const SENT_MS = 2400;

/** The one short thing in sight, when there is nothing to choose between. */
function onlyChoice(list: HTMLElement): Passage | null {
  const view = list.getBoundingClientRect();
  const inSight = [...list.querySelectorAll<HTMLElement>(WORDS)].filter((node) => {
    const { top, bottom } = node.getBoundingClientRect();
    return bottom > view.top + 6 && top < view.bottom - 6;
  });
  if (inSight.length !== 1) return null;
  const [node] = inSight, { top, bottom } = node.getBoundingClientRect(), quote = node.textContent?.trim() ?? '';
  if (!quote || quote.length > SHORT || node.querySelector('img, pre, table, li, button') || node.querySelectorAll('p').length > 1) return null;
  if (top < view.top - 1 || bottom > view.bottom + 1) return null;
  return { id: node.closest<HTMLElement>('[data-line]')!.dataset.line!, quote, at: 0 };
}

/** The sentence under the finger, or with the keyboard the block's first. */
function sentenceIn(block: HTMLElement, event?: globalThis.MouseEvent): Passage | null {
  const words = block.closest<HTMLElement>(WORDS), text = block.textContent ?? '';
  if (!words || !text.trim()) return null;
  const caret = event && document.caretRangeFromPoint?.(event.clientX, event.clientY), before = document.createRange();
  let index = 0;
  if (caret && block.contains(caret.startContainer)) {
    before.selectNodeContents(block);
    before.setEnd(caret.startContainer, caret.startOffset);
    index = Math.min(text.length - 1, before.toString().length);
  }
  const sentence = [...new Intl.Segmenter(undefined, { granularity: 'sentence' }).segment(text)].find((each) => each.index + each.segment.length > index);
  if (!sentence?.segment.trim()) return null;
  before.selectNodeContents(words);
  before.setEndBefore(block);
  return { id: words.closest<HTMLElement>('[data-line]')!.dataset.line!, quote: sentence.segment.trim(), at: normalizeForMatch(before.toString() + text.slice(0, sentence.index)).length };
}

/** Marks the quoted words. Those just picked are kept in sight too, until the user moves the letter, which is put back where it was once they are done with if they never did. */
function markQuote({ id, quote, at }: Passage, list: HTMLElement, picked: boolean, align: { current: (() => void) | null }): () => void {
  const words = list.querySelector<HTMLElement>(`[data-line="${CSS.escape(id)}"] .prose`), range = words && findQuoteRange(words, quote, at);
  if (!range) return () => {};
  if (CSS.highlights) CSS.highlights.set('letter-reply', new Highlight(range));
  const from = list.scrollTop, atEnd = from > 0 && from + list.clientHeight >= list.scrollHeight - 2;
  let moved = !picked;
  const move = (): void => { moved = true; };
  align.current = () => {
    if (moved || !range.startContainer.isConnected) return;
    const box = range.getBoundingClientRect(), view = list.getBoundingClientRect(), y = list.scrollTop + box.top - view.top;
    // Clear of where the words fade at either end.
    const fits = view.height > 190 && y >= from + 12 && y + box.height <= from + view.height - 20;
    list.scrollTop = fits ? from : Math.max(0, y - Math.max(12, (view.height - box.height) * 0.4));
  };
  list.addEventListener('touchmove', move);
  list.addEventListener('wheel', move);
  align.current();
  return () => {
    align.current = null;
    list.removeEventListener('touchmove', move);
    list.removeEventListener('wheel', move);
    CSS.highlights?.delete('letter-reply');
    // The letter is shorter while something is quoted, and its end is further down.
    if (!moved) list.scrollTop = atEnd ? list.scrollHeight : from;
  };
}

interface BarProps {
  reply: LetterReply;
  name: string;
  list: RefObject<HTMLDivElement | null>;
  /** There while the last message is being read. */
  quick?: Quick;
  /** Fits the letter to what is under it. */
  layout: () => void;
  /** For the letter to call once it is laid out, to keep what is quoted in sight. */
  align: { current: (() => void) | null };
  /** When a reply went that left the reader where they were. */
  sent?: number;
  /** The last reply's. */
  hint?: StudyHint;
}

/** At the foot of the letter, wherever in it the reader is. */
export function ReplyBar({ reply: { session, above, editor, over }, name, list, quick, layout, align, sent, hint }: BarProps): JSX.Element {
  const [picking, setPicking] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [, redraw] = useState(0);
  const named = useVisualViewport().height >= NAMED;
  const quoted = useQuote(session), picked = useRef<Passage | null>(null);
  useLayoutEffect(() => {
    const left = sent === undefined ? 0 : sent + SENT_MS - performance.now();
    setConfirmed(left > 0);
    if (left <= 0) return;
    const timer = setTimeout(() => setConfirmed(false), left);
    return () => clearTimeout(timer);
  }, [sent]);
  useLayoutEffect(() => { layout(); }, [picking, layout]);
  useLayoutEffect(() => (quoted && list.current ? markQuote(quoted, list.current, quoted === picked.current, align) : undefined), [quoted, list, align]);

  const write = (): void => {
    editor.current?.setSelectionRange(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER);
    editor.current?.focusInput();
  };
  const begin = (passage: Passage): void => {
    picked.current = passage;
    // At once, while this is still the tap: a phone opens its keyboard only from one.
    flushSync(() => { setPicking(false); setQuote(session, passage); });
    write();
  };

  // After every render, for words that have come in since.
  useLayoutEffect(() => {
    const it = list.current;
    if (!it || !picking) return;
    it.setAttribute('data-choosing', '');
    const blocks = [...it.querySelectorAll<HTMLElement>(`${WORDS} ${BLOCKS}`)].filter((block) => block.textContent?.trim() && !block.querySelector('li, p'));
    for (const block of blocks) block.tabIndex = 0;
    const choose = (event: globalThis.MouseEvent | KeyboardEvent): void => {
      const byKey = event instanceof KeyboardEvent;
      if (byKey && event.key === 'Escape') setPicking(false);
      if (byKey && event.key !== 'Enter') return;
      const at = event.target as HTMLElement;
      if (at.closest('a, button, input, textarea, [contenteditable=true]') || window.getSelection()?.isCollapsed === false) return;
      const block = at.closest<HTMLElement>(BLOCKS), passage = block && it.contains(block) ? sentenceIn(block, byKey ? undefined : event) : null;
      if (!passage) return;
      event.preventDefault();
      begin(passage);
    };
    it.addEventListener('click', choose);
    document.addEventListener('keydown', choose);
    return () => {
      it.removeAttribute('data-choosing');
      for (const block of blocks) block.removeAttribute('tabindex');
      it.removeEventListener('click', choose);
      document.removeEventListener('keydown', choose);
    };
  });

  /** Who the draft goes to. */
  const to = above && !over && !quoted && named && createPortal(<div className="reply-to"><Reply size={18} aria-hidden /><span>Replying to {name}</span></div>, above);
  if (picking) {
    return (
      <div className="reply-here" onMouseDown={(event) => event.preventDefault()}>
        <span role="status"><Reply size={16} aria-hidden />{matchMedia('(pointer: coarse)').matches ? 'Tap a sentence to quote it' : 'Choose a sentence to quote'}</span>
        <button type="button" onClick={(event) => { spendTap(event); setPicking(false); }}>Cancel</button>
        {to}
      </div>
    );
  }
  const earlier = earlierDraft(session);
  const quote = (): void => {
    const only = onlyChoice(list.current!);
    if (only) begin(only);
    else setPicking(true);
  };
  const add = (): void => {
    const box = editor.current, { text, forget } = earlier!;
    if (!box) return;
    box.setSelectionRange(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER);
    box.insertText(`${box.selectionStart > 0 ? '\n\n' : ''}${text}`);
    forget();
    redraw((n) => n + 1);
  };
  return (
    <>
      {to}
      <QuickReplies name={name} quick={quick} layout={layout} onQuote={quote} over={over} sent={confirmed}>
        {(hint || earlier) && (
          <div className="reply-over">
            {hint && <StudyLamp hint={hint} small={earlier !== null} />}
            {earlier && <button type="button" className="reply-earlier" onClick={(event) => { spendTap(event); add(); }}><Pencil size={14} aria-hidden />Add earlier draft</button>}
          </div>
        )}
      </QuickReplies>
    </>
  );
}
