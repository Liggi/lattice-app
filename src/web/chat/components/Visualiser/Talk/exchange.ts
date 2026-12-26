/**
 * What the user and whoever the conversation is with have said to each other,
 * for a scene to show. Every line is one of the conversation's own events:
 * nothing here is made up for the picture.
 */
import { useCallback, useMemo, useState } from 'react';
import type { SessionEvent, TurnEndData } from '@liggi/agent-ui-harness/protocol';
import { withoutQuietTurnMarker } from '@/constants/quiet-turn';
import type { DecisionAskedData } from '@/types/decisions';
import type { PendingInput, RenderItem } from '../../../hooks/useHarnessSession';
import type { ChatMessage } from '../../../types';
import { hasVisibleText } from '../../../utils/blank-text';
import type { LetterReply } from './Reply';

export interface Line {
  id: string;
  by: 'you' | 'them';
  message: ChatMessage;
  /** The user's own that hasn't been read, and why if it couldn't be handed over. */
  waits?: { why: string | null };
  ask?: DecisionAskedData;
}
/** One this page has sent. `line` is its place in the conversation, once Lattice has it. `midLetter` is a reply sent with more of their words still below. */
export interface Outgoing { key: number; text: string; after: number; accepted: boolean; line?: string; midLetter?: boolean }

const spoken = new WeakMap<ChatMessage, ChatMessage | null>();
/** Only the words of a message, without the steps it took between them. */
function wordsOf(message: ChatMessage): ChatMessage | null {
  let it = spoken.get(message);
  if (it !== undefined) return it;
  if (typeof message.content === 'string') it = hasVisibleText(message.content) ? message : null;
  else {
    const text = message.content.filter((block) => block.type === 'text' && 'text' in block && hasVisibleText(String(block.text)));
    it = text.length === 0 ? null : text.length === message.content.length ? message : { ...message, content: text };
  }
  spoken.set(message, it);
  return it;
}

