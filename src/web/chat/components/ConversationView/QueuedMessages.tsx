import React, { type JSX, type RefObject, useLayoutEffect, useRef, useState } from 'react';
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
          {pm.unsettled && <UnsettledCommand sessionId={pm.inputEvent.sessionId} inboxId={pm.unsettled} />}
          {/* Otherwise only a message that could not be handed over says anything. */}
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

const CHOICE = 'rounded px-1.5 py-0.5 text-accent hover:bg-surface-2 disabled:text-fg-3';

/**
 * Under a command that may already have run: Lattice could not tell, so it
 * asks rather than run it twice. The session's own events take the line, or
 * the message, away once the user has chosen.
 */
function UnsettledCommand({ sessionId, inboxId }: { sessionId: string; inboxId: string }): JSX.Element {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const decide = async (as: 'send' | 'remove'): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/harness/${encodeURIComponent(sessionId)}/unsettled/${encodeURIComponent(inboxId)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ as }),
      });
      if (!response.ok) throw new Error((await response.json().catch(() => null) as { error?: string } | null)?.error ?? `the server answered ${response.status}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };
  return (
    <div data-testid="unsettled-command" className="mb-1 flex flex-wrap items-center justify-end gap-x-1 text-[11px] leading-[1.4] text-fg-2">
      <span className="mr-1">This may already have run, so it was not sent again</span>
      <button type="button" className={CHOICE} disabled={busy} onClick={() => void decide('send')}>Send again</button>
      <button type="button" className={CHOICE} disabled={busy} onClick={() => void decide('remove')}>Remove</button>
      {error && <span className="w-full text-right text-rose-400">{error}</span>}
    </div>
  );
}
