/**
 * Taking the reader to one message of the open conversation, however far back
 * it is. A target names the message as the chat renders it (`data-message-id`,
 * `h-<provider message id>` or `h-<event seq>`) and, when known, the seq of its
 * first event, so history can be paged back until it is loaded.
 *
 * Inside a conversation, call `useMessageJump().jumpToMessage(target)`; from
 * anywhere else link to `messageHref(conversationId, target)`, which
 * ConversationView reads on arrival.
 */

import { createContext, useContext } from 'react';

export interface MessageTarget {
  messageId: string;
  /** Seq of the message's first event; without it only loaded messages are found. */
  seq?: number;
}

export type JumpResult = 'shown' | 'missing';

export interface MessageJumpApi {
  jumpToMessage: (target: MessageTarget) => Promise<JumpResult>;
}

export const MessageJumpContext = createContext<MessageJumpApi>({
  jumpToMessage: async () => 'missing',
});

export function useMessageJump(): MessageJumpApi {
  return useContext(MessageJumpContext);
}

/** A link that opens a conversation at one message. */
export function messageHref(conversationId: string, target: MessageTarget): string {
  const params = new URLSearchParams({ message: target.messageId });
  if (target.seq !== undefined) params.set('seq', String(target.seq));
  return `/c/${encodeURIComponent(conversationId)}?${params.toString()}`;
}

/** The target a conversation URL names, if any. */
export function readMessageTarget(search: string): MessageTarget | null {
  const params = new URLSearchParams(search);
  const messageId = params.get('message');
  if (!messageId) return null;
  const seq = Number(params.get('seq'));
  return Number.isInteger(seq) && seq > 0 ? { messageId, seq } : { messageId };
}

/** A link that opens a conversation at a question still open in it, however much has been said since. */
export function questionHref(conversationId: string, questionId: string): string {
  return `/c/${encodeURIComponent(conversationId)}?${new URLSearchParams({ question: questionId }).toString()}`;
}

/** The same search string without the message or question it names, for replacing the URL once it is used. */
export function withoutMessageTarget(search: string): string {
  const params = new URLSearchParams(search);
  params.delete('message');
  params.delete('seq');
  params.delete('question');
  const rest = params.toString();
  return rest ? `?${rest}` : '';
}
