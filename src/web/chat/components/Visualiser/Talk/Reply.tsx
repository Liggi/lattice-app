/**
 * Answering from the letter: the field at its foot, and quoting one sentence of it. For a quote the reply box is the one there always is: it takes the
 * sentence as a quote and a draft of its own, and has whatever was being written before back when the reply is sent or left.
 */
import { type JSX, type MouseEvent, type RefObject, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Pencil, Reply, X } from 'lucide-react';
import { findQuoteRange, normalizeForMatch } from '../../../utils/annotation-range';
import { storage } from '../../../utils/storage';
import { hasDraft } from '../../../navigation/visits';
import { spendTap } from '../../../navigation/PhoneSwitcher';
import { spendEnter } from '../../../navigation/shortcuts';
import type { StudyHint } from '@/types/study-hint';
import type { ComposerRef } from '../../Composer';
import { StudyLamp } from '../../StudyHint/StudyLamp';
import { ReplyField, type Quick, type SendTyped } from './QuickReplies';
import './reply.css';

interface Passage {
  /** The line it is in. */
  id: string;
  quote: string;
  /** How many characters come before it there, not counting spaces, to tell it from the same words elsewhere. */
  at: number;
}
/** An answer to a passage. `begun` tells two to the same words apart. */
interface Answer extends Passage { begun: number }
interface Active extends Answer {
  session: string;
  /** What the reply box keeps its text and files under. */
  draft: string;
  /** Something else was being written. */
  interrupts: boolean;
  list: HTMLElement;
  /** Where the letter was scrolled to. */
  from: number;
  /** It was at its end, wherever that is by the time this is left. */
  atEnd: boolean;
  /** Brings the quoted words back into sight after the letter is laid out. */
  align?: () => void;
}
export interface LetterReply {
  session: string;
  active: Active | null;
  begin: (to: Passage | Answer, list: HTMLElement) => void;
}

const draftOf = (session: string, { id, at, begun }: Answer): string => `${session}.reply.${id}.${at}.${begun}`;
const pausedKey = (session: string): string => `lattice.reply.paused.${session}`;
/** Those that were begun and not sent, the latest last. */
const pausedIn = (session: string): Answer[] => storage.get<Answer[]>(pausedKey(session), []).filter((each) => hasDraft(draftOf(session, each)));
const pausedBut = ({ session, draft }: Active): Answer[] => pausedIn(session).filter((each) => draftOf(session, each) !== draft);

const WORDS = '.talk-line[data-by=them]:not([data-card]) .prose';
const BLOCKS = ':is(p, li, h1, h2, h3, h4, figcaption, td, th, pre code)';
/** A message this short is quoted whole, without asking which of its sentences is meant. */
const SHORT = 112;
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

/** Marks the quoted words and keeps them in sight, until the user moves the letter. Gives what ends that, which says where the letter was if they never did. */
function keepInSight(active: Active, left: () => void): () => void {
  const { list, from, id, quote, at } = active;
  const words = list.querySelector<HTMLElement>(`[data-line="${CSS.escape(id)}"] .prose`), range = words && findQuoteRange(words, quote, at);
  if (!range) return () => {};
  if (CSS.highlights) CSS.highlights.set('letter-reply', new Highlight(range));
  let moved = false;
  const move = (): void => { moved = true; };
  active.align = () => {
    if (moved || !range.startContainer.isConnected) return;
    const box = range.getBoundingClientRect(), view = list.getBoundingClientRect(), y = list.scrollTop + box.top - view.top;
    // Clear of where the words fade at either end.
    const fits = view.height > 190 && y >= from + 12 && y + box.height <= from + view.height - 20;
    list.scrollTop = fits ? from : Math.max(0, y - Math.max(12, (view.height - box.height) * 0.4));
  };
  list.addEventListener('touchmove', move);
  list.addEventListener('wheel', move);
  active.align();
  return () => {
    active.align = undefined;
    list.removeEventListener('touchmove', move);
    list.removeEventListener('wheel', move);
    CSS.highlights?.delete('letter-reply');
    if (!moved) left();
  };
}

interface ReplyControls {
  /** For the letter to offer. Undefined when there is nothing to answer in this way. */
  actions?: LetterReply;
  active: Active | null;
  sending: boolean;
  /** Keeps what is being written. */
  save?: (text: string) => void;
  send: (text: string, transmit: (text: string) => Promise<boolean>) => Promise<boolean>;
  /** What is being answered, over the reply box. */
  header: JSX.Element | null;
}

