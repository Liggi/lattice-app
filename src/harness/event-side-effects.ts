/**
 * Event side effects — dispatches non-persistence side effects for harness events.
 *
 * This is the onEvent callback passed to SessionManager. Persistence is handled
 * by the harness's own EventLog + SqliteEventStorageAdapter. This callback only
 * handles side effects that must fire in response to specific event types:
 *
 * - run:ready → update conversation segment with the real provider session ID
 * - input:sent / task:notification / run:ready → push session-started to SSE
 *   listeners (each is a way a turn can begin: a send, a background task
 *   finishing, a scheduled-wakeup revival)
 * - turn:end → push session-idle to SSE listeners (session-started when a
 *   message held through a compaction begins its own turn there)
 * - input:sent / content / turn:end → name the session, when one of them can tell what it is for
 * - turn:end → put a hint written during the turn on the reply it ended on
 * - turn:end → deliver a worker's final message to the coordinator it was picked up from
 * - content / input:sent / turn:end / stop:requested → reassess what a worker is doing, for its card
 * - content / result / input:sent → push a wait declared inside an open turn, and its end
 * - turn:end → compact the session if its context is over the threshold
 * - turn:end / run:end / run:error → drain the session's inbox into its next turn
 *   (after run:error, on a backoff, and not at all once its retry circuit is open)
 * - healthy turn:end → close the session's retry circuit
 * - turn:end → keep the conversation's hand-off record current
 * - turn:end → notify the user's devices that a turn ended on a reply for them
 * - run:end / run:error → push session-idle + flush the hand-off record
 * - run:ready / input:sent / task:notification → wake a session put to sleep by
 *   hand, before the session-started push so the sidebar's refetch sees it awake
 * - run:end of reason process_lost → queue a carry-on note, drained when the daemon is back
 * - turn:end / run:end / run:error that shows a question card → push inbox-changed
 * - context:compaction / task:started / task:updated → push session-status-changed
 *   (compacting and armed work change without a turn starting or ending)
 *
 * Status VALUES are derived from the event log everywhere (see
 * derive-session-status.ts); the registry holds no status state — these
 * side effects only forward event-driven pushes through its emitter.
 */

import type { ContentData, RunErrorData, SessionEvent, TurnEndData } from '@liggi/agent-ui-harness/protocol';
import { createLogger } from '../services/infrastructure/logger.js';
import { InsightsEngine } from '../services/insights/insights-engine.js';
import { ConversationService } from '../services/sessions/conversation-service.js';
import { checkCoordinatorFollowThrough } from '../services/sessions/coordinator-follow-through.js';
import { deliverWorkerReport } from '../services/sessions/worker-report-delivery.js';
import { noteWorkerActivity, noteWorkerRuntimeChange } from '../services/sessions/worker-activity.js';
import { noteWorkerStep } from '../services/sessions/worker-stations.js';
import { placeHint } from '../services/sessions/study-hints.js';
import { noteWork } from '../services/sessions/ways-of-working.js';
import { noteOpened } from '../services/sessions/practice.js';
import { noteTurnWait } from '../services/sessions/turn-wait.js';
import { drainAfterRunFailure, drainInbox, resetRetryCircuit } from '../services/sessions/session-inbox.js';
import { noteRunEnd } from '../services/sessions/restart-carry-on.js';
import { settleHeldDeliveries } from '../services/sessions/held-delivery-settlement.js';
import { maybeAutoCompact } from '../services/sessions/context-compaction.js';
import { noteInboxChanged, noteStatusChanged } from '../services/sessions/session-status-changes.js';
import { decisionsIn, shownDecisions } from '../services/sessions/open-decision.js';
import { isOpenDecision } from '../types/decisions.js';
import { getHarnessSessionManager } from './setup.js';
import { NotificationService } from '../services/notification-service.js';
import { noteSearchableEvent } from '../services/search/search-index-service.js';
import { SessionInfoService } from '../services/sessions/session-info-service.js';
import { noteRequest } from '../services/sessions/session-topic.js';
import type { ActiveConversationRegistry } from '../services/process/active-conversation-registry.js';

