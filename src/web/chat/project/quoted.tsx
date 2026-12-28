/**
 * The sentence a draft answers. A session has one draft and it is the same in every view, so what it quotes is kept
 * with it, is over it in the reply box, and goes with it when it is sent.
 */
import { type JSX, useState, useSyncExternalStore } from 'react';
import { Reply, X } from 'lucide-react';
import { spendTap } from '../navigation/PhoneSwitcher';
import { hasDraft } from '../navigation/visits';
import { storage } from '../utils/storage';
import './quoted.css';

export interface Passage {
  /** The line it is in. */
  id: string;
  quote: string;
  /** How many characters come before it there, not counting spaces, to tell it from the same words elsewhere. */
  at: number;
}

const keyOf = (session: string): string => `lattice.reply.quote.${session}`;
const known = new Map<string, Passage | null>();
const listeners = new Set<() => void>();
function quoteOf(session: string): Passage | null {
  if (!known.has(session)) known.set(session, storage.get<Passage | null>(keyOf(session), null));
  return known.get(session)!;
}
export function setQuote(session: string, quote: Passage | null): void {
  known.set(session, quote);
  if (quote) storage.set(keyOf(session), quote);
  else storage.remove(keyOf(session));
  for (const listener of listeners) listener();
}
const subscribe = (listener: () => void): (() => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const useQuote = (session: string | undefined): Passage | null => useSyncExternalStore(subscribe, () => (session ? quoteOf(session) : null));

const withQuote = ({ quote }: Pick<Passage, 'quote'>, text: string): string => `“${quote}”\n${text}`.trim();

/** The reply box's side of it. */
export function useQuoted(session: string | undefined): {
  /** What is quoted, for over the draft. */
  header: JSX.Element | null;
  sending: boolean;
  send: (text: string, transmit: (text: string) => Promise<boolean>) => Promise<boolean>;
} {
  const quote = useQuote(session), [sending, setSending] = useState(false);
  return {
    sending,
    async send(text, transmit) {
      if (!session || !quote) return transmit(text);
      setSending(true);
      try {
        const accepted = await transmit(withQuote(quote, text));
        // Refused, its words are put back in the box and are still about this.
        if (accepted) setQuote(session, null);
        return accepted;
      } finally {
        setSending(false);
      }
    },
    header: session && quote ? (
      <div className="reply-quote">
        <Reply size={16} aria-hidden />
        <span>“{quote.quote}”</span>
        <button type="button" disabled={sending} aria-label="Remove quote" title="Remove quote" onClick={(event) => { spendTap(event); setQuote(session, null); }}><X size={17} aria-hidden /></button>
      </div>
    ) : null,
  };
}

/*
 * Until 28 December 2026 the letter had a field with a draft of its own, and each quote had one too. What was left in
 * those is still the user's.
 */
type Paused = Passage & { begun: number };
const draftKey = (id: string): string => `composer-draft-${id}`;
const letterOf = (session: string): string => `${session}.letter`;
const pausedKey = (session: string): string => `lattice.reply.paused.${session}`;
const pausedId = (session: string, { id, at, begun }: Paused): string => `${session}.reply.${id}.${at}.${begun}`;

/** What was being written on the letter goes to the reply box when that is empty. Before the box is drawn. */
export function moveLetterDraft(session: string): void {
  const letter = letterOf(session);
  if (!hasDraft(letter) || hasDraft(session) || quoteOf(session)) return;
  storage.set(draftKey(session), storage.get(draftKey(letter), ''));
  if (hasDraft(session)) storage.remove(draftKey(letter));
}

/** The next of the others, as it would be sent. The user adds it, so that nothing is sent they had not seen in the box. */
export function earlierDraft(session: string): { text: string; forget: () => void } | null {
  const letter = letterOf(session);
  if (hasDraft(letter)) return { text: storage.get(draftKey(letter), ''), forget: () => { storage.remove(draftKey(letter)); } };
  const paused = storage.get<Paused[]>(pausedKey(session), []).filter((each) => hasDraft(pausedId(session, each))), last = paused.at(-1);
  if (!last) return null;
  const key = draftKey(pausedId(session, last));
  return { text: withQuote(last, storage.get(key, '')), forget: () => { storage.remove(key); storage.set(pausedKey(session), paused.slice(0, -1)); } };
}
