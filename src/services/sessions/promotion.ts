/**
 * Making a solo session a project, in place.
 *
 * The conversation id is what its messages, jobs, workers, name and character
 * hang from, so it stays, and only what the server takes it for changes. That
 * is one write, and can be done in the middle of a turn. What follows from it
 * happens at the session's next input: it carries the coordinator's preamble
 * (`context-compaction.ts`), and an idle Claude process started before the
 * change is started again, because a coordinator's tools are chosen as the
 * process starts. A Codex thread can't leave the app-server that has it
 * (`codex-app-server-client.ts`), so that one keeps its own subagent tool
 * until Lattice next restarts.
 */
import type { SessionEvent } from '@liggi/agent-ui-harness/protocol';
import { hasRunningBackgroundTasks } from '@liggi/agent-ui-harness/protocol';
import { profileForNewCoordinator } from '../../constants/coordinator-profiles.js';
import { getEvents, iterateEventsNewestFirst } from '../../session-history/repository.js';
import type { PromotionResult } from '../../types/character.js';
import { createLogger } from '../infrastructure/logger.js';
import { characterOf, promotionRefusal } from './characters.js';
import { ConversationService } from './conversation-service.js';
import { coordinatorProfileSettings } from './coordinator-defaults.js';
import { noteStatusChanged } from './session-status-changes.js';

const logger = createLogger('Promotion');

export function promote(id: string): PromotionResult {
  const service = ConversationService.getInstance();
  const already = service.getConversation(id)?.coordinator === true;
  if (!already) {
    const refusal = promotionRefusal(id);
    if (refusal) return { status: 'refused', ...refusal };
    // Who its workers are comes from the default profile, as for any new project. Its own model stays.
    const profile = profileForNewCoordinator(undefined, coordinatorProfileSettings());
    service.makeCoordinator(id, 'error' in profile ? null : profile.name);
    noteStatusChanged(id);
    logger.info('Session made a project', { id });
  }
  const character = characterOf(id);
  if (!character) throw new Error(`${id} has no character`);
  return { status: already ? 'unchanged' : 'promoted', character };
}

/**
 * Whether a session's idle Claude process is from before it was a project.
 * One with something still running in the background is left until that is
 * done, since it would go with the process.
 */
export function startedBeforePromotion(id: string): boolean {
  const promotedAt = ConversationService.getInstance().getPromotedAt(id);
  if (promotedAt === null) return false;
  for (const { timestamp } of iterateEventsNewestFirst(id, ['run:start'])) {
    return timestamp <= promotedAt && !hasRunningBackgroundTasks(getEvents(id) as unknown as SessionEvent[]);
  }
  return false;
}
