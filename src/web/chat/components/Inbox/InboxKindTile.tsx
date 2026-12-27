/**
 * What an Inbox item asks of the user, as a tinted tile the size of a Jobs
 * state cube: a play mark for a go-ahead, a fork for a decision, an eye for a
 * review, a key for access, a question mark for information, a speech
 * bubble for a message awaiting a reply; rose for a
 * failure, amber for a stall, emerald once answered. The kind word beside it
 * on a row or card takes the same ink.
 */

import type { CSSProperties, JSX } from 'react';
import { CalendarCheck2, Check, CircleHelp, Clock3, Eye, GitFork, GitPullRequest, KeyRound, Loader2, MessageSquareReply, Play, X, type LucideIcon } from 'lucide-react';
import type { InboxItem } from '@/types/inbox-feed';
import { requestKindOf } from './inbox-view';
import { ink } from '@liggi/agent-ui-toolkit';
import './inbox-kind-tile.css';

/** A kind's icon and its one colour; the tile's fill and ring are derived from the ink (inbox-kind-tile.css). */
type Look = { icon: LucideIcon; ink: string; quiet?: boolean };

const LOOKS = {
  'go-ahead': { icon: Play, ink: ink('#7dd3fc') },
  decision: { icon: GitFork, ink: ink('#c4b5fd') },
  review: { icon: Eye, ink: ink('#a5b4fc') },
  access: { icon: KeyRound, ink: ink('#5eead4') },
  info: { icon: CircleHelp, ink: ink('#cbd5e1'), quiet: true },
  reply: { icon: MessageSquareReply, ink: ink('#cbd5e1'), quiet: true },
  failed: { icon: X, ink: ink('#fda4af') },
  pr: { icon: GitPullRequest, ink: ink('#fda4af') },
  stalled: { icon: Clock3, ink: ink('#fcd34d') },
  checkin: { icon: CalendarCheck2, ink: ink('#cbd5e1'), quiet: true },
  working: { icon: Loader2, ink: ink('#94a3b8'), quiet: true },
  answered: { icon: Check, ink: ink('#6ee7b7') },
} satisfies Record<string, Look>;

export type InboxLook = keyof typeof LOOKS;

export function inboxLook(item: InboxItem, answered = false): InboxLook {
  if (answered) return 'answered';
  if (item.working) return 'working';
  switch (item.kind) {
    case 'failing-pr': return 'pr';
    case 'failed-run': return 'failed';
    case 'plugin': return item.requestKind ?? (item.glyph === 'failed' ? 'failed' : item.glyph === 'waiting' ? 'stalled' : 'checkin');
    case 'decision': return requestKindOf(item) ?? 'decision';
  }
}

/** The ink an item's kind word takes, matching its tile. */
export function inboxInk(item: InboxItem, answered = false): string {
  return LOOKS[inboxLook(item, answered)].ink;
}

export function InboxKindTile({ item, answered = false, size = 34 }: { item: InboxItem; answered?: boolean; size?: number }): JSX.Element {
  const look = inboxLook(item, answered);
  const { icon: Icon, ink: colour, quiet }: Look = LOOKS[look];
  return (
    <span
      aria-hidden="true"
      data-inbox-tile={look}
      data-small={size <= 26 ? '' : undefined}
      data-quiet={quiet ? '' : undefined}
      className="inbox-kind-tile flex shrink-0 select-none items-center justify-center"
      style={{ width: size, height: size, '--ink': colour } as CSSProperties}
    >
      <Icon size={Math.round(size * 0.44)} strokeWidth={look === 'go-ahead' ? 2 : 1.8} className={look === 'working' ? 'animate-spin [animation-duration:2.4s]' : undefined} />
    </span>
  );
}
