/** What has really passed between the coordinator and its workers while somebody watched, from the conversation's own log. */
import type { SessionEvent } from '@liggi/agent-ui-harness/protocol';
import type { News } from './company';

/** A message to a worker, whether or not it is for something new. What starts one has them come by boat or shuttle instead. */
const KINDS: Partial<Record<string, News['kind']>> = { 'worker:reported': 'report', 'worker:answered': 'brief', 'worker:reassigned': 'brief' };
/** Enough for everyone in the picture at once. The painter takes each of them only once. */
const LATEST = 12;

/** `looks` is who each worker is to look at. Anyone without a place in the picture has nobody to be drawn as. */
export function newsFrom(events: readonly SessionEvent[], looks: ReadonlyMap<string, number>, since: number): News[] {
  const out: News[] = [];
  for (let i = events.length - 1; i >= 0 && out.length < LATEST; i--) {
    const { seq, timestamp, type, data } = events[i];
    if (timestamp < since) break;
    const kind = KINDS[type], who = kind && looks.get((data as { worker: string }).worker);
    if (kind && who !== undefined) out.unshift({ seq, kind, who });
  }
  return out;
}
