/**
 * The row at the foot of the letter: the replies said most often, which open under it, and quoting a sentence. The
 * reply box and its draft are left alone. Going ahead is confirmed, as it gives permission.
 */
import { type JSX, type MouseEvent, type ReactNode, useId, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, CirclePlay, MessageSquareReply, Quote } from 'lucide-react';
import { PERMISSION, type QuickReply } from '@/types/quick-replies';
import { REPLY_ICONS } from '../../QuickReplies/icons';
import { spendTap } from '../../../navigation/PhoneSwitcher';
import './quick-replies.css';

/** Those that are sent at once, and whether they are about the words of the message, which have to be in sight first. */
const SENDS: ReadonlyArray<[QuickReply, boolean]> = [['Sounds good', true], ['What’s next?', false], ['Show me', true], ['Where are we?', false]];

/** Sends one of them in answer to the message with this id. */
export type SendQuickReply = (reply: QuickReply, to: string) => void;

export interface Quick {
  /** The message they answer. */
  message: string;
  /** What it says so far. */
  words: string;
  /** Nothing of the user's is on its way already. */
  free: boolean;
  /** Enough of it is in sight to answer. */
  seen: boolean;
  /** Its end is in sight, so that what it proposes has been. */
  read: boolean;
  send: SendQuickReply;
}

interface Props {
  /** Who it goes to. */
  name: string;
  /** Absent when the last thing they said isn't what is being read. */
  quick?: Quick;
  /** Fits the letter to what is under it. */
  layout: () => void;
  onQuote: () => void;
  /** They open over a button of their own, with quoting among them, as in Rome. With little height they are in its row there too. */
  over?: boolean;
  /** What was in the reply box went, and the reader is still where they were. */
  sent: boolean;
  /** What is over the row when there is anything. */
  children: ReactNode;
}

