/**
 * What somebody's journal may be written from (types/journal.ts): each
 * assignment a worker was sent on in a project, with what they were asked and
 * what they reported, in the order it happened.
 *
 * It reads the messages and reports alone, a few rows at a time by their
 * place in the log, and never a whole session. Sessions made only to check
 * something have no journal.
 */
import type Database from 'better-sqlite3';
import { seqsOfTypes } from '../../session-history/repository.js';
import { DatabaseProvider } from '../infrastructure/database-provider.js';
import { humanTextOfInput } from '../insights/human-input.js';
import { userName } from '../user-profile.js';
import { projectOf } from './people.js';
import { dispatchedTasksOf } from './sender-identity.js';
import { workerReportTimes } from './worker-events.js';

/** The message that brings somebody new work is kept up to 53ms before the note that they have it (169 of them, December 2026). */
const GIVING = 1_000;
const db = (): Database.Database => DatabaseProvider.getInstance().getDb();

/** An assignment, by the session and when it was given. The same as `Experience` has them. */
export interface Assignment { conversationId: string; characterId: string; project: string; coordinator: string; from: number; to: number | null; title: string; archived: boolean }
export interface Report { seq: number; at: number; text: string }
export interface Told { at: number; by: 'user' | 'coordinator' | 'colleague'; sender: string | null; text: string }

interface Sitting { id: string; characterId: string; at: number; above: string; archived: number }

/** Everybody somebody of the cast works for. */
export const coordinators = (): string[] => db().prepare('SELECT DISTINCT c.picked_up_from FROM character_sittings s JOIN conversations c ON c.conversation_id = s.conversation_id WHERE c.picked_up_from IS NOT NULL').pluck().all() as string[];

/** Every assignment a coordinator has given to one of the cast, oldest first. */
export function assignments(coordinator: string): Assignment[] {
  const rows = db().prepare(
    `SELECT s.conversation_id AS id, s.character_id AS characterId, s.began_at AS at, c.picked_up_from AS above, COALESCE(i.archived, 0) AS archived
       FROM conversations c JOIN character_sittings s ON s.conversation_id = c.conversation_id LEFT JOIN sessions i ON i.session_id = s.conversation_id
       LEFT JOIN sessions a ON a.session_id = c.picked_up_from
      WHERE c.picked_up_from = ? AND COALESCE(i.created_hidden, 0) = 0 AND COALESCE(a.created_hidden, 0) = 0`,
  ).all(coordinator) as Sitting[], project = projectOf(coordinator);
  return rows.flatMap(({ id, characterId, at, above, archived }): Assignment[] => {
    const given = dispatchedTasksOf(id);
    return given.map(({ at: from, task }, i) => ({
      conversationId: id, characterId, project, coordinator: above, title: task, archived: archived === 1,
      // As `experienceOf` has it, so that the two can be told to be the same.
      from: i === 0 ? Math.min(at, from) : from, to: given[i + 1]?.at ?? null,
    }));
  }).sort((a, b) => a.from - b.from);
}

/** The reports on it, oldest first, without their words. */
export const reportsOn = ({ conversationId, from, to }: Assignment, times: ReturnType<typeof workerReportTimes>): { seq: number; at: number }[] =>
  (times.get(conversationId) ?? []).filter(({ at }) => at >= from && (to === null || at < to));

export function reportTexts(coordinator: string, seqs: readonly number[]): Report[] {
  const rows = db().prepare(
    `SELECT seq, timestamp AS at, COALESCE(json_extract(data, '$.text'), json_extract(data, '$.question')) AS text FROM harness_events
      WHERE session_id = ? AND seq IN (SELECT value FROM json_each(?)) ORDER BY seq`,
  ).all(coordinator, JSON.stringify(seqs)) as { seq: number; at: number; text: string | null }[];
  return rows.flatMap(({ text, ...each }) => (text?.trim() ? [{ ...each, text: text.trim() }] : []));
}

/** What they were asked and told on it, oldest first, by whoever they work for, the user and their colleagues. */
export function toldOn({ conversationId, coordinator, from, to }: Assignment, first: boolean): Told[] {
  const until = to ?? Number.MAX_SAFE_INTEGER, told: Told[] = [];
  if (first) {
    const brief = db().prepare('SELECT initial_prompt FROM conversations WHERE conversation_id = ?').pluck().get(conversationId) as string | null | undefined;
    if (brief?.trim()) told.push({ at: from, by: 'coordinator', sender: coordinator, text: brief.trim() });
  }
  for (const { at, sender, text } of db().prepare(`SELECT created_at AS at, sender, text FROM session_inbox WHERE session_id = ? AND source = 'agent' ORDER BY created_at`).all(conversationId) as { at: string; sender: string | null; text: string }[]) {
    const when = Date.parse(at) + GIVING;
    if (when >= from && when < until && text.trim()) told.push({ at: when, by: sender === coordinator ? 'coordinator' : 'colleague', sender, text: text.trim() });
  }
  for (const { at, text } of db().prepare(`SELECT timestamp AS at, json_extract(data, '$.text') AS text FROM harness_events WHERE session_id = ? AND seq IN (${seqsOfTypes('session_id = ?', ['input:sent'])})`).all(conversationId, conversationId, 'input:sent') as { at: number; text: string | null }[]) {
    const words = at >= from && at < until && text ? humanTextOfInput(text, userName()) : null;
    if (words) told.push({ at, by: 'user', sender: null, text: words });
  }
  return told.sort((a, b) => a.at - b.at);
}
