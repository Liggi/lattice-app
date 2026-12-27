import { useCallback, useMemo } from 'react';
import { useConversations } from '../../contexts/ConversationsContext';
import { useInboxFeed, useRefreshInbox } from '../../hooks/useInboxFeed';
import { inboxCounts } from '../Decision/Collection/collection';
import { useJobsFeedSnapshot } from '../../hooks/useJobsFeed';
import { useSidebarLists } from '../../hooks/useSidebarLists';
import type { Counted, Totals } from '../Landscape/art/types';

/**
 * How much of each place Home shows, from what the sidebar already reads:
 * projects and sessions as it lists them, sleeping ones too, jobs as its Jobs
 * badge counts them, and the Inbox as its badge does. A total is null until it
 * is known, which is never the same as none.
 */
export function useActivity(): { totals: Totals; lost: Counted[]; ready: boolean; retry: () => void } {
  const { conversations, loading, error, invalidateConversations } = useConversations();
  const lists = useSidebarLists();
  const jobsFeed = useJobsFeedSnapshot();
  const inboxFeed = useInboxFeed();
  const refreshInbox = useRefreshInbox();
  const { refresh: refreshJobs } = jobsFeed;

  const unlisted = loading || (error !== null && conversations.length === 0);
  const projects = unlisted ? null : lists.projects.length + lists.sleepingProjects.length;
  const sessions = unlisted ? null : lists.pinned.length + lists.sessions.length + lists.sleepingSessions.length;
  const jobs = jobsFeed.data?.activeCount ?? null;
  const counts = inboxCounts(inboxFeed.data);
  const inbox = inboxFeed.data ? counts.work + counts.decisions : null;
  const totals = useMemo<Totals>(() => ({ projects, sessions, jobs, inbox }), [projects, sessions, jobs, inbox]);

  const lost: Counted[] = [];
  if (!loading && unlisted) lost.push('projects', 'sessions');
  if (jobs === null && jobsFeed.isError) lost.push('jobs');
  if (inbox === null && inboxFeed.isError) lost.push('inbox');

  const retry = useCallback(() => {
    void invalidateConversations();
    refreshJobs();
    refreshInbox();
  }, [invalidateConversations, refreshJobs, refreshInbox]);
  return { totals, lost, ready: !loading, retry };
}