export function linesOf(items: readonly RenderItem[], pending: readonly PendingInput[]): Line[] {
  const lines = items.flatMap((item): Line[] => {
    if (item.kind !== 'message' || item.message.parentToolUseId) return [];
    const { message } = item, { type } = message, id = message.messageId || message.id;
    if (message.systemSubtype === 'decision' && message.decision) return [{ id, by: 'them', message, ask: message.decision }];
    if (type === 'user' && !message.attribution && !message.sideQuestion) return [{ id, by: 'you', message }];
    const words = type === 'assistant' ? wordsOf(message) : null;
    return words ? [{ id, by: 'them', message: words }] : [];
  });
  for (const { inputEvent, text, attachments, pastes, undeliverable, attribution } of pending) {
    if (attribution) continue;
    const id = `h-${inputEvent.seq}`, body = { type: 'text', text: text ?? '' } as const;
    lines.push({ id, by: 'you', waits: { why: undeliverable }, message: { id, messageId: id, type: 'user', content: attachments?.length ? [...attachments, body] : body.text, timestamp: new Date(inputEvent.timestamp).toISOString(), pastes } });
  }
  // An answer is handed over in Lattice's words. For an instant that is here too, waiting or read, before the event that hides it.
  const answers = lines.flatMap(({ message }) => (message.decisionAnswer ? [textOf(message)] : []));
  if (answers.length === 0) return lines;
  return lines.filter(({ by, message }) => {
    const text = by === 'you' && !message.decisionAnswer ? textOf(message) : '';
    return !(/ (answered your question|changed their answer to your question) "/.test(text) && answers.some((answer) => text.endsWith(`: ${answer}`)));
  });
}

const seqOf = ({ id }: Line): number => Number(/^h-(\d+)/.exec(id)?.[1] ?? -1);
export const textOf = ({ content }: ChatMessage): string => (typeof content === 'string' ? content : content.map((block) => (block.type === 'text' && 'text' in block ? String(block.text) : '')).join('\n').trim());

/**
 * Whether they have read the user's last message and chosen to say nothing, by ending the turn on the marker Lattice
 * hides. Not so if anything has failed or been stopped since that message, or a turn ended with no words at all.
 */
export function keptQuiet(events: readonly SessionEvent[], lines: readonly Line[]): boolean {
  const last = lines.filter(({ waits }) => !waits).at(-1);
  if (last?.by !== 'you') return false;
  const sent = seqOf(last);
  let quiet = false, words = '', from: string | undefined, stopped = false;
  for (const event of events) {
    if (event.seq < sent) continue;
    if (event.type === 'run:error') return false;
    if (event.type === 'input:sent' || event.type === 'run:start') { quiet = false; words = ''; }
    // An idle agent is put away some minutes after its turn, which stops nothing.
    else if (event.type === 'stop:requested') stopped ||= (event.data as { reason?: string } | null)?.reason !== 'idle_timeout';
    else if (event.type === 'content') {
      const { messageId, blocks, parentToolUseId } = event.data as { messageId?: string; blocks?: { type: string; text?: string }[]; parentToolUseId?: string | null };
      if (parentToolUseId) continue;
      quiet = false;
      const text = blocks?.map((block) => (block.type === 'text' ? block.text ?? '' : '')).join('') ?? '';
      // Codex writes the marker in two pieces of one message.
      if (text) words = messageId !== undefined && messageId === from ? words + text : text;
      if (text) from = messageId;
    } else if (event.type === 'turn:end') {
      const { error, compact } = (event.data ?? {}) as TurnEndData;
      if (stopped || error) return false;
      // Compacting falls inside a turn.
      if (compact) continue;
      quiet = words !== '' && !hasVisibleText(withoutQuietTurnMarker(words));
      words = '';
      from = undefined;
    }
  }
  return quiet;
}

export interface Exchange {
  /** Answers one sentence of theirs. Not there while a question waits. */
  reply?: LetterReply;
  lines: Line[];
  /** They chose not to answer the user's last message. */
  quiet: boolean;
  outgoing: Outgoing[];
  /** Why the last message didn't go, once its words are back in the reply box. */
  refused: string | null;
  open: boolean;
  /** Opens at the end of the last message, or where it was left, unless it is for the question that is waiting. */
  setOpen: (open: boolean, at?: 'question') => void;
  at: 'question' | null;
  /** The time of the newest thing in the conversation: a place in it is kept until there is anything newer. */
  newest: number;
  /** They have come over to talk. Kept here, so that a look at Chat doesn't send them away. */
  met: boolean;
  setMet: (met: boolean) => void;
}

/** `on` is whether the conversation is had in the picture. Without it there is no exchange, and the chat and everything round the reply box stay as they are. */
export function useExchange({ on, newest, items, pending, events, error }: { on: boolean; newest: number; items: readonly RenderItem[]; pending: readonly PendingInput[]; events: readonly SessionEvent[]; error: string | null }): {
  exchange: Exchange | null;
  /** Follows a message from the moment it is sent. */
  follow: (text: string, sent: Promise<boolean>, midLetter?: boolean) => void;
} {
  const [open, setIsOpen] = useState(false);
  const [at, setAt] = useState<'question' | null>(null);
  const setOpen = useCallback((next: boolean, to?: 'question') => { setIsOpen(next); setAt(to ?? null); }, []);
  const [met, setMet] = useState(false);
  const [sent, setSent] = useState<Outgoing[]>([]);
  const [failed, setFailed] = useState(false);
  const last = events.at(-1)?.seq ?? 0;
  const lines = useMemo(() => (on ? linesOf(items, pending) : []), [on, items, pending]);
  const quiet = useMemo(() => on && keptQuiet(events, lines), [on, events, lines]);
  const outgoing = useMemo(() => {
    const taken = new Set<string>();
    return sent.flatMap((each) => {
      const line = lines.find((one) => one.by === 'you' && seqOf(one) > each.after && !taken.has(one.id) && textOf(one.message).endsWith(each.text));
      if (line) taken.add(line.id);
      // Accepted, and nowhere to be seen under these words: a command, say. It has gone all the same.
      return line || !each.accepted ? [{ ...each, line: line?.id }] : [];
    });
  }, [sent, lines]);
  const follow = useCallback((text: string, answer: Promise<boolean>, midLetter?: boolean) => {
    const key = performance.now();
    setFailed(false);
    setOpen(true);
    setSent((now) => [...now.slice(-8), { key, text: text.trim(), after: last, accepted: false, midLetter }]);
    void answer.catch(() => false).then((accepted) => {
      setSent((now) => (accepted ? now.map((each) => (each.key === key ? { ...each, accepted } : each)) : now.filter((each) => each.key !== key)));
      if (accepted) return;
      setFailed(true);
      // It opened for this one, which didn't go.
      if (!open) setOpen(false);
    });
  }, [last, open, setOpen]);
  const refused = failed ? error : null;
  const exchange = useMemo(() => (on ? { lines, quiet, outgoing, refused, open, setOpen, at, newest, met, setMet } : null), [on, lines, quiet, outgoing, refused, open, setOpen, at, newest, met]);
  return { exchange, follow };
}
