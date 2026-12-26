/** What the phone's session switcher lists. Search in the header offers the same conversations. */
import { conversationItem, scoreItem } from '../components/CommandPalette/command-palette-search';
import type { UnifiedConversationSummary as Conversation } from '../types';
import { lastUsedAt } from '../utils/session-activity';

/** Workers are reached through their project, unless it is the one on screen or it has been archived. */
function reachable(conversations: Conversation[], here: string, withWorkers: boolean): Conversation[] {
  const live = conversations.filter((item) => !item.archived && !item.conversationId.startsWith('pending-'));
  const ids = new Set(live.map((item) => item.conversationId));
  const project = live.find((item) => item.conversationId === here)?.pickedUpFrom ?? here;
  return live.filter((item) => item.conversationId !== here
    && (item.coordinator || !item.pickedUpFrom || !ids.has(item.pickedUpFrom) || (withWorkers && item.pickedUpFrom === project)));
}

/** The conversations you opened, the last one first, then the rest by when they were last active. */
export function recentChoices(visited: Conversation[], conversations: Conversation[], here: string): Conversation[] {
  const seen = new Set(visited.map((item) => item.conversationId));
  return [...visited, ...reachable(conversations, here, false)
    .filter((item) => !seen.has(item.conversationId))
    .sort((a, b) => lastUsedAt(b) - lastUsedAt(a))];
}

/** The conversations whose name, folder or first message has `query` in it, the best match first and archived ones last. */
export function foundChoices(query: string, visited: Conversation[], conversations: Conversation[], archived: Conversation[], here: string): Conversation[] {
  const live = new Map([...visited, ...reachable(conversations, here, true)].map((item) => [item.conversationId, item]));
  const matching = (from: Conversation[]): Conversation[] => from
    .map((item) => ({ item, score: scoreItem(conversationItem(item, item.archived), query) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || lastUsedAt(b.item) - lastUsedAt(a.item))
    .map((entry) => entry.item);
  return [...matching([...live.values()]), ...matching(archived.filter((item) => item.conversationId !== here && !live.has(item.conversationId)))];
}
