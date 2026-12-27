/**
 * Settling a message steered into a turn whose process died before the turn
 * took it.
 *
 * Claude acknowledges a steered message as soon as its queue holds it
 * (`command_lifecycle: queued`), and only a later `started` says a turn read
 * it. The queue lives in the CLI's memory: a process killed in between — a
 * server restart, a Stop, a crash — takes the message with it, and `--resume`
 * does not bring it back (conv-l7QfLDca1s0J, 2026-09-26: a message queued
 * behind a /compact at 10:51 sat held for 40 minutes while the resumed
 * session ran two turns without it). The inbox rows stay reserved, so
 * nothing ever sends it.
 *
 * What the model read is what Claude wrote to its transcript, and once no
 * process is running that file is final. So when the process is gone, the
 * transcript settles the delivery: it holds a message with the delivery's id
 * or the text it sent, and the rows are marked read; it does not, and the rows
 * go back to the drain. A delivery whose sent text or transcript cannot be
 * found is left held for a person (`debug-held-deliveries.routes.ts`).
 *
 * Codex saves the id a message was sent with as it puts the message into the
 * turn, before the model is asked with it, so its history settles a delivery by
 * id. Its process goes with the server but outlives a session's run, so a
 * message missing from the history goes back only at server start.
 *
 * Claude's file can lack a message it read, and running a command twice can
 * repeat what it did. So a command the user typed goes back only when the file
 * shows Claude still holding it when it stopped, and Claude did not say that it
 * could not save its history. Short of that it is left to the user
 * (`leaveCommandsToUser`). Other messages go back whatever the reason, and
 * after a failed save they say they may have been read already.
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parseJson } from '../../utils/json.js';
import { createLogger } from '../infrastructure/logger.js';
import { getEvent, iterateEventsNewestFirst } from '../../session-history/repository.js';
import { appendCustomHarnessEvent } from '../../harness/harness-custom-events.js';
import { getHarnessSessionManager } from '../../harness/setup.js';
import { INBOX_READ_EVENT, type InboxReadData } from '../../types/inbox.js';
import type { InputDeliveredData } from '../../types/immediate-delivery.js';
import {
  heldInboxReservations,
  isUserCommand,
  leaveCommandsToUser,
  markInboxItemsRead,
  markInboxReservation,
  releaseInboxReservation,
  type InboxRow,
} from './session-inbox.js';

const logger = createLogger('HeldDeliverySettlement');

const TAIL_START_BYTES = 4 * 1024 * 1024;

type Outcome = 'delivered' | 'released' | 'left';

/**
 * Settle every held delivery of `sessionId`, whose process is gone; or, at
 * server start with no session named, of every session. A process the last
 * server left running is still going then, and may have the message in its
 * queue: its file can show the message was read, never that it won't be, so
 * nothing is released. `stillRunning` asks for the same of one session.
 * Never rejects.
 */
export async function settleHeldDeliveries(sessionId?: string, options: { stillRunning?: boolean } = {}): Promise<Record<Outcome, number>> {
  const settled = { delivered: 0, released: 0, left: 0 };
  try {
    const byReservation = new Map<string, InboxRow[]>();
    for (const row of heldInboxReservations(sessionId)) {
      // The others are this server's own, and it hears from the process when a turn takes them.
      if (options.stillRunning && row.reservation_state !== 'uncertain') continue;
      const rows = byReservation.get(row.reserved_by!) ?? [];
      rows.push(row);
      byReservation.set(row.reserved_by!, rows);
    }
    for (const [reservationId, rows] of byReservation) {
      const running = options.stillRunning
        || (sessionId === undefined && getHarnessSessionManager()?.inspect(rows[0].session_id)?.processAlive === true);
      settled[await settleOne(reservationId, rows, { running, serverStart: sessionId === undefined })] += 1;
    }
  } catch (err) {
    logger.error('Settling held deliveries failed', err instanceof Error ? err : new Error(String(err)), { sessionId });
  }
  return settled;
}

