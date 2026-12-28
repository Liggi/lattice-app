/**
 * What the bubble over whoever the conversation is with shows, from the steps
 * it is taking. Anything unclear shows nothing. Its workers' bubbles come from
 * theirs, which the server reads: see `utils/worker-stations.ts`.
 */

import type { SessionEvent } from '@liggi/agent-ui-harness/protocol';
import { settle, stepActivity, toolKinds, type Activity } from '@/utils/work-activity';
import { blocksOf, meantBy, type Gestured } from '@/utils/work-gestures';
import type { Activity as Shown } from '../Crew/actors';

type Block = { type: string; id?: string; tool_use_id?: string; name?: string; input?: unknown };
/** A long turn is read again with each new event, and working out a step is the slow part. */
const known = new WeakMap<Block, { activity: Activity | undefined }>();
function activityIn(block: Block): Activity | undefined {
  let found = known.get(block);
  if (!found) known.set(block, found = { activity: stepActivity(block.name ?? '', block.input) });
  return found.activity;
}

/** A provider tidying its own context ends nothing: the turn goes straight on. */
const startsTurn = ({ type, data }: SessionEvent): boolean => type === 'input:sent' || (type === 'turn:end' && !(data as { compact?: boolean } | undefined)?.compact);

/** What the conversation is on in the turn under way, from the events the page holds. */
export function turnActivity(events: readonly SessionEvent[]): Activity | undefined {
  const steps: (Activity | undefined)[] = [];
  for (let i = events.length - 1; i >= 0; i--) {
    const { type, data } = events[i];
    if (startsTurn(events[i])) break;
    if (type !== 'content') continue;
    const { blocks, parentToolUseId } = data as { blocks?: Block[]; parentToolUseId?: string | null };
    // A subagent's steps are its own.
    if (parentToolUseId) continue;
    for (const block of [...(blocks ?? [])].reverse()) if (block.type === 'tool_use') steps.push(activityIn(block));
  }
  return settle(steps.reverse());
}

/** The painter lets one go that it can't begin on by then (`STALE` in company.ts), so there is no use in looking further back. */
const LATE_MS = 15_000;
const meant = new WeakMap<object, { as: ReturnType<typeof meantBy> }>();
/** The last thing the conversation did that shows in its hands, since `since`. What its workers did comes from the server. */
export function lastGesture(events: readonly SessionEvent[], since: number): Gestured | undefined {
  const from = Math.max(since, (events.at(-1)?.timestamp ?? 0) - LATE_MS);
  for (let i = events.length - 1; i >= 0 && events[i].timestamp >= from; i--) {
    const { timestamp: at } = events[i];
    for (const block of [...blocksOf(events[i])].reverse()) {
      if (block.type !== 'tool_use') continue;
      let means = meant.get(block);
      if (!means) meant.set(block, means = { as: meantBy(block.name ?? '', block.input) });
      if (means.as) return { kind: means.as, at };
    }
  }
  return undefined;
}

/**
 * Whether sending a worker out is still the last thing it did in the turn
 * under way, with nothing else it started then left to come back. It is only
 * the command that sent them that may still be running. A message that brought
 * back a worker who had left sends them out too; one to a worker who was here
 * already doesn't. `returnedAt` is when each last came back.
 */
export function onlySentOut(events: readonly SessionEvent[], returnedAt: ReadonlyMap<string, number>): boolean {
  let sent = false, first = events.length;
  while (first > 0 && !startsTurn(events[first - 1])) first--;
  const back = new Set<string>(), before: Block[] = [], began = events[Math.max(0, first - 1)]?.timestamp ?? 0;
  for (let i = events.length - 1; i >= first; i--) {
    const { type, data } = events[i] as { type: string; data: unknown };
    if (type === 'worker:started' || (type === 'worker:answered' && (returnedAt.get((data as { worker: string }).worker) ?? -1) >= began)) sent = true;
    if (type !== 'content' && type !== 'result') continue;
    const { blocks, parentToolUseId } = data as { blocks?: Block[]; parentToolUseId?: string | null };
    if (parentToolUseId) continue;
    for (const block of [...(blocks ?? [])].reverse()) {
      if (block.type === 'tool_result') back.add(block.tool_use_id ?? '');
      if (block.type !== 'tool_use') continue;
      if (!sent) return false;
      before.push(block);
    }
  }
  const sending = before.find(({ name, input }) => name === 'Bash' && toolKinds(name, input).includes('brief')) ?? before.find(({ name }) => name === 'Bash');
  return sent && before.every((block) => block === sending || back.has(block.id ?? ''));
}

/** What the card says for each, where there are no better words. */
export const ACTIVITY_WORDS: Record<Shown, string> = {
  read: 'Researching', look: 'Investigating', make: 'Making changes', check: 'Checking', direct: 'Directing', weigh: 'Comparing', work: 'Working',
};