const logger = createLogger('HarnessEventSideEffects');

/**
 * Creates the onEvent callback for SessionManager.
 */
export function createEventSideEffectsCallback(
  registry: ActiveConversationRegistry,
): (event: SessionEvent) => void {
  return (event: SessionEvent) => {
    noteSearchableEvent(event.type, event.sessionId);
    noteWorkerStep(event);
    noteOpened(event);
    noteTurnWait(event);
    switch (event.type) {
      case 'run:ready':
        handleRunReady(event, registry);
        SessionInfoService.getInstance().wakeFromSleep(event.sessionId);
        // Each of run:ready / input:sent / task:notification is a way a turn
        // can begin: a fresh or respawned process booting, a user send, a
        // background task finishing. A ScheduledWakeup revival emits ONLY a
        // bare run:ready (no input:sent, no task:notification — verified in
        // the event log 2026-08-28 11:52, seq 5957), so all three must push.
        registry.notifyActive(event.sessionId);
        break;
      case 'input:sent':
      case 'task:notification': {
        // Before the sidebar is told, as it then asks what the session is called.
        if (event.type === 'input:sent') noteRequest(event.sessionId);
        SessionInfoService.getInstance().wakeFromSleep(event.sessionId);
        registry.notifyActive(event.sessionId);
        noteWorkerActivity(event.sessionId);
        if (event.type === 'input:sent') void InsightsEngine.getInstance().onInputSent(event.sessionId);
        break;
      }
      // What a worker is doing changes as it calls tools and writes; the
      // service coalesces these into at most one assessment per gap.
      case 'content': {
        noteWorkerActivity(event.sessionId);
        if ((event.data as ContentData).blocks?.some((block) => block.type === 'text')) InsightsEngine.getInstance().onAgentWrote(event.sessionId);
        break;
      }
      case 'stop:requested': {
        noteWorkerActivity(event.sessionId);
        // A stop changes what the card should say immediately, and the
        // assessment above may never run (it debounces, and gives up on a
        // worker that is not working). Ring the panel directly as well.
        noteWorkerRuntimeChange(event.sessionId);
        break;
      }
      case 'turn:end': {
        if (event.meta?.inferred && event.meta?.source === 'recovery') {
          registry.notifyIdle(event.sessionId);
          noteWorkerRuntimeChange(event.sessionId);
          void drainInbox(event.sessionId);
          break;
        }
        // A message held through a compaction starts its own turn as the
        // compaction's turn ends (deriveStatus reads the incorporation), so
        // that turn:end is not the session going idle.
        if (getHarnessSessionManager()?.inspect(event.sessionId)?.status === 'streaming') {
          registry.notifyActive(event.sessionId);
        } else {
          registry.notifyIdle(event.sessionId);
          void NotificationService.getInstance().notifyTurnFinished(event.sessionId);
        }
        noteCardShown(event);
        // A turn that ended without an error proves the run works again.
        if (!(event.data as TurnEndData | undefined)?.error) resetRetryCircuit(event.sessionId, 'turn-succeeded');
        void InsightsEngine.getInstance().onTurnEnd(event.sessionId);
        void deliverWorkerReport(event.sessionId);
        noteWork(event.sessionId);
        noteWorkerActivity(event.sessionId);
        // The turn ended, so the worker is idle even if its process lives on.
        noteWorkerRuntimeChange(event.sessionId);
        checkCoordinatorFollowThrough(event);
        placeHint(event);
        // A message Claude held through a server restart may have gone into this turn.
        void settleHeldDeliveries(event.sessionId, { stillRunning: true });
        // A compaction started here ends in its own turn:end, and the inbox
        // drains from that one; sending now would only park the batch.
        void maybeAutoCompact(event.sessionId).then((compacting) => {
          if (!compacting) return drainInbox(event.sessionId);
        });
        break;
      }
      // Compaction starting or finishing, and a background task, subagent or
      // workflow starting or finishing, move the sidebar between Compacting,
      // Waiting and Idle while no turn starts or ends to push it.
      case 'context:compaction':
      case 'task:started':
      case 'task:updated':
        noteStatusChanged(event.sessionId);
        break;
      case 'run:end':
      case 'run:error': {
        registry.notifyIdle(event.sessionId);
        noteCardShown(event);
        // The worker's process is gone. Nothing in the coordinator's own log
        // records that, so without this its panel goes on showing whatever
        // the worker was last doing — which is how four cards sat at Working
        // with dead processes on 2026-09-21.
        noteWorkerRuntimeChange(event.sessionId);
        // A process the daemon took down drains when the daemon is back.
        const drainLater = event.type === 'run:end' && noteRunEnd(event);
        // With the process gone, a message it had queued but not started is
        // settled from the transcript before the drain looks for work.
        // A run that failed is retried on a backoff, and not at all once it
        // has failed three times inside the retry window: each drain into a process
        // that cannot start ends in another run:error (85k of them in four
        // minutes on 2026-11-20).
        const failure = event.type === 'run:error' ? (event.data as RunErrorData | undefined)?.message ?? 'The session could not start' : null;
        void settleHeldDeliveries(event.sessionId).then(() => {
          if (drainLater) return undefined;
          if (failure !== null) return drainAfterRunFailure(event.sessionId, failure);
          return drainInbox(event.sessionId);
        });
        break;
      }
      default:
        break;
    }
  };
}