export function useLetterReply(session: string | undefined, enabled: boolean, editor: RefObject<ComposerRef | null>): ReplyControls {
  const [target, setTarget] = useState<Active | null>(null);
  const [sending, setSending] = useState(false);
  const inFlight = useRef(false);
  const active = enabled && session === target?.session ? target : null;
  if (!active && target) setTarget(null);

  const actions: LetterReply | undefined = session && enabled ? {
    session,
    active,
    begin(to, list) {
      if (inFlight.current || active) return;
      const answer: Answer = { begun: Date.now(), ...to };
      // At once, while this is still the tap: a phone opens its keyboard only from one.
      flushSync(() => setTarget({ ...answer, session, draft: draftOf(session, answer), interrupts: hasDraft(session), list, from: list.scrollTop, atEnd: list.scrollTop + list.clientHeight >= list.scrollHeight - 2 }));
      editor.current?.setSelectionRange(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER);
      editor.current?.focusInput();
    },
  } : undefined;

  /** Where to put the letter back to, once it is laid out again with its own row at the foot. */
  const back = useRef<Active | null>(null);
  useLayoutEffect(() => {
    const was = back.current;
    if (was?.list.isConnected) was.list.scrollTop = was.atEnd ? was.list.scrollHeight : was.from;
    back.current = null;
    if (!active) return;
    const release = keepInSight(active, () => { back.current = active; });
    const leave = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !event.defaultPrevented && !event.isComposing && !inFlight.current) setTarget(null);
    };
    document.addEventListener('keydown', leave);
    return () => { release(); document.removeEventListener('keydown', leave); };
  }, [active]);

  const save = active ? (text: string): void => {
    // A question can take over in the same event as the last edit, before the composer has kept it.
    storage.set(`composer-draft-${active.draft}`, text);
    const { id, at, quote, begun } = active;
    if (text) storage.set(pausedKey(active.session), [...pausedBut(active), { id, at, quote, begun }]);
  } : undefined;

  const send: ReplyControls['send'] = async (text, transmit) => {
    if (!active) return transmit(text);
    if (inFlight.current) return true;
    inFlight.current = true;
    setSending(true);
    // The draft that comes back has a Send button in the same place.
    spendEnter();
    try {
      const accepted = await transmit(`“${active.quote}”\n${text}`);
      if (accepted) {
        storage.set(pausedKey(active.session), pausedBut(active));
        setTarget((now) => (now === active ? null : now));
      }
      return accepted;
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  };

  const header = active && (
    <div className="reply-quote">
      <Reply size={16} aria-hidden />
      <span>“{active.quote}”</span>
      <button type="button" disabled={sending} aria-label={active.interrupts ? 'Back to draft' : 'Cancel reply'} onClick={(event) => { spendTap(event); setTarget(null); }}>
        {active.interrupts ? 'Back to draft' : <X size={17} aria-hidden />}
      </button>
    </div>
  );
  return { actions, active, save, send, header, sending };
}

/** At the foot of the letter, wherever in it the reader is. `sent` is when a reply went that left them where they were, and `hint` is the last reply's. `quick` is there while the last message is being read. */
export function ReplyBar({ reply, name, onSend, list, quick, layout, sent, hint }: { reply: LetterReply; name: string; onSend: SendTyped; list: RefObject<HTMLDivElement | null>; quick?: Quick; layout: () => void; sent?: number; hint?: StudyHint }): JSX.Element | null {
  const [picking, setPicking] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  useLayoutEffect(() => {
    const left = sent === undefined ? 0 : sent + SENT_MS - performance.now();
    setConfirmed(left > 0);
    if (left <= 0) return;
    const timer = setTimeout(() => setConfirmed(false), left);
    return () => clearTimeout(timer);
  }, [sent]);
  // Picking a sentence takes the choices away, and the letter has to be put back before where it was scrolled to is noted.
  useLayoutEffect(() => { layout(); }, [picking, layout]);
  const begin = (to: Passage | Answer): void => { setPicking(false); reply.begin(to, list.current!); };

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

  if (reply.active) return null;
  if (picking) {
    return (
      <div className="reply-here">
        <span role="status"><Reply size={16} aria-hidden />{matchMedia('(pointer: coarse)').matches ? 'Tap a sentence to quote it' : 'Choose a sentence to quote'}</span>
        <button type="button" onClick={() => setPicking(false)}>Cancel</button>
      </div>
    );
  }
  const paused = pausedIn(reply.session).at(-1);
  const quote = (): void => {
    const only = onlyChoice(list.current!);
    if (only) begin(only);
    else setPicking(true);
  };
  return (
    <ReplyField
      session={reply.session} name={name} quick={quick} layout={layout} onQuote={quote} sent={confirmed}
      send={(text) => onSend(text, list.current!.hasAttribute('data-more'))}
    >
      {(hint || paused) && (
        <div className="reply-over">
          {hint && <StudyLamp hint={hint} small={paused !== undefined} />}
          {paused && <button type="button" className="reply-resume" onClick={(event) => { spendTap(event); begin(paused); }}><Pencil size={14} aria-hidden />Resume reply</button>}
        </div>
      )}
    </ReplyField>
  );
}

/** The second tap of a double one on Send would send the draft that has just come back. */
export function guardSend(event: MouseEvent): void {
  if ((event.target as Element).closest('[data-testid=send-button]')) spendTap(event);
}
