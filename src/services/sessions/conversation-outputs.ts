/**
 * A conversation's outputs (screenshots shown, pull requests linked) read
 * from its whole event log, newest first, for `GET /api/conv/:id/outputs`.
 * The browser only holds the tail of a long conversation, so without this
 * the panel's Outputs lose anything older than the loaded messages.
 */

import { getEventsVersion, iterateEventsNewestFirst } from '../../session-history/repository.js';
import type { RawEvent } from '../../session-history/types.js';
import * as fs from 'fs';
import { findCachedImage, isTempPath, persistTempImage, type TempImageCacheOptions } from '../images/temp-image-cache.js';
import { OutputCollector, type OutputCollectorOptions, type ProjectOutputs } from './project-outputs-index.js';

const OUTPUT_EVENT_TYPES = ['content', 'worker:reported'] as const;
/** At most this many events are read; a long conversation stops here even when the lists are not full. */
const SCAN_LIMIT = 20_000;

/**
 * Outputs from events given newest first. Streamed text arrives as several
 * content events under one message id, so each message's text is rejoined
 * before it is read. Message ids are the ones the chat renders
 * (useHarnessSession's eventToMessage), so a note drawn from Outputs and a
 * jump to the source reply land on the same message as in the chat.
 */
export function outputsFromEvents(
  events: Iterable<RawEvent>,
  scanLimit = SCAN_LIMIT,
  options: OutputCollectorOptions = {},
): ProjectOutputs {
  const collector = new OutputCollector(options);
  let pending: { messageId: string; seq: number; parts: string[] } | null = null;
  const flush = () => {
    if (pending) collector.add({ messageId: pending.messageId, seq: pending.seq, text: pending.parts.reverse().join(''), source: 'reply' });
    pending = null;
  };
  let scanned = 0;
  for (const event of events) {
    if (++scanned > scanLimit || collector.full) break;
    const data = (event.data ?? {}) as { messageId?: unknown; blocks?: unknown; text?: unknown; worker?: unknown };
    if (event.type === 'worker:reported') {
      flush();
      if (typeof data.text === 'string') {
        collector.add({
          messageId: `h-${event.seq}`,
          seq: event.seq,
          text: data.text,
          source: 'report',
          ...(typeof data.worker === 'string' ? { worker: data.worker } : {}),
        });
      }
      continue;
    }
    const blocks = Array.isArray(data.blocks) ? data.blocks as Array<{ type?: string; text?: unknown }> : [];
    const text = blocks.map((block) => (block.type === 'text' && typeof block.text === 'string' ? block.text : '')).join('');
    if (!text) continue;
    const messageId = typeof data.messageId === 'string' && data.messageId ? `h-${data.messageId}` : `h-${event.seq}`;
    if (pending && pending.messageId !== messageId) flush();
    pending ??= { messageId, seq: event.seq, parts: [] };
    // Newest first: the last event seen is where the message starts.
    pending.seq = event.seq;
    pending.parts.push(text);
  }
  flush();
  return collector.result();
}

/**
 * Whether an image can still be shown: its file is on disk, or a copy was
 * kept of it from a temp directory. A temp image still on disk is copied now,
 * so it outlasts the next clear-out even if nobody opened it.
 */
export function imageStillShown(p: string, opts: TempImageCacheOptions = {}): boolean {
  let onDisk = false;
  try {
    onDisk = fs.statSync(p).isFile();
  } catch { /* gone */ }
  if (!isTempPath(p, opts)) return onDisk;
  if (onDisk) {
    persistTempImage(p, opts);
    return true;
  }
  return findCachedImage(p, opts) !== null;
}

interface ReadOutputs {
  maxSeq: number;
  count: number;
  readAt: number;
  outputs: ProjectOutputs;
}

/**
 * The last answer for each conversation and mode, kept while its log has not
 * moved: opening a project asks for this, and reading a long log to answer
 * blocked the server for 70-190ms each time.
 */
const lastRead = new Map<string, ReadOutputs>();
/** An answer older than this is read again, since an image's file can appear or be deleted without an event. */
const REREAD_AFTER_MS = 10 * 60_000;

export function readConversationOutputs(
  conversationId: string,
  opts: TempImageCacheOptions & { mode?: OutputCollectorOptions['mode'] } = {},
): ProjectOutputs {
  const { mode, ...cache } = opts;
  const key = `${mode ?? 'shelf'}:${conversationId}`;
  const version = getEventsVersion(conversationId, OUTPUT_EVENT_TYPES);
  const held = lastRead.get(key);
  const now = Date.now();
  if (held && held.maxSeq === version.maxSeq && held.count === version.count && now - held.readAt < REREAD_AFTER_MS) return held.outputs;
  const outputs = outputsFromEvents(iterateEventsNewestFirst(conversationId, OUTPUT_EVENT_TYPES), SCAN_LIMIT, {
    acceptImage: (p) => imageStillShown(p, cache),
    mode,
  });
  lastRead.set(key, { ...version, readAt: now, outputs });
  return outputs;
}
