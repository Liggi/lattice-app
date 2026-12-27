/**
 * The notifications tray and the running jobs, both opened over whatever is on
 * screen from the head of the sidebar. The provider holds which is open and
 * what each sidebar and header shows of them.
 */

import { createContext, type JSX, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useInboxFeed } from '../../hooks/useInboxFeed';
import { useFeedbackInboxUnread, useFeedbackStatus } from '../../hooks/useFeedback';
import { useJobsFeed } from '../../hooks/useJobsFeed';
import { usePageParts } from '../../navigation/shortcuts';
import { pluginPagePath, usePlugins, type PluginLink } from '../../plugins/PluginsContext';
import { parseBadgeCount, partitionPluginLinks } from '../../plugins/plugin-sidebar-placement';
import { ErrorBoundary } from '../ErrorBoundary';
import { NavIcon } from '../shared/NavCount';
import { RunningList } from './RunningList';
import { TrayList } from './TrayList';
import { TrayPanel } from './TrayPanel';
import { askingConversations, trayEntries, waitingCount, type PluginBadge } from './tray';

export type TrayName = 'notifications' | 'jobs';

interface NotificationsApi {
  /** How many things wait on the user. */
  waiting: number;
  /** How many jobs run now. */
  running: number;
  open: TrayName | null;
  show: (name: TrayName) => void;
  /** Gives the keyboard back to what opened it, unless something else is taking over. */
  close: (refocus?: boolean) => void;
  /** Whether a conversation's row has a question waiting on the user. */
  isAsking: (conversationId: string) => boolean;
}

const NotificationsContext = createContext<NotificationsApi>({
  waiting: 0, running: 0, open: null, show: () => {}, close: () => {}, isAsking: () => false,
});

export const useNotifications = (): NotificationsApi => useContext(NotificationsContext);

function BadgeReader({ link, onText }: { link: PluginLink; onText: (id: string, text: string | null) => void }): null {
  const text = link.useBadge?.() ?? null;
  useEffect(() => {
    onText(link.pluginId, text);
    return () => onText(link.pluginId, null);
  }, [link.pluginId, text, onText]);
  return null;
}

export function NotificationsProvider({ children }: { children: ReactNode }): JSX.Element {
  const [open, setOpen] = useState<TrayName | null>(null);
  const { data: feed } = useInboxFeed();
  const jobs = useJobsFeed({ active: open === 'jobs' });
  const { sidebar, panel } = usePageParts();
  const { links } = usePlugins();
  const inboxLinks = useMemo(() => partitionPluginLinks(links).inbox, [links]);
  const [badgeText, setBadgeText] = useState<Record<string, string | null>>({});
  const onText = useCallback((id: string, text: string | null) => {
    setBadgeText((prev) => (prev[id] === text ? prev : { ...prev, [id]: text }));
  }, []);

  // Reports other people sent, on the Lattice that receives them.
  const reports = useFeedbackInboxUnread(useFeedbackStatus()?.inbox === true) ?? 0;

  const badges = useMemo(() => [...inboxLinks.flatMap((link): PluginBadge[] => {
    const text = badgeText[link.pluginId];
    return text && parseBadgeCount(text) > 0 ? [{ pluginId: link.pluginId, label: link.label, to: pluginPagePath(link.pluginId, link.path), text: /^\s*\d+\s*$/.test(text) ? `${text.trim()} to review` : text }] : [];
  }), ...(reports > 0 ? [{ pluginId: 'feedback', label: 'Feedback', to: '/inbox?tab=feedback', text: `${reports} new ${reports === 1 ? 'report' : 'reports'}` }] : [])], [inboxLinks, badgeText, reports]);
  const entries = useMemo(() => trayEntries(feed, badges), [feed, badges]);
  const asking = useMemo(() => askingConversations(entries), [entries]);

  const opener = useRef<HTMLElement | null>(null);
  const covers = useRef([sidebar, panel]);
  covers.current = [sidebar, panel];
  const show = useCallback((name: TrayName) => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // On a phone the sidebar and the side panel cover the page, so they go: the tray then sits over the work, one close away from it.
    if (window.innerWidth < 768) for (const cover of covers.current) if (cover?.open) cover.toggle();
    setOpen(name);
  }, []);
  const close = useCallback((refocus = true) => {
    setOpen(null);
    const back = opener.current;
    opener.current = null;
    if (refocus) requestAnimationFrame(() => { if (back?.isConnected) back.focus({ preventScroll: true }); });
  }, []);

  // Going anywhere, by the tray's own links or not, leaves it.
  const { pathname } = useLocation();
  useEffect(() => setOpen(null), [pathname]);

  const waiting = waitingCount(entries);
  const running = jobs.data?.activeCount ?? 0;
  const api = useMemo((): NotificationsApi => ({
    waiting, running, open, show, close, isAsking: (id) => asking.has(id),
  }), [waiting, running, open, show, close, asking]);

  return (
    <NotificationsContext.Provider value={api}>
      {inboxLinks.map((link) => (
        <ErrorBoundary key={link.pluginId} name={`plugin badge ${link.pluginId}`} fallback={null}><BadgeReader link={link} onText={onText} /></ErrorBoundary>
      ))}
      {children}
      {open === 'notifications' && <TrayPanel key="notifications" title="Notifications" onClose={() => close()}><TrayList entries={entries} loaded={Boolean(feed)} onLeave={() => close(false)} /></TrayPanel>}
      {open === 'jobs' && <RunningList feed={jobs.data ?? null} error={jobs.error} onClose={() => close()} onLeave={() => close(false)} />}
    </NotificationsContext.Provider>
  );
}

/** A closed sidebar's button wears the count its bell would. */
export function OpenerIcon({ children }: { children: ReactNode }): JSX.Element {
  const { waiting } = useNotifications();
  return <NavIcon n={waiting} tone="attention">{children}</NavIcon>;
}
