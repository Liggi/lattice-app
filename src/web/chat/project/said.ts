/**
 * What the user and whoever the conversation is with have said to each other,
 * without the steps between. Every line is one of the conversation's own
 * events: nothing here is made up for a view.
 */
import type { DecisionAskedData } from '@/types/decisions';
import type { PendingInput, RenderItem } from '../hooks/useHarnessSession';
import type { ChatMessage } from '../types';
import { hasVisibleText } from '../utils/blank-text';

export interface Line {
  id: string;
  by: 'you' | 'them';
  message: ChatMessage;
  /** The user's own that hasn't been read, and why if it couldn't be handed over. */
  waits?: { why: string | null };
  ask?: DecisionAskedData;
}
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
  for (const { inputEvent, text, attachments, pastes, undeliverable, attribution, unsettled } of pending) {
    if (attribution || unsettled) continue;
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

export const seqOf = ({ id }: Line): number => Number(/^h-(\d+)/.exec(id)?.[1] ?? -1);
export const textOf = ({ content }: ChatMessage): string => (typeof content === 'string' ? content : content.map((block) => (block.type === 'text' && 'text' in block ? String(block.text) : '')).join('\n').trim());
