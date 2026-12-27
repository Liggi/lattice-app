/** The replies said most often, under the last thing the agent said. Going ahead is confirmed, as it gives permission. */
import { type JSX, useState } from 'react';
import { PERMISSION, QUICK_REPLIES, type QuickReply } from '@/types/quick-replies';
import { REPLY_ICONS } from './icons';
import './quick-reply-row.css';

interface Props {
  /** Who it goes to. */
  name: string;
  /** Says whether it went. */
  send: (reply: QuickReply) => Promise<boolean>;
}

/** Keyed by the message it answers, so a confirmation never carries over to another. */
export function QuickReplyRow({ name, send }: Props): JSX.Element {
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const reply = async (each: QuickReply): Promise<void> => {
    setSending(true);
    if (await send(each).catch(() => false)) return;
    setSending(false);
    setConfirming(false);
  };
  return (
    <div className="quick-row" data-testid="quick-reply-row">
      {/* Both are laid out all along, so that asking moves nothing. */}
      <div className="quick-row__choices" role="group" aria-label="Quick replies" inert={confirming}>
        {QUICK_REPLIES.map((each) => {
          const Icon = REPLY_ICONS[each];
          return (
            <button key={each} type="button" disabled={sending} data-permission={each === PERMISSION || undefined} onClick={() => { if (each === PERMISSION) setConfirming(true); else void reply(each); }}>
              <Icon size={15} aria-hidden />{each}
            </button>
          );
        })}
      </div>
      <div className="quick-row__confirm" role="group" aria-label={`Give ${name} permission to proceed?`} inert={!confirming}>
        <p>Give {name} permission to proceed?</p>
        <button type="button" className="quick-row__send" disabled={sending} onClick={() => void reply(PERMISSION)}>Send “{PERMISSION}”</button>
        <button type="button" className="quick-row__cancel" disabled={sending} onClick={() => setConfirming(false)}>Cancel</button>
      </div>
    </div>
  );
}