export function QuickReplies({ name, quick, layout, onQuote, over, sent, children }: Props): JSX.Element {
  const [opened, setOpen] = useState(false), open = opened && (over || quick !== undefined);
  /** The message as it was when Go ahead was pressed. With another, or more of it, there is something else to agree to. */
  const [confirms, setConfirms] = useState<string | null>(null);
  const said = quick && `${quick.message} ${quick.words}`, proposal = quick?.read ? said : null, confirming = confirms !== null && confirms === said;
  const id = useId(), area = useRef<HTMLDivElement>(null), toggle = useRef<HTMLButtonElement>(null);
  /** Where they were swiped to, on a short screen. Go ahead is back under the finger that cancels it. */
  const swiped = useRef(0), strip = useRef<HTMLDivElement>(null);
  const [atEnd, setAtEnd] = useState(false);
  /** Where the button was when it opened them. */
  const from = useRef<DOMRect | null>(null);
  const close = (): void => { setOpen(false); setConfirms(null); setAtEnd(false); swiped.current = 0; };

  // Before paint. Watching the size of this instead, the letter would change the width of what it watches.
  useLayoutEffect(() => { layout(); }, [open, confirming, layout]);
  // Only as they come back: with anything else that is new here they may be sliding.
  useLayoutEffect(() => { if (strip.current) strip.current.scrollLeft = swiped.current; }, [open, confirming]);

  useLayoutEffect(() => {
    if (!open) return;
    // On the click and not the press: use-press looks at the press for what is open, and leaves the letter up for this one.
    const outside = (event: Event): void => { if (!area.current?.contains(event.target as Node)) close(); };
    const escape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.isComposing) return;
      event.stopPropagation();
      event.preventDefault();
      close();
      toggle.current?.focus();
    };
    document.addEventListener('click', outside, true);
    // Going to the reply box to write is one of these.
    document.addEventListener('focusin', outside, true);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('click', outside, true);
      document.removeEventListener('focusin', outside, true);
      document.removeEventListener('keydown', escape, true);
    };
  }, [open]);

  /** To the first of them that isn't all in sight, or from the last back to the first. */
  const onward = (): void => {
    const it = strip.current;
    if (!it) return;
    const box = it.getBoundingClientRect(), next = [...it.children].map((reply) => reply.getBoundingClientRect()).find(({ left, right }) => right > box.right - 4 && left > box.left + 16);
    // With a little of what is before it, where it leaves the room.
    it.scrollTo({ left: atEnd || !next ? 0 : it.scrollLeft + next.left - box.left - Math.max(0, Math.min(8, box.width - next.width - 2)), behavior: 'smooth' });
  };

  const leave = (then: () => void) => (event: MouseEvent): void => { spendTap(event); close(); then(); };
  /** The layout keeps those that send away from where they were opened. Where it is a little out, or a phone gives a tap beside one to it, a second press there closes them as the button does. */
  const answer = (reply: QuickReply) => (event: MouseEvent): void => {
    const { detail, clientX: x, clientY: y } = event, was = from.current;
    // From a keyboard it has no place.
    const again = detail > 0 && was && x >= was.left && x <= was.right && y >= was.top && y <= was.bottom;
    leave(() => { if (!again) quick!.send(reply, quick!.message); })(event);
  };
  /** One that can't be pressed yet still takes the press: a phone gives a tap on something that doesn't to the nearest button, which sends. */
  const unless = (off: boolean, then: (event: MouseEvent) => void) => ({ 'aria-disabled': off || undefined, onClick: off ? undefined : then });
  const press = (event: MouseEvent): void => {
    spendTap(event);
    if (open) { close(); return; }
    from.current = event.currentTarget.getBoundingClientRect();
    // Puts a phone's keyboard away, whose room they need.
    (document.activeElement as HTMLElement | null)?.blur();
    setOpen(true);
  };

  const shut = <button type="button" className="quick-cancel" onClick={(event) => { spendTap(event); setConfirms(null); }}>Cancel</button>;
  const cite = (words: string): JSX.Element => <button type="button" className="quick-quote" onClick={leave(onQuote)}><Quote size={16} aria-hidden />{words}</button>;
  const choices = open && (confirming ? (
    <div id={id} className="quick" role="group" aria-labelledby={`${id}-ask`}>
      <p id={`${id}-ask`}>Give {name} permission to proceed?</p>
      {!over && shut}
      <button type="button" className="quick-send" onClick={leave(() => quick!.send(PERMISSION, quick!.message))}><span>Send <span>“{PERMISSION}”</span></span></button>
      {over && shut}
    </div>
  ) : (
    <div
      id={id} className="quick" data-choices data-end={atEnd || undefined} role="group" aria-label="Quick replies"
      ref={strip}
      onScroll={({ currentTarget: it }) => { swiped.current = it.scrollLeft; setAtEnd(it.scrollLeft + it.clientWidth >= it.scrollWidth - 4); }}
    >
      {quick && SENDS.map(([reply, about]) => {
        const Icon = REPLY_ICONS[reply];
        return <button key={reply} type="button" title={about && !quick.seen ? 'Go to the latest message first' : undefined} {...unless(!quick.free || (about && !quick.seen), answer(reply))}><Icon size={16} aria-hidden />{reply}</button>;
      })}
      {over && cite('Quote a sentence')}
      {/* Not before what it proposes has been read to its end. */}
      {quick && (
        <button type="button" className="quick-go" title={!proposal ? 'Read to the end of the message first' : undefined} {...unless(!proposal, (event) => { spendTap(event); setConfirms(proposal ?? null); })}>
          <CirclePlay size={16} aria-hidden />{PERMISSION}<ChevronRight size={15} aria-hidden />
        </button>
      )}
    </div>
  ));

  /** Shown only where they are in the row, on the side where Quote was before and Cancel is after: nothing there sends. */
  const further = open && !confirming && <button type="button" className="quick-on" aria-label={atEnd ? 'Back to the first replies' : 'More replies'} onClick={onward}>{atEnd ? <ChevronLeft size={18} aria-hidden /> : <ChevronRight size={18} aria-hidden />}</button>;

  return (
    // Named in use-press, which has a press on the picture close this before the letter. A press here leaves the focus
    // where it is: without it the reply box could get shorter, and the letter move from under the press.
    <div ref={area} className="letter-reply" data-over={over || undefined} data-reply-choices={open || undefined} data-confirming={(open && confirming) || undefined} onMouseDown={(event) => event.preventDefault()}>
      {!open && children}
      {over ? (
        <>
          {choices}
          <div className="reply-below">
            <button ref={toggle} type="button" className="reply-choose" aria-expanded={open} aria-controls={open ? id : undefined} onClick={press}><MessageSquareReply size={16} aria-hidden /><span>{open ? 'Close' : 'Quick replies'}</span></button>
            {sent && <span role="status">Sent</span>}
          </div>
          {further}
        </>
      ) : (
        <>
          <div className="quick-row-foot">
            {quick && <button ref={toggle} type="button" className="quick-toggle" aria-expanded={open} aria-controls={open ? id : undefined} onClick={press}>Quick replies{open ? <ChevronUp size={16} aria-hidden /> : <ChevronDown size={16} aria-hidden />}</button>}
            {sent && !open && <span role="status">Sent</span>}
            {cite('Quote')}
          </div>
          {choices}
          {further}
        </>
      )}
    </div>
  );
}
