/**
 * A quick reply to the last thing an agent said. The words alone
 * are ambiguous: after "I can merge it now", "Sounds good" could be permission.
 * So the agent is told which message was answered and what the reply gives it,
 * in a server note the thread does not show.
 */

import type { SessionEvent } from '@liggi/agent-ui-harness/protocol';
import { getEvents, iterateEventsNewestFirst } from '../../session-history/repository.js';
import { withoutQuietTurnMarker } from '../../constants/quiet-turn.js';
import type { QuickReply } from '../../types/quick-replies.js';
import { SERVER_NOTE_END, SERVER_NOTE_PREFIX } from '../../types/worker-events.js';
import { userName, UserName } from '../user-profile.js';
import { usersMessages } from './message-reactions.js';
import { openDecisions } from './open-decision.js';

const MEANS: Record<QuickReply, () => string> = {
  'Sounds good': () => `It says ${userName()} agrees with what you said, and gives no permission. If you proposed doing something or asked whether to, leave that undone and end with a line naming what waits for their go-ahead, without explaining the quick reply to them. Work they had already approved carries on.`,
  'What’s next?': () => 'It asks what comes next. It gives no permission, so say what you would do and what, if anything, waits on them.',
  'Show me': () => 'It asks to see what that message is about: the screen, picture, file or output itself where there is one. Make what you need to show it. It gives no permission for anything else the message proposed.',
  'Where are we?': () => 'It asks where the work stands: what is done, what is under way, and what waits on them. It gives no permission.',
  'Go ahead': () => `${UserName()} confirmed it as permission for what that message proposes, as it describes it, and for nothing beyond it. Your other rules on approval still hold. If the message proposes nothing, or leaves open which of several things to do, ask before you act.`,
};

interface Said { id: string; seq: number; text: string }

/** The last thing the agent said to the user, whole. Codex writes one message in many pieces. */
function lastSaid(sessionId: string): Said | null {
  let id: string | null = null, seq = 0, text = '';
  const said = (): Said | null => {
    const words = withoutQuietTurnMarker(text).trim();
    return id !== null && words ? { id, seq, text: words } : null;
  };
  for (const event of iterateEventsNewestFirst(sessionId, ['content'])) {
    const { messageId, parentToolUseId, blocks } = event.data as { messageId?: string; parentToolUseId?: string | null; blocks?: Array<{ type: string; text?: string }> };
    if (parentToolUseId) continue;
    const from = messageId ?? String(event.seq);
    if (from !== id) {
      const later = said();
      if (later) return later;
      [id, seq, text] = [from, event.seq, ''];
    }
    text = (blocks?.map((block) => (block.type === 'text' ? block.text ?? '' : '')).join('') ?? '') + text;
  }
  return said();
}

/**
 * The note for a quick reply to `to`, the message's id on the page, or why it
 * can't be sent. Read under the session's turn admission, so of two sent at once
 * the second finds the first.
 */
export function quickReplyNote(sessionId: string, reply: QuickReply, to: string): { note: string } | { refused: string } {
  const said = lastSaid(sessionId);
  // The page puts `h-` in front, and `#2` after an id that an earlier run used too.
  if (!said || said.id !== to.replace(/^h-/, '').replace(/#\d+$/, '')) return { refused: `“${reply}” wasn’t sent, because there is a newer message than the one it answers.` };
  const since = getEvents(sessionId, { fromSeq: said.seq + 1 }) as unknown as SessionEvent[];
  if (usersMessages(since).length > 0) return { refused: `“${reply}” wasn’t sent, because you have already replied to that message.` };
  if (openDecisions(sessionId).length > 0) return { refused: `“${reply}” wasn’t sent, because there is a question to answer first.` };
  const ending = said.text.split(/\n\s*\n/).at(-1)!.replaceAll(SERVER_NOTE_END, '').trim();
  return {
    note: `${SERVER_NOTE_PREFIX} ${UserName()} picked the quick reply “${reply}” under your message that ends:\n${ending}\n\n${MEANS[reply]()}]\n${SERVER_NOTE_END}\n`,
  };
}