/**
 * A question card shows at the end of the turn that asked it
 * (`placeDecisionsAtTurnEnd`): when this is that end, the Inbox has a new
 * item. Any other turn end leaves the Inbox as it was and pushes nothing.
 */
function noteCardShown(event: SessionEvent): void {
  try {
    const open = [...decisionsIn(event.sessionId).values()].filter(isOpenDecision);
    if (shownDecisions(event.sessionId, open).some((card) => card.shownAt === event.timestamp)) noteInboxChanged(event.sessionId);
  } catch (err) {
    logger.warn('Could not check for a newly shown question', { sessionId: event.sessionId, error: err instanceof Error ? err.message : String(err) });
  }
}

/**
 * Handle run:ready — update the conversation segment's provider session ID.
 *
 * When a conversation is created, the segment gets a placeholder `pending-*`
 * provider session ID. The real Claude session UUID arrives in the run:ready
 * event's resumeId field. Without this update, every server restart causes
 * a fresh Claude session (lost context) because the resume lookup finds
 * only the stale pending-* placeholder.
 */
function handleRunReady(
  event: SessionEvent,
  registry: ActiveConversationRegistry,
): void {
  const data = event.data as { resumeId?: string; model?: string };
  const resumeId = data.resumeId;
  if (!resumeId) return;

  try {
    const conversationService = ConversationService.getInstance();
    const updated = conversationService.updateSegmentProviderSessionId(
      event.sessionId,
      resumeId,
    );
    if (updated) {
      logger.info('Updated segment providerSessionId from run:ready', {
        conversationId: event.sessionId,
        providerSessionId: resumeId.slice(0, 8),
      });
    }

    // Persist the configured model so mid-session switches survive a later
    // lifecycle resume (which defaults to the segment's stored model).
    if (data.model && conversationService.updateLatestSegmentModel(event.sessionId, data.model)) {
      logger.info('Updated segment model from run:ready', {
        conversationId: event.sessionId,
        model: data.model,
      });
    }

    // Keep the registry's providerSessionId index in sync. Follow-up spawns
    // launch CC with --resume <oldUUID> and CC issues a fresh UUID in this
    // run:ready event. Without this update, byProviderSessionId points at the
    // stale old UUID, breaking control_request lookups keyed by the new one.
    const existing = registry.get(event.sessionId);
    if (existing && existing.segment.providerSessionId !== resumeId) {
      registry.updateSegment(event.sessionId, {
        ...existing.segment,
        providerSessionId: resumeId,
      });
      logger.info('Registry segment providerSessionId updated from run:ready', {
        conversationId: event.sessionId,
        providerSessionId: resumeId.slice(0, 8),
      });
    }
  } catch (err) {
    logger.warn('Failed to update segment providerSessionId', {
      conversationId: event.sessionId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