async function settleOne(reservationId: string, rows: InboxRow[], { running, serverStart }: { running: boolean; serverStart: boolean }): Promise<Outcome> {
  const sessionId = rows[0].session_id;
  const codex = await findCodexHistory(sessionId);
  if (codex) return settleFromCodex(codex, reservationId, rows, serverStart);
  const sent = sentInput(sessionId, reservationId);
  const transcript = sent ? await findTranscript(sessionId) : null;
  const commands = rows.filter(isUserCommand);
  if (!sent || !transcript) {
    if (running) return 'left';
    leaveCommandsToUser(commands);
    markInboxReservation(reservationId, 'uncertain');
    logger.warn('Held delivery left for a person: its sent text or transcript is not on record', {
      sessionId, reservationId, sentKnown: Boolean(sent), transcript,
    });
    return 'left';
  }
  const since = Date.parse(rows[0].reserved_at ?? rows[0].created_at);
  const lines = await transcriptSince(transcript, since);
  const read = transcriptHasDelivery(lines, reservationId, sent.text);
  if (!read && running) return 'left';
  const ids = rows.map((row) => row.id);
  if (read) {
    const manager = getHarnessSessionManager();
    const event = manager
      ? appendCustomHarnessEvent(manager, sessionId, INBOX_READ_EVENT, { ids, sentSeq: sent.seq } satisfies InboxReadData)
      : null;
    markInboxItemsRead(ids, event?.seq ?? null);
    logger.info('Held delivery settled as read: the transcript has it', { sessionId, reservationId, items: ids.length });
    return 'delivered';
  }
  const saved = !saveFailedSince(sessionId, sent.seq);
  if (!saved || !leftInQueue(lines, since)) leaveCommandsToUser(commands);
  const released = releaseInboxReservation(reservationId, { maybeRead: !saved });
  if (released === 0) return 'left';
  logger.info('Held delivery released: the transcript does not have it', { sessionId, reservationId, items: released, saved });
  return 'released';
}

async function settleFromCodex(file: string, reservationId: string, rows: InboxRow[], serverStart: boolean): Promise<Outcome> {
  const sessionId = rows[0].session_id;
  const ids = rows.map((row) => row.id);
  const read = codexHistoryHasDelivery(await transcriptSince(file, Date.parse(rows[0].reserved_at ?? rows[0].created_at)), reservationId);
  if (!read && !serverStart) {
    logger.warn('Held delivery not in Codex\'s history, but Codex may still be running its turn', { sessionId, reservationId, items: ids.length });
    return 'left';
  }
  if (read) {
    const manager = getHarnessSessionManager();
    const sentSeq = sentInput(sessionId, reservationId)?.seq;
    const event = manager
      ? appendCustomHarnessEvent(manager, sessionId, INBOX_READ_EVENT, { ids, ...(sentSeq !== undefined ? { sentSeq } : {}) } satisfies InboxReadData)
      : null;
    markInboxItemsRead(ids, event?.seq ?? null);
  } else {
    releaseInboxReservation(reservationId);
  }
  logger.info(read ? 'Held delivery settled as read: Codex\'s history has it' : 'Held delivery released: Codex never put it into a turn', {
    sessionId, reservationId, items: ids.length,
  });
  return read ? 'delivered' : 'released';
}

/** Whether these lines have the delivery as a user message Codex put into a turn. Exported for tests. */
export function codexHistoryHasDelivery(lines: readonly string[], deliveryId: string): boolean {
  return lines.some((line) => {
    if (!line.includes(deliveryId)) return false;
    try {
      const { payload } = parseJson(line) as { payload?: { type?: string; item?: { type?: string; client_id?: string } } };
      return payload?.type === 'item_completed' && payload.item?.type === 'UserMessage' && payload.item.client_id === deliveryId;
    } catch { return false; }
  });
}

/** The `input:sent` a delivery went out on, from its `input:delivered` receipt. */
function sentInput(sessionId: string, reservationId: string): { seq: number; text: string } | null {
  for (const event of iterateEventsNewestFirst(sessionId, ['input:delivered'])) {
    const data = event.data as Partial<InputDeliveredData>;
    if (data.reservationId !== reservationId) continue;
    if (typeof data.sentSeq !== 'number') return null;
    const text = (getEvent(sessionId, data.sentSeq)?.data as { text?: unknown } | undefined)?.text;
    return typeof text === 'string' && text.length > 0 ? { seq: data.sentSeq, text } : null;
  }
  return null;
}

/** Whether a Claude process said, after this event, that it could not save its history. */
function saveFailedSince(sessionId: string, seq: number): boolean {
  for (const event of iterateEventsNewestFirst(sessionId, ['context:unsaved'])) return event.seq > seq;
  return false;
}

