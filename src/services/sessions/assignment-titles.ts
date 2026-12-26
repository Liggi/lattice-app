/** What a session was for at a moment, by the name the sidebar gives it: a worker's task then, or its own name. */
import { DatabaseProvider } from '../infrastructure/database-provider.js';
import { dispatchedTaskLookup } from './sender-identity.js';

export function assignmentTitles(): (conversationId: string, at: number) => string | null {
  const task = dispatchedTaskLookup();
  const own = DatabaseProvider.getInstance().getDb().prepare(
    `SELECT c.picked_up_from AS above, COALESCE(NULLIF(TRIM(i.custom_name), ''), NULLIF(TRIM(i.project_name), '')) AS name FROM conversations c LEFT JOIN sessions i ON i.session_id = c.conversation_id WHERE c.conversation_id = ?`,
  );
  return (conversationId, at) => {
    const row = own.get(conversationId) as { above: string | null; name: string | null } | undefined;
    return (row?.above ? task(conversationId, at) : null) ?? row?.name ?? null;
  };
}
