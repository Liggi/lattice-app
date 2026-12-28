import { useEffect } from 'react';

export function useDocumentTitle(params: {
  conversationSummary: { customName?: string | null; projectName?: string | null; topic?: string | null } | null;
  insights?: { context?: { mission?: string } | null; purpose?: string | null } | null;
  conversationTitle: string;
}): void {
  const { conversationSummary, insights, conversationTitle } = params;

  useEffect(() => {
    // Priority, as on the sidebar card: custom name > project name > mission > purpose > local topic > default
    const title = conversationSummary?.customName
      || conversationSummary?.projectName
      || insights?.context?.mission
      || insights?.purpose
      || conversationSummary?.topic
      || (conversationTitle !== 'Conversation' ? conversationTitle : null);

    if (title) {
      const truncated = title.length > 50 ? `${title.slice(0, 47)}...` : title;
      document.title = `Lattice · ${truncated}`;
    } else {
      document.title = 'Lattice';
    }

    return () => {
      document.title = 'Lattice';
    };
  }, [conversationTitle, conversationSummary, insights]);
}
