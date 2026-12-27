/**
 * Tells Claude, with the next message that reaches it, that an earlier process
 * could not save all of its history.
 *
 * A Claude process keeps the whole conversation in memory and saves it to its
 * own file, which the next process resumes from. When a save fails (a full
 * disk, a folder it may not write to) those lines are dropped for good, even
 * if space is freed a moment later, and the resumed process is told nothing.
 * After the full disks of 10 and 19 Nov 2026, 11 of 15 such sessions came back
 * without recent work, or with old context a compaction had removed. Claude
 * reports it as it exits (`context:unsaved`), and Lattice keeps its own log of
 * the same run, so the note says where to look.
 *
 * It is a report from Claude, not a measurement. How much was lost, and
 * whether the lost part mattered, is unknown, so the note doesn't say.
 */

import type { ContextUnsavedData } from '@liggi/agent-ui-harness/protocol';
import { iterateEventsNewestFirst } from '../../session-history/repository.js';
import type { RawEvent } from '../../session-history/types.js';
import { unsavedContextReason } from '../../types/unsaved-context.js';
import { SERVER_NOTE_END, SERVER_NOTE_PREFIX, stripContextRestore } from '../../types/worker-events.js';
import { ConversationService } from './conversation-service.js';
import { COORDINATOR_SWITCH_EVENT, type CoordinatorSwitchData } from './coordinator-switch-state.js';

const UNSAVED_EVENT = 'context:unsaved';
const OPENING = `${SERVER_NOTE_PREFIX} An earlier Claude process in this conversation could not save all of its history`;

/** Whether this input carried the note, in the part the server wrote. */
function carriedNote(event: RawEvent): boolean {
  const text = (event.data as { text?: string } | null)?.text ?? '';
  return text.slice(0, text.length - stripContextRestore(text).length).includes(OPENING);
}

/** Another session took over here, with a handover rather than the old one's memory. */
function switched(event: RawEvent): boolean {
  return event.type === COORDINATOR_SWITCH_EVENT && (event.data as CoordinatorSwitchData).phase === 'completed';
}

/** Whether this session ever reported it. Nearly always not, and this reads no messages to say so. */
function reported(conversationId: string): boolean {
  for (const event of iterateEventsNewestFirst(conversationId, [UNSAVED_EVENT, COORDINATOR_SWITCH_EVENT])) {
    if (event.type === UNSAVED_EVENT) return true;
    if (switched(event)) return false;
  }
  return false;
}

/**
 * The events Claude reported losing history from and has not been told about:
 * from the start of the first such process to the newest report.
 */
function untoldRange(conversationId: string): { from: number; last: RawEvent } | null {
  if (!reported(conversationId)) return null;
  let last: RawEvent | null = null;
  let runId: string | null = null;
  let from = 0;
  for (const event of iterateEventsNewestFirst(conversationId, [UNSAVED_EVENT, 'input:sent', 'run:start', COORDINATOR_SWITCH_EVENT])) {
    if (switched(event) || (event.type === 'input:sent' && carriedNote(event))) break;
    if (event.type === UNSAVED_EVENT) {
      last ??= event;
      ({ runId, seq: from } = event);
    } else if (event.type === 'run:start' && event.runId === runId) {
      from = event.seq;
    }
  }
  return last && { from, last };
}

/** The note to put in front of the next message, or '' when there is nothing to tell. */
export function buildUnsavedContextNote(conversationId: string, cli: string): string {
  if (ConversationService.getInstance().getConversation(conversationId)?.latestProvider !== 'claude') return '';
  const untold = untoldRange(conversationId);
  if (!untold) return '';
  const { from, last } = untold;
  const at = new Date(last.timestamp).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const range = `${conversationId} --from ${from} --to ${last.seq}`;
  return `${OPENING}${unsavedContextReason((last.data as ContextUnsavedData).code)}. It said so as it ended, on ${at}. `
    + 'You may be missing some of what was said and done here, and nothing in your context would show it. '
    + 'Lattice keeps a separate record, which may have it. Before you repeat an action or say one was not done, check there: '
    + `\`${cli} session transcript ${range}\` for the messages and \`${cli} session tools ${range}\` for the tool calls `
    + '(`--last N` keeps the newest). '
    + `The message to act on follows this note.]\n${SERVER_NOTE_END}\n\n`;
}
