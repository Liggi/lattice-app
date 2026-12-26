import { useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { useConversations } from '../contexts/ConversationsContext';
import type { UnifiedConversationSummary } from '../types';
import { useVisits } from './visits';

export function conversationIn(pathname: string): string | null {
  const match = /^\/c\/([^/]+)/.exec(pathname);
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

/** The conversations you opened, most recent first, without the one on screen: the first is the way back. */
export function useVisited(): UnifiedConversationSummary[] {
  const visits = useVisits();
  const { conversations } = useConversations();
  const here = conversationIn(useLocation().pathname);
  return useMemo(() => {
    const byId = new Map(conversations.map((conversation) => [conversation.conversationId, conversation]));
    return visits.flatMap((id) => {
      const conversation = byId.get(id);
      return conversation && !conversation.archived && id !== here ? [conversation] : [];
    });
  }, [conversations, here, visits]);
}
