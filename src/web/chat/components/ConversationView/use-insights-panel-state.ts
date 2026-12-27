import { useCallback, useState, useSyncExternalStore } from 'react';

const DESKTOP_MIN_WIDTH = 768;

// The panel is a docked sidebar on desktop and a full-screen overlay on mobile,
// so the stored flag is a desktop preference. A mobile view always starts
// closed: ConversationView is keyed by conversation, so a remembered "open"
// would put the overlay back over every session navigated to — a worker card
// opened from the panel would land on a blank screen with its messages behind.
function isDesktopViewport(): boolean {
  return typeof window !== 'undefined' && window.innerWidth >= DESKTOP_MIN_WIDTH;
}

function persistPreference(open: boolean): void {
  if (!isDesktopViewport()) return;
  try {
    localStorage.setItem('insightsPanelOpen', String(open));
  } catch {
    // Ignore localStorage write failures.
  }
}

/** At these widths both side panels leave the conversation under 330 pixels, down to 70, so only one is docked at a time. */
const ROOM_FOR_ONE = '(min-width: 768px) and (max-width: 1023px)';
function watchRoom(watcher: () => void): () => void {
  const query = window.matchMedia?.(ROOM_FOR_ONE);
  query?.addEventListener('change', watcher);
  return () => query?.removeEventListener('change', watcher);
}
const HELD_SIDEWAYS = '(max-height: 480px)';
const roomForOne = (): boolean => window.matchMedia?.(ROOM_FOR_ONE).matches ?? false;

/** `sidebar` is the sessions sidebar on the other side. Where there is room for one, it covers this panel's choice while open, and opening this panel closes it. */
export function useInsightsPanelState(sidebar: { open: boolean; toggle?: () => void }): {
  insightsPanelOpen: boolean;
  toggleInsightsPanel: () => void;
  closeInsightsPanel: () => void;
} {
  const [wanted, setInsightsPanelOpen] = useState(() => {
    if (!isDesktopViewport()) return false;
    try {
      const stored = localStorage.getItem('insightsPanelOpen');
      if (stored !== null) return stored === 'true';
    } catch {
      // Ignore localStorage read failures.
    }
    // A phone held sideways is as wide as a small desktop, and has no height to spare for less width.
    return !(window.matchMedia?.(HELD_SIDEWAYS).matches ?? false);
  });

  const { open: sidebarOpen, toggle: toggleSidebar } = sidebar;
  const givesWay = useSyncExternalStore(watchRoom, roomForOne) && sidebarOpen;

  const toggleInsightsPanel = useCallback(() => {
    if (givesWay && toggleSidebar) {
      persistPreference(true);
      setInsightsPanelOpen(true);
      toggleSidebar();
      return;
    }
    setInsightsPanelOpen((prev) => {
      const next = !prev;
      persistPreference(next);
      return next;
    });
  }, [givesWay, toggleSidebar]);

  const closeInsightsPanel = useCallback(() => {
    persistPreference(false);
    setInsightsPanelOpen(false);
  }, []);

  return {
    insightsPanelOpen: wanted && !givesWay,
    toggleInsightsPanel,
    closeInsightsPanel,
  };
}