/** The provider session this conversation last ran. */
function lastResumeId(sessionId: string): string | null {
  for (const event of iterateEventsNewestFirst(sessionId, ['run:ready'])) {
    const id = (event.data as { resumeId?: unknown }).resumeId;
    if (typeof id === 'string' && id) return id;
  }
  return null;
}

/** Codex's saved history of the thread this conversation last ran, or null when it last ran something else. */
async function findCodexHistory(sessionId: string): Promise<string | null> {
  const threadId = lastResumeId(sessionId);
  if (!threadId) return null;
  const home = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
  for (const folder of ['sessions', 'archived_sessions']) {
    const root = path.join(home, folder);
    let files: string[];
    try { files = await fs.readdir(root, { recursive: true }); } catch { continue; }
    const file = files.find((name) => name.endsWith(`-${threadId}.jsonl`));
    if (file) return path.join(root, file);
  }
  return null;
}

/** Claude's transcript file for the provider session this conversation last ran. */
async function findTranscript(sessionId: string): Promise<string | null> {
  const resumeId = lastResumeId(sessionId);
  if (!resumeId) return null;
  const projects = path.join(os.homedir(), '.claude', 'projects');
  let dirs: string[];
  try { dirs = await fs.readdir(projects); } catch { return null; }
  for (const dir of dirs) {
    const file = path.join(projects, dir, `${resumeId}.jsonl`);
    try { await fs.access(file); return file; } catch { /* not in this project */ }
  }
  return null;
}

/**
 * The transcript's lines, back to at least `since`. Read from the end in growing
 * windows, since these files run to hundreds of megabytes and the delivery
 * is almost always near the end.
 */
async function transcriptSince(file: string, since: number): Promise<string[]> {
  const handle = await fs.open(file, 'r');
  try {
    const { size } = await handle.stat();
    for (let window = TAIL_START_BYTES; ; window *= 4) {
      const start = Math.max(0, size - window);
      const buffer = Buffer.alloc(size - start);
      await handle.read(buffer, 0, buffer.length, start);
      const lines = buffer.toString('utf8').split('\n');
      if (start > 0) lines.shift();
      const first = lines.find((line) => line.includes('"timestamp"'));
      const firstAt = first ? Date.parse(/"timestamp":"([^"]+)"/.exec(first)?.[1] ?? '') : NaN;
      if (start === 0 || (Number.isFinite(firstAt) && firstAt < since)) return lines;
    }
  } finally {
    await handle.close();
  }
}

/**
 * Whether these lines show Claude stopping with the message still in its queue:
 * it recorded queueing one after `since`, and took nothing out after that. The
 * record doesn't name the message, so when Claude took another one this says no
 * for both. Exported for tests.
 */
export function leftInQueue(lines: readonly string[], since: number): boolean {
  let queued = false;
  for (const line of lines) {
    if (!line.includes('"type":"queue-operation"')) continue;
    let record: { type?: string; operation?: string; timestamp?: string } | null;
    try { record = parseJson(line) as typeof record; } catch { continue; }
    if (record?.type !== 'queue-operation' || !(Date.parse(record.timestamp ?? '') >= since)) continue;
    if (record.operation === 'enqueue') queued = true;
    else if (queued) return false;
  }
  return queued;
}

/**
 * Whether these lines have the delivery as a message the model read. Claude
 * keeps the id it was sent with: on the user message that opens a turn, a
 * command's included, whose saved text is what the command expanded to, and as
 * `source_uuid` on a message taken in mid-turn (2.1.353). The text is for
 * messages it joined into one. A queue entry is not a read. Exported for tests.
 */
export function transcriptHasDelivery(lines: readonly string[], deliveryId: string, text: string): boolean {
  for (const line of lines) {
    if (!line.includes('"type":"user"') && !line.includes(deliveryId)) continue;
    let record: { type?: string; uuid?: string; attachment?: { source_uuid?: string }; message?: { content?: unknown } } | null;
    try { record = parseJson(line) as typeof record; } catch { continue; }
    if (record?.type === 'attachment' && record.attachment?.source_uuid === deliveryId) return true;
    if (record?.type !== 'user') continue;
    if (record.uuid === deliveryId) return true;
    const content = record.message?.content;
    if (typeof content === 'string' && content.includes(text)) return true;
    if (Array.isArray(content) && content.some((block) =>
      typeof (block as { text?: unknown })?.text === 'string' && (block as { text: string }).text.includes(text))) return true;
  }
  return false;
}
