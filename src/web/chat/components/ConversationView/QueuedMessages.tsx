import React, { type JSX, type RefObject, useLayoutEffect, useRef } from 'react';
import type { PendingInput } from '../../hooks/useHarnessSession';
import { AgentMessage } from '../MessageList/AgentMessage';
import { UserMessageBody, attachmentMedia, isAttachmentBlock } from '../MessageList/MessageItem';
import { QueuePeel } from './queue-peel';

export interface QueuedMessagesProps {
  /** In the order sent; the next message to be taken is first. */
  messages: PendingInput[];
  /** Whether a message the session takes is carried into the thread; off while the session is still loading. */
  peel?: boolean;
}

/**
 * Messages the session has not taken in yet, faded above the composer as they
 * will look in the thread, as the old Lattice showed them. Each drops into the
 * thread when the session reads it; nothing here says when that will be.
 * Another agent's message keeps its closed one-line entry, so a coordinator's
 * backlog cannot cover what the worker is doing, and the stack scrolls inside
 * its own bound rather than pushing the conversation off screen, its edges
 * fading where more is hidden. A message the session takes peels into its
 * place in the thread (`queue-peel.tsx`).
 */
export function QueuedMessages({ messages, peel = false }: QueuedMessagesProps): JSX.Element {
  const queue = useRef<HTMLDivElement | null>(null);
  return (
    <QueuePeel seqs={messages.map((pm) => pm.inputEvent.seq)} active={peel} queue={queue}>
      {messages.length > 0 ? <QueuedList messages={messages} queue={queue} /> : null}
    </QueuePeel>
  );
}

function QueuedList({ messages, queue }: { messages: PendingInput[]; queue: RefObject<HTMLDivElement | null> }): JSX.Element {
  // One the user has just sent is shown at its end, where they stopped writing.
  const last = messages.at(-1), own = last?.attribution ? undefined : last?.inputEvent.seq;
  useLayoutEffect(() => { if (own !== undefined && queue.current) queue.current.scrollTop = queue.current.scrollHeight; }, [own, queue]);
  return (
    <div ref={queue} data-testid="queued-messages" className="w-full max-w-3xl px-4 mb-2 max-h-[30vh] overflow-y-auto tk-scroll-fade">
      {messages.map((pm) => {
        const mediaBlocks = (pm.attachments ?? []).filter(isAttachmentBlock);
        const media = mediaBlocks.length > 0 ? attachmentMedia(mediaBlocks) : undefined;
        return (
        <div key={`pending-${pm.inputEvent.seq}`} data-testid="pending-message" data-pending-seq={pm.inputEvent.seq}>
          <div className="opacity-60">
            {pm.attribution ? (
              <AgentMessage attribution={pm.attribution} text={pm.text} media={media} />
            ) : (
              <div className="flex justify-end w-full my-1">
                <div data-peel className="max-w-[85%] min-w-[100px] has-[[data-solo-emoji]]:min-w-0 rounded-lg bg-surface px-3.5 py-2.5 text-sm leading-[1.55] text-fg">
                  <UserMessageBody text={pm.text ?? ''} pastes={pm.pastes} media={media} />
                </div>
              </div>
            )}
          </div>
          {/* Only a message that could not be handed over says anything. */}
          {pm.undeliverable && (
            <div
              data-testid="pending-message-delivery"
              className={`mb-1 text-[11px] leading-[1.4] text-rose-400 ${pm.attribution ? 'text-left' : 'text-right'}`}
            >
              {`Not delivered — ${pm.undeliverable.replace(/\.$/, '')}. It will be tried again at the next turn.`}
            </div>
          )}
        </div>
        );
      })}
    </div>
  );
}
