import type { WorkerReportedData } from '@/types/worker-events';
import { linesOf } from '../components/Visualiser/Talk/exchange';
import type { RenderItem } from '../hooks/useHarnessSession';

/** The time of the last thing the agent has said or asked so far, or 0. A reply still being written moves it on with every word. */
export function newestSaid(items: readonly RenderItem[]): number {
  return Math.max(0, ...linesOf(items, []).filter(({ by }) => by === 'them').map(({ message }) => Date.parse(message.timestamp)));
}

/**
 * The time of the newest thing in a conversation for somebody to read: anything
 * said, sent, reported or asked, or 0. An agent's steps between its words don't
 * count, nor do events the thread doesn't show.
 */
export function newestIn(items: readonly RenderItem[]): number {
  let newest = newestSaid(items);
  for (const item of items) {
    if (item.kind !== 'message' || item.message.type === 'assistant' || item.message.parentToolUseId) continue;
    if ((item.message.workerEvent?.data as WorkerReportedData | undefined)?.quietRepeat) continue;
    newest = Math.max(newest, Date.parse(item.message.timestamp));
  }
  return newest;
}
