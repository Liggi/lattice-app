/**
 * Answering on the letter itself: a field to type in at its foot, and over that, once it is opened, the replies said
 * most often and quoting a sentence. The project's reply box keeps its own draft. Going ahead is confirmed, as it
 * gives permission.
 */
import { type JSX, type MouseEvent, type ReactNode, useId, useLayoutEffect, useRef, useState } from 'react';
import { ArrowUp, ChevronRight, CirclePlay, Quote } from 'lucide-react';
import { PERMISSION, type QuickReply } from '@/types/quick-replies';
import { REPLY_ICONS } from '../../QuickReplies/icons';
import { spendTap } from '../../../navigation/PhoneSwitcher';
import { storage } from '../../../utils/storage';
import './quick-replies.css';

/** Those that are sent at once, and whether they are about the words of the message, which have to be in sight first. */
const SENDS: ReadonlyArray<[QuickReply, boolean]> = [['Sounds good', true], ['What’s next?', false], ['Show me', true], ['Where are we?', false]];

/** Sends one of them in answer to the message with this id. */
export type SendQuickReply = (reply: QuickReply, to: string) => void;
/** Sends what was typed on the letter, and says whether it went. */
export type SendTyped = (text: string, midLetter: boolean) => Promise<boolean>;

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
  session: string;
  /** Who it goes to. */
  name: string;
  /** Absent when the last thing they said isn't what is being read. */
  quick?: Quick;
  send: (text: string) => Promise<boolean>;
  /** Fits the letter to what is under it. */
  layout: () => void;
  onQuote: () => void;
  /** The last one went. */
  sent: boolean;
  /** What is over the field when there is anything. */
  children: ReactNode;
}

export function ReplyField({ session, name, quick, send, layout, onQuote, sent, children }: Props): JSX.Element {
  const key = `composer-draft-${session}.letter`;
  const [text, setText] = useState(() => storage.get<string>(key, ''));
  const [open, setOpen] = useState(false);
  const [sending, setSending] = useState(false);
  /** The message as it was when Go ahead was pressed. With another, or more of it, there is something else to agree to. */
  const [confirms, setConfirms] = useState<string | null>(null);
  const proposal = quick?.read ? `${quick.message} ${quick.words}` : null, confirming = confirms !== null && confirms === proposal;
  const id = useId(), area = useRef<HTMLDivElement>(null), field = useRef<HTMLTextAreaElement>(null), cancel = useRef<HTMLButtonElement>(null);
  /** A press opens it once it has ended: opening moves the letter, and the press would end on something else. */
  const pressing = useRef(false);
  const close = (): void => { setOpen(false); setConfirms(null); };

  // Before paint. Watching the size of this instead, the letter would change the width of what it watches.
  const offered = quick !== undefined;
  useLayoutEffect(() => {
    const it = field.current!;
    it.style.height = '0';
    it.style.height = `${it.scrollHeight}px`;
    layout();
  }, [open, offered, text, layout]);

  useLayoutEffect(() => {
    if (!open) return;
    // On the click and not the press: use-press looks at the press for what is open, and leaves the letter up for this one.
    const outside = (event: Event): void => { if (!area.current?.contains(event.target as Node)) close(); };
    const escape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.isComposing) return;
      event.stopPropagation();
      event.preventDefault();
      field.current?.blur();
      close();
    };
    document.addEventListener('click', outside, true);
    document.addEventListener('focusin', outside, true);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('click', outside, true);
      document.removeEventListener('focusin', outside, true);
      document.removeEventListener('keydown', escape, true);
    };
  }, [open]);

  const write = (next: string): void => { setText(next); storage.set(key, next); };
  const submit = async (): Promise<void> => {
    const words = text.trim();
    if (!words || sending) return;
    setSending(true);
    // Put away and opened again before it is answered, it isn't there to send twice.
    storage.set(key, '');
    const went = await send(words).catch(() => false);
    setSending(false);
    if (!went) { storage.set(key, text); return; }
    setText('');
    field.current?.blur();
    close();
  };
  const leave = (then: () => void) => (event: MouseEvent): void => { spendTap(event); field.current?.blur(); close(); then(); };

  return (
    // Named in use-press, which has a press on the picture close this before the letter.
    <div ref={area} className="letter-reply" data-reply-choices={open || undefined} data-typed={text !== '' || undefined}>
      {!open && children}
      {open && (confirming ? (
        <div className="quick" role="group" aria-labelledby={`${id}-ask`}>
          <p id={`${id}-ask`}>Give {name} permission to proceed?</p>
          <button type="button" className="quick-send" onClick={leave(() => quick!.send(PERMISSION, quick!.message))}><span>Send <span>“{PERMISSION}”</span></span></button>
          <button ref={cancel} type="button" className="quick-cancel" onClick={(event) => { spendTap(event); setConfirms(null); }}>Cancel</button>
        </div>
      ) : (
        <div className="quick" data-choices role="group" aria-label="Quick replies">
          {quick && SENDS.map(([reply, about]) => {
            const Icon = REPLY_ICONS[reply];
            return <button key={reply} type="button" disabled={!quick.free || (about && !quick.seen)} title={about && !quick.seen ? 'Go to the latest message first' : undefined} onClick={leave(() => quick.send(reply, quick.message))}><Icon size={16} aria-hidden />{reply}</button>;
          })}
          <button type="button" className="quick-quote" onClick={leave(onQuote)}><Quote size={16} aria-hidden />Quote a sentence</button>
          {quick && (
            // Not before what it proposes has been read to its end.
            <button type="button" className="quick-go" disabled={proposal === null} title={proposal === null ? 'Read to the end of the message first' : undefined} onClick={(event) => { spendTap(event); field.current?.blur(); setConfirms(proposal); }}>
              <CirclePlay size={16} aria-hidden />{PERMISSION}<ChevronRight size={15} aria-hidden />
            </button>
          )}
        </div>
      ))}
      <form
        className="reply-field" onSubmit={(event) => { event.preventDefault(); void submit(); }}
        // All of it is the field, with the arrow too while there is nothing to send.
        onClick={(event) => {
          pressing.current = false;
          if ((event.target as Element).closest('button')) return;
          if (!open) spendTap(event);
          field.current?.focus();
          setOpen(true);
        }}
      >
        <textarea
          ref={field} rows={1} value={text} readOnly={sending} aria-label={`Reply to ${name}`} placeholder={`Reply to ${name}`} enterKeyHint="send"
          onPointerDown={() => { pressing.current = true; }} onFocus={() => { if (!pressing.current) setOpen(true); }}
          onChange={(event) => { write(event.target.value); setOpen(true); }}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            if (!event.repeat) void submit();
          }}
        />
        {sent && !text && <span role="status">Sent</span>}
        <button type="submit" aria-label="Send reply" title="Send reply" disabled={!text.trim() || sending} onClick={spendTap}><ArrowUp size={18} aria-hidden /></button>
      </form>
    </div>
  );
}
