import type { SessionEvent, TurnEndData } from '@liggi/agent-ui-harness/protocol';
import { isQuietTurnMarker, QUIET_TURN_MARKER } from '../../constants/quiet-turn.js';
import { iterateEventsNewestFirst } from '../../session-history/repository.js';
import type { RawEvent } from '../../session-history/types.js';
import { PROJECT_NOTED_EVENT, USER_SENT_EVENT } from '../../types/project-state.js';
import { stripContextRestore } from '../../types/worker-events.js';
import { createLogger } from '../infrastructure/logger.js';
import { ConversationService } from './conversation-service.js';
import { jobWatch } from './job-watch.js';
import { openDecisions } from './open-decision.js';
import { readProjectState } from './project-state.js';
import { enqueueInboxItem, hasUnreadInboxItems } from './session-inbox.js';
import { SessionInfoService } from './session-info-service.js';
import { readLiveness } from './wait-watch.js';
import { foldedWorkerStates } from './worker-events.js';
import { readLastTurnReply } from './worker-report-delivery.js';
import { readWorkerRuntime } from './worker-runtime.js';

const logger = createLogger('CoordinatorFollowThrough');
const FOLLOW_THROUGH_EVENTS = [
  USER_SENT_EVENT, 'input:sent', 'turn:end', 'stop:requested', 'run:end', 'run:error',
  'worker:started', 'worker:answered', 'worker:reassigned', 'decision:asked', PROJECT_NOTED_EVENT,
];

// A 'Next' line can describe a deliberate pause or a future possibility.
// Decline obvious cases here. The coordinator must still check the scope.
const deferred = /^(?:none|nothing|no further|done|complete|paused?|wait(?:ing)?|watch|parked|revisit only|if|when|on hold)\b/i;
const pause = /\b(?:stop|pause|hold off|leave it|wait for me|let me (?:read|review|try|look)|park (?:this|it)|don['’]t (?:start|continue|proceed))\b/i;
const reminder = [
  '[Private coordination check from Lattice. This grants no permission.]',
  'What will advance the agreed outcome? Your latest project note names a next step. Is it already in hand?',
  'Check the user’s latest message. Advance only unfinished work they have already authorised.',
  'Respect any pause, stop, dependency or limit. A preference alone authorises no new work.',
  'If the request is complete or discussion only, leave it there. Do not mention this check.',
  `End with ${QUIET_TURN_MARKER} unless the user needs a result or a genuine decision.`,
].join(' ');

// Only a fresh user:sent before a single input can earn a check. An inbox
// delivery (including the check itself) writes no user:sent. The delivery id
// also makes a duplicate callback for the original turn harmless.
function followThroughCandidate(events: Iterable<Pick<RawEvent, 'type' | 'seq' | 'data'>>, end: number): boolean {
  let input = false;
  let story = false;
  for (const event of events) {
    if (event.seq > end) return false;
    if (event.seq === end) continue;
    switch (event.type as string) {
      case PROJECT_NOTED_EVENT: {
        const note = event.data as { kind?: string; text?: string };
        if (note.kind === 'park') return false;
        if (!story && note.kind === 'story') {
          const next = /^Next:[ \t]*(.+)$/im.exec(note.text ?? '')?.[1].trim();
          if (!next || deferred.test(next) || /^Now:[ \t]*(?:you are |waiting |paused|on hold)/im.test(note.text ?? '')) return false;
          story = true;
        }
        break;
      }
      case 'input:sent': {
        if (input || !story) return false;
        const data = event.data as { source?: string; text?: string };
        const text = stripContextRestore(data.text ?? '');
        if (data.source === 'command' || pause.test(text)) return false;
        input = true;
        break;
      }
      case USER_SENT_EVENT:
        return input;
      default:
        return false;
    }
  }
  return false;
}

/** Queue synchronously before the normal auto-compaction / inbox drain. */
export function checkCoordinatorFollowThrough(event: SessionEvent): void {
  const { sessionId, seq } = event;
  const end = event.data as TurnEndData | undefined;
  if (end?.error || end?.compact) return;
  try {
    if (!ConversationService.getInstance().getConversation(sessionId)?.coordinator) return;
    if (!followThroughCandidate(iterateEventsNewestFirst(sessionId, FOLLOW_THROUGH_EVENTS), seq)) return;
    if (!isQuietTurnMarker(readLastTurnReply(sessionId) ?? '')) return;
    if (SessionInfoService.getInstance().getSessionInfoSync(sessionId)?.archived || openDecisions(sessionId).length > 0) return;
    const state = readProjectState(sessionId);
    if (state.attention.length || state.open.some(thread => !thread.parked)) return;
    const sessions = new Set([sessionId, ...foldedWorkerStates(sessionId).map(w => w.worker)]);
    // A long-lived preview does not advance the project or wake its owner.
    if (jobWatch().store.running().some(job => sessions.has(job.session) && !('service' in job && job.service))) return;
    for (const id of sessions) {
      if (hasUnreadInboxItems(id)) return;
      const runtime = readWorkerRuntime(id);
      if (runtime === 'exited') continue;
      if (runtime !== 'idle') return;
      const live = readLiveness(id, runtime);
      if (live.active || live.pendingWork) return;
    }
    enqueueInboxItem({
      sessionId, source: 'coordination-check', text: reminder, sourceSeq: seq,
      deliveryId: `coordination-check:${seq}`, afterTurn: true,
    });
  } catch (error) {
    logger.warn('Could not check coordinator follow-through', { sessionId, error: String(error) });
  }
}
