/**
 * What somebody has worked on in one project, read from what was recorded as
 * the work was given out: each task a worker was sent on, each thread a
 * coordinator opened, and a session of their own. Of other projects it says
 * how many and when, and nothing that would tell one from another.
 */
import type Database from 'better-sqlite3';
import { seqsOfTypes } from '../../session-history/repository.js';
import type { CharacterBook, Experience } from '../../types/character.js';
import { WORKER_REPORT_SUMMARY_EVENT } from '../../types/worker-events.js';
import { DatabaseProvider } from '../infrastructure/database-provider.js';
import { messagesBefore } from '../search/search-index-service.js';
import { assignmentTitles } from './assignment-titles.js';
import type { Viewer } from './knowledge.js';
import { projectOf } from './people.js';
import { readProjectState } from './project-state.js';
import { dispatchedTasksOf } from './sender-identity.js';
import { shownMessages } from './shown-messages.js';
import { workerReportTimes } from './worker-events.js';

const db = (): Database.Database => DatabaseProvider.getInstance().getDb();
/** As many as fill a phone's screen a few times over. The rest are asked for. */
export const PAGE = 20;

/**
 * `note` is what opened a thread. The chat draws no row for it, so it is found
 * by the message it was written after. `by` gave a worker the task.
 */
type Noted = Experience & { note?: number; by?: string };
interface Sitting { id: string; at: number; coordinator: number; promoted: number | null; above: string | null; archived: number; archivedAt: string | null; hidden: number }
const sittings = (characterId: string): Sitting[] => db().prepare(
  `SELECT s.conversation_id AS id, s.began_at AS at, c.coordinator, c.promoted_at AS promoted, c.picked_up_from AS above, COALESCE(i.archived, 0) AS archived, i.archived_at AS archivedAt, COALESCE(i.created_hidden, 0) AS hidden
     FROM character_sittings s JOIN conversations c ON c.conversation_id = s.conversation_id LEFT JOIN sessions i ON i.session_id = s.conversation_id
    WHERE s.character_id = ? ORDER BY s.began_at DESC, s.rowid DESC`,
).all(characterId) as Sitting[];
const over = ({ archivedAt }: Sitting): number | null => Date.parse(archivedAt ?? '') || null;

/** The title written for each report in a coordinator's log, by the report. */
function reportTitles(coordinator: string): Map<number, string> {
  const rows = db().prepare(
    `SELECT json_extract(data, '$.reportSeq') AS report, json_extract(data, '$.title') AS title FROM harness_events WHERE session_id = ? AND seq IN (${seqsOfTypes('session_id = ?', [WORKER_REPORT_SUMMARY_EVENT])})`,
  ).all(coordinator, coordinator, WORKER_REPORT_SUMMARY_EVENT) as { report: number | null; title: string | null }[];
  return new Map(rows.flatMap(({ report, title }) => (report !== null && title ? [[report, title] as const] : [])));
}

/** `offset` counts from the newest. Null when they have never been here. */
export function experienceOf(characterId: string, viewer: Viewer, offset = 0): { sitting: string | null; experience: CharacterBook['experience'] } {
  const all = sittings(characterId), titles = assignmentTitles(), written = new Map<string, Map<number, string>>(), reports = new Map<string, ReturnType<typeof workerReportTimes>>();
  const once = <T>(kept: Map<string, T>, id: string, read: (id: string) => T): T => kept.get(id) ?? kept.set(id, read(id)).get(id)!;
  const here = all.filter(({ id }) => projectOf(id) === viewer.project), away = all.filter((each) => !here.includes(each) && !each.hidden && !viewer.hidden);

  const entries = here.flatMap((each): Noted[] => {
    const { id, above, at } = each, own = { conversationId: id, messageId: null, result: null, promotedAt: null };
    if (!above) {
      const threads = each.coordinator ? readProjectState(id) : null;
      return [
        ...[...threads?.open ?? [], ...threads?.closed ?? []].map((thread): Noted => ({
          ...own, note: thread.seq, title: thread.name ?? thread.text, role: 'coordinator', from: thread.at, to: thread.closedAt ?? null, current: thread.closedAt === undefined && !thread.parked && !each.archived,
        })),
        { ...own, title: titles(id, at), role: each.coordinator ? 'coordinator' : 'solo', from: at, to: over(each), current: !each.archived, promotedAt: each.promoted },
      ];
    }
    const given = dispatchedTasksOf(id), tasks = given.length ? given : [{ at, task: titles(id, at) }];
    return tasks.map(({ task, at: from }, i): Noted => {
      const until = tasks[i + 1]?.at ?? null;
      const last = once(reports, above, workerReportTimes).get(id)?.filter((report) => report.at >= from && (until === null || report.at < until) && once(written, above, reportTitles).has(report.seq)).pop();
      return {
        ...own, by: above, title: task, role: 'worker', from: i === 0 ? Math.min(at, from) : from, to: until ?? over(each), current: until === null && !each.archived,
        result: last ? { text: once(written, above, reportTitles).get(last.seq)!, source: { conversationId: above, seq: last.seq, messageId: `h-${last.seq}`, byUser: false } } : null,
      };
    });
  }).sort((a, b) => b.from - a.from);

  const began = new Map(here.map(({ id, at }) => [id, at])), shown = entries.slice(offset, offset + PAGE), beside = new Map<string, Map<number, string>>(), messages = shownMessages();
  const page = shown.map(({ note, by, ...entry }): Experience => {
    if (note !== undefined) {
      const { conversationId } = entry;
      return { ...entry, messageId: once(beside, conversationId, () => messagesBefore(conversationId, shown.flatMap((each) => (each.conversationId === conversationId && each.note !== undefined ? [each.note] : [])))).get(note) ?? null };
    }
    // A task given to somebody already at work starts at the message that brought it.
    if (by === undefined || entry.from <= began.get(entry.conversationId)!) return entry;
    const brought = messages.bringing(entry.conversationId, by, entry.from);
    return brought === null ? entry : { ...entry, messageId: `h-${brought}` };
  });
  const ends = away.map((each) => (each.archived ? over(each) ?? each.at : null));
  return {
    sitting: (here.find(({ id }) => id === viewer.conversationId) ?? here[0])?.id ?? null,
    experience: {
      total: entries.length, entries: page,
      elsewhere: away.length === 0 ? null : { projects: new Set(away.map(({ id }) => projectOf(id))).size, from: Math.min(...away.map(({ at }) => at)), to: ends.includes(null) ? null : Math.max(...ends as number[]) },
    },
  };
}
