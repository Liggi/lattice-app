/* oxlint-disable react-doctor/no-cascading-set-state, react-doctor/no-giant-component, react-doctor/prefer-useReducer, react-doctor/no-render-in-render, react-doctor/no-effect-event-handler */
import React, { type JSX, useCallback, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import { ErrorBoundary } from '../ErrorBoundary';
import {
  Activity,
  PanelLeft,
  Plus,
  ChevronDown, ChevronRight,
  Crosshair,
  Ellipsis,
  House,
  Inbox,
  Moon,
  Search,
  Settings,
  type LucideIcon,
} from 'lucide-react';
import { useCommandPalette } from '../CommandPalette/CommandPalette';
import { useAnnotate } from '../Annotations/AnnotationsProvider';
import { isApplePlatform, Kbd } from '../shared/StateGlyph';
import { useFeedbackInboxUnread, useFeedbackStatus } from '../../hooks/useFeedback';
import { useInboxFeed } from '../../hooks/useInboxFeed';
import { useJobsFeed } from '../../hooks/useJobsFeed';
import { SessionCard } from '../shared/SessionCard';
import { PluginBadgeWatcher, PluginSidebarLinks } from '../../plugins/PluginSidebarLinks';
import { NavIcon, navRingClass, NavTabCount, type NavBadgeTone } from '../shared/NavCount';
import { pluginPagePath, usePlugins } from '../../plugins/PluginsContext';
import { partitionPluginLinks } from '../../plugins/plugin-sidebar-placement';
import { LatticeLogo } from '../shared/LatticeLogo';

import { Tooltip, TooltipContent, TooltipContentPlain, TooltipProvider, TooltipTrigger } from '../ui/tooltip';
import { ArchivedSessionList } from './ArchivedSessionList';
import { UpdateNotice } from '../Update/UpdateNotice';
import { useOpenSettings } from '../Settings/settings-route';
import { useConversations } from '../../contexts/ConversationsContext';
import { archivedSidebarQueryKey, useArchivedSidebarSessions } from '../../hooks/useArchivedSidebarSessions';
import { useTeamStatus, type TeamRuntimeStatus } from '../../hooks/useTeamStatus';
import { useAmbientReads } from '../../hooks/useAmbientReads';
import { usePreferencesContext } from '../../contexts/PreferencesContext';
import { useUserSendMarks } from '../shared/user-send-marks';
import { api } from '../../services/api';
import { useSidebarLists } from '../../hooks/useSidebarLists';
import type { UnifiedConversationSummary } from '../../types';
import { usePixels } from '../../utils/pixels';
import { parseJson } from '../../../../utils/json.js';
import { LeavingRow, type ShownRow, useLeavingRows } from '../../hooks/useLeavingRows';
import { NavJoin } from '../shared/NavJoin';


const COLLAPSED_KEY = 'lattice-sidebar-collapsed';

function loadCollapsed(): Record<string, boolean> {
  try {
    const stored = localStorage.getItem(COLLAPSED_KEY);
    if (!stored) return {};
    const parsed: unknown = parseJson(stored);
    if (!parsed || typeof parsed !== 'object') return {};
    const result: Record<string, boolean> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'boolean') {
        result[key] = value;
      }
    }
    return result;
  } catch {
    return {};
  }
}

type SessionNameAction = 'rename';

function conversationIdOf(conversation: UnifiedConversationSummary): string {
  return conversation.conversationId;
}

// ============================================================================
// COLLAPSIBLE GROUP
// ============================================================================

// Section labels line up with the icons inside the rows' 28px icon column
// (px-2 + ~7px optical inset), not the outer edge of the row hover box.
const SECTION_HEADER_PAD = 'pl-[15px] pr-2';

// A group is a label row and its items. The label is text, not a bar: 12px
// medium in the tertiary grey, with the count beside it and a chevron that only
// shows on hover. Group colour does not encode state; the rows do.
function CollapsibleGroup({
  title, count, isCollapsed, onToggle, headerRight, children
}: {
  title: string; count?: number; isCollapsed?: boolean; onToggle: () => void;
  headerRight?: React.ReactNode; children: React.ReactNode;
}) {
  return (
    <div>
      <button
        onClick={onToggle}
        aria-expanded={!isCollapsed}
        className={`group/sec w-full flex items-center gap-1.5 ${SECTION_HEADER_PAD} py-1 mb-0.5 rounded-sm text-xs font-medium cursor-pointer transition-colors ${
          isCollapsed ? 'text-fg-3 hover:text-fg-2' : 'text-fg-2 hover:text-fg'
        }`}
      >
        <span>{title}</span>
        {count !== undefined && <span className="tabular-nums">{count}</span>}
        <span className="opacity-60 group-hover/sec:opacity-100 transition-opacity">
          {isCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
        </span>
        {headerRight && <span className="ml-auto">{headerRight}</span>}
      </button>
      {!isCollapsed && (
        <div className="flex flex-col gap-px">
          {children}
        </div>
      )}
    </div>
  );
}

// A list's Sleeping rows, folded under one quiet row at the end of the list.
// It sits in the list like a row: a moon in the cards' icon column and the
// label in their title column, lighter and dimmer than the section title, with
// the chevron after the label. It gets extra space when an awake row is above.
function SleepingGroup({
  isCollapsed, onToggle, testId, children,
}: {
  isCollapsed: boolean; onToggle: () => void; testId: string; children: React.ReactNode;
}) {
  const Chevron = isCollapsed ? ChevronRight : ChevronDown;
  return (
    <div data-testid={testId} className="flex flex-col gap-px not-first:mt-2">
      <button
        onClick={onToggle}
        aria-expanded={!isCollapsed}
        className="nav-row flex w-full items-center gap-2.5 px-2 py-1 rounded-sm text-[11.5px] text-fg-3/70 hover:text-fg-2 hover:bg-surface-2 cursor-pointer"
      >
        <span className="flex w-7 shrink-0 justify-center"><Moon size={13} strokeWidth={1.75} /></span>
        <span>Sleeping</span>
        <Chevron size={11} className="-ml-1.5 opacity-60" />
      </button>
      {!isCollapsed && children}
    </div>
  );
}

/** A row at the top of the sidebar: an icon in the cards' icon column, a name, and sometimes a count on the icon. */
function NavRow({ icon: Icon, label, count = 0, tone = 'activity', active = false, trailing, ...button }: {
  icon: LucideIcon; label: string; count?: number; tone?: NavBadgeTone; active?: boolean; trailing?: React.ReactNode;
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const waiting = count > 0 && tone === 'attention';
  return (
    <button
      type="button"
      className={`nav-row flex w-full items-center gap-2.5 px-2 py-1.5 rounded-sm text-sm transition-colors cursor-pointer ${navRingClass(active)} ${
        active ? 'bg-surface-2 text-fg' : 'text-fg-2 hover:text-fg hover:bg-surface'
      }`}
      {...button}
    >
      <span className="flex w-7 shrink-0 justify-center">
        <NavIcon n={count} tone={tone}>
          <Icon size={16} className={waiting ? 'text-[#d6d3d1]' : active ? 'text-fg-2' : 'nav-row-dim text-fg-3'} />
        </NavIcon>
      </span>
      <span className={`flex-1 text-left ${waiting ? 'text-fg font-medium' : ''}`}>{label}</span>
      {trailing}
    </button>
  );
}

// ============================================================================
// MAIN SIDEBAR COMPONENT
// ============================================================================

interface CrossSessionSidebarProps {
  currentSessionId?: string;
  isOpen: boolean;
  onClose: () => void;
  onOpen: () => void;
}

/** The sessions sidebar; one that throws shows a retry line, not the App error page. */
export function CrossSessionSidebar(props: CrossSessionSidebarProps): JSX.Element {
  return <ErrorBoundary name="Sessions sidebar" inline><CrossSessionSidebarContent {...props} /></ErrorBoundary>;
}

function CrossSessionSidebarContent({
  currentSessionId,
  isOpen,
  onClose,
  onOpen: _onOpen,
}: CrossSessionSidebarProps): JSX.Element | null {
  const navigate = useNavigate();
  const location = useLocation();
  const { links: pluginLinks } = usePlugins();
  const pluginSections = useMemo(() => partitionPluginLinks(pluginLinks), [pluginLinks]);
  const [inboxPluginCounts, setInboxPluginCounts] = useState<Record<string, number>>({});
  const handleInboxPluginCount = useCallback((id: string, count: number) => {
    setInboxPluginCounts((prev) => (prev[id] === count ? prev : { ...prev, [id]: count }));
  }, []);
  const onInboxPage = location.pathname === '/inbox'
    || location.pathname === '/feedback'
    || pluginSections.inbox.some((link) => location.pathname === pluginPagePath(link.pluginId, link.path));
  const onHomePage = location.pathname === '/';
  const pixels = usePixels();
  const onRunningPage = location.pathname === '/running' || location.pathname === '/lab/running';
  const onMorePage = onRunningPage || pluginSections.more.some((link) => location.pathname === pluginPagePath(link.pluginId, link.path));
  const onSettingsPage = location.pathname.startsWith('/settings');
  const openSettings = useOpenSettings();
  const { data: inboxFeed } = useInboxFeed();
  const { data: jobsFeed } = useJobsFeed({ active: false });
  // How many jobs run now, plainly: a stall or failure is its agent's to deal with, not an alarm here.
  const runningActive = jobsFeed?.activeCount ?? 0;
  const inboxPriority = inboxFeed?.priorityCount ?? 0;
  const feedbackInbox = useFeedbackStatus()?.inbox === true;
  const feedbackUnread = useFeedbackInboxUnread(feedbackInbox);
  const inboxPluginTotal = useMemo(
    () => Object.values(inboxPluginCounts).reduce((sum, n) => sum + n, 0),
    [inboxPluginCounts]
  );
  const inboxTotal = inboxPriority + (feedbackUnread ?? 0) + inboxPluginTotal;
  const queryClient = useQueryClient();
  const palette = useCommandPalette();
  const annotate = useAnnotate();
  const { loading, recentActions, invalidateConversations, recentlyCompletedSessions } = useConversations();

  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(loadCollapsed);
  const [sessionNameActions, setSessionNameActions] = useState<Record<string, SessionNameAction | undefined>>({});

  const toggleCollapse = useCallback((group: string, defaultCollapsed = false) => {
    setCollapsed(prev => {
      const currentState = prev[group] ?? defaultCollapsed;
      const next = { ...prev, [group]: !currentState };
      localStorage.setItem(COLLAPSED_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  // A project is a coordinator conversation: opening it lands in the
  // coordinator's thread, and its name is the conversation's custom name.
  // Projects, pinned sessions and sessions each keep a fixed order, newest
  // created first, and sleeping ones drop into a Sleeping group; see sidebarLists.
  const {
    projects, sleepingProjects, pinned: pinnedSessions, sessions: unpinnedSessions, sleepingSessions,
  } = useSidebarLists();
  const activeSessions = useMemo(
    () => [...pinnedSessions, ...unpinnedSessions, ...sleepingSessions],
    [pinnedSessions, unpinnedSessions, sleepingSessions]
  );
  // A row whose session has left its list (archived, put to sleep, pinned) closes up rather than vanishing.
  const projectRows = useLeavingRows('sidebar:projects', projects, conversationIdOf, !loading);
  const sleepingProjectRows = useLeavingRows('sidebar:sleeping-projects', sleepingProjects, conversationIdOf, !loading);
  const pinnedRows = useLeavingRows('sidebar:pinned', pinnedSessions, conversationIdOf, !loading);
  const sessionRows = useLeavingRows('sidebar:sessions', unpinnedSessions, conversationIdOf, !loading);
  const sleepingSessionRows = useLeavingRows('sidebar:sleeping-sessions', sleepingSessions, conversationIdOf, !loading);
  const sleepingProjectsCollapsed = collapsed.sleepingProjects ?? true;
  const sleepingSessionsCollapsed = collapsed.sleepingSessions ?? true;
  const toolsCollapsed = collapsed.tools ?? true;
  const experimentalCollapsed = collapsed.experimental ?? true;
  const moreOpen = !(collapsed.more ?? true);
  const MoreChevron = moreOpen ? ChevronDown : ChevronRight;
  const runningInMore = !moreOpen && runningActive ? `${runningActive} ${runningActive === 1 ? 'job' : 'jobs'} running` : undefined;
  const archivedCollapsed = collapsed.archived ?? true;
  const { archivedSessions, isLoading: archivedLoading } = useArchivedSidebarSessions({
    enabled: isOpen && !archivedCollapsed,
  });
  const workspaceArchivedSessions = useMemo(
    () => archivedSessions,
    [archivedSessions]
  );
  // Argus's reads supply each card's stable purpose and relationship line. Only polled while
  // the sidebar is open — a closed sidebar renders no cards to put them on — and only on a
  // machine where an ambient watcher has written a scan.
  const { serverConfig } = usePreferencesContext();
  const { readsBySessionId: ambientReads } = useAmbientReads({ enabled: isOpen && serverConfig?.ambientScan === true });
  // Argus's arrow is as old as the scan that produced it. These marks say where
  // the reader has already acted since, so a card stops asking for a reply they
  // has sent while the next scan catches up.
  const userSendMarks = useUserSendMarks();
  const { teamStatuses } = useTeamStatus(activeSessions);
  const getTeamStatusForSession = useCallback((teamName?: string | null): TeamRuntimeStatus | undefined => {
    const normalized = teamName?.trim();
    if (!normalized) return undefined;
    return teamStatuses[normalized];
  }, [teamStatuses]);

  // On a phone the sidebar covers the page, so going somewhere puts it away.
  const closeOnPhone = () => { if (window.innerWidth < 768) onClose(); };
  const goTo = (path: string) => {
    void navigate(path);
    closeOnPhone();
  };

  const handleSessionClick = useCallback((conversationId: string) => {
    if (conversationId.startsWith('pending-')) {
      return;
    }
    if (conversationId !== currentSessionId) {
      void navigate(`/c/${conversationId}`);
      // Auto-close sidebar on narrow screens after selecting a session
      if (window.innerWidth < 768) {
        onClose();
      }
    }
  }, [currentSessionId, navigate, onClose]);

  const markSessionNameAction = useCallback((conversationId: string, action?: SessionNameAction) => {
    setSessionNameActions((prev) => ({ ...prev, [conversationId]: action }));
  }, []);

  const handleRenameSessionName = useCallback(async (conversation: UnifiedConversationSummary, nextName: string) => {
    const { conversationId } = conversation;
    if (!conversationId || conversationId.startsWith('pending-')) return;
    if (sessionNameActions[conversationId]) return;

    const trimmed = nextName.trim();
    if (!trimmed) return;

    markSessionNameAction(conversationId, 'rename');
    try {
      await api.unifiedUpdateConversation(conversationId, { customName: trimmed });
      await invalidateConversations();
    } catch (error) {
      console.error('Failed to rename session:', error);
    } finally {
      markSessionNameAction(conversationId, undefined);
    }
  }, [invalidateConversations, markSessionNameAction, sessionNameActions]);

  const handleRestoreArchivedSession = useCallback(async (conversationId: string) => {
    if (!conversationId || conversationId.startsWith('pending-')) return;
    try {
      await api.unifiedUpdateConversation(conversationId, { archived: false });
      await Promise.all([
        invalidateConversations(),
        queryClient.invalidateQueries({ queryKey: archivedSidebarQueryKey }),
      ]);
    } catch (error) {
      console.error('Failed to restore archived session:', error);
      throw error;
    }
  }, [invalidateConversations, queryClient]);

  const renderCard = (conversation: UnifiedConversationSummary, withTeamStatus: boolean) => (
    <SessionCard
      conversation={conversation}
      ambientRead={ambientReads.get(conversation.conversationId) ?? null}
      userSentAt={userSendMarks[conversation.conversationId] ?? null}
      teamStatus={withTeamStatus ? getTeamStatusForSession(conversation.teamName) : undefined}
      isCurrent={conversation.conversationId === currentSessionId}
      onClick={() => handleSessionClick(conversation.conversationId)}
      recentActions={recentActions[conversation.conversationId]}
      recentlyCompleted={recentlyCompletedSessions.has(conversation.conversationId)}
      onRenameSessionName={handleRenameSessionName}
      isRenamingSessionName={sessionNameActions[conversation.conversationId] === 'rename'}
    />
  );

  // The list's scroller, held in state so the selected row's join is placed before the first paint.
  const [listEl, setListEl] = useState<HTMLDivElement | null>(null);
  const renderRows = (rows: Array<ShownRow<UnifiedConversationSummary>>, withTeamStatus: boolean) => rows.map((row) => (
    <LeavingRow key={row.id} leavingSince={row.leavingSince} gap={1}>
      {renderCard(row.item, withTeamStatus)}
    </LeavingRow>
  ));

  // Don't render anything when sidebar is closed - header has the toggle button
  if (!isOpen) {
    return null;
  }

  return (
    <TooltipProvider>
    <aside className="nav-join-rail absolute inset-0 z-40 md:relative md:inset-auto md:z-auto w-full md:w-[288px] md:max-w-[288px] bg-bg-2 flex-shrink-0 flex flex-col h-full">
      {/* Brand and close. The wordmark lives here, not in the header, so the
          header can carry what the session is about. */}
      <div className="flex items-center justify-between pl-5 pr-4 pt-4 pb-1.5">
        <span className="flex items-center gap-2" aria-label="Lattice">
          <LatticeLogo size={28} interactive={true} colorScheme="gradient" />
          <span className="wordmark text-[15px] text-white">lattice</span>
        </span>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              onClick={onClose}
              className="p-1.5 ui-icon-btn text-fg-3"
              aria-label="Close sidebar"
            >
              <PanelLeft size={16} />
            </button>
          </TooltipTrigger>
          <TooltipContent>
            Close sidebar
          </TooltipContent>
        </Tooltip>
      </div>

      {/* Session list */}
      <div ref={setListEl} className="nav-join-host relative flex-1 overflow-y-auto px-3 pt-2 pb-3 flex flex-col gap-5">
        <NavJoin host={listEl} selector="[data-current], [aria-current='page']" name="sidebar" />
        {/* Home, Search and Inbox sit at the top rail, then plugins that ask to, then the pages visited less often under
            More. Messages and Feedback consolidate inside Inbox. */}
        <div className="flex flex-col gap-px pb-1">
          <PluginBadgeWatcher links={pluginSections.inbox} onCount={handleInboxPluginCount} />
          {pixels && <NavRow
            icon={House} label="Home" active={onHomePage} data-testid="sidebar-home"
            aria-current={onHomePage ? 'page' : undefined} onClick={() => goTo('/')}
          />}
          <NavRow
            icon={Search} label="Search" data-testid="sidebar-search"
            onClick={() => { closeOnPhone(); palette.open(); }}
            trailing={(
              <span className="hidden md:flex gap-1" aria-hidden="true">
                <Kbd>{isApplePlatform() ? '⌘' : 'Ctrl'}</Kbd><Kbd>K</Kbd>
              </span>
            )}
          />
          <NavRow
            icon={Inbox} label="Inbox" count={inboxTotal} tone="attention" active={onInboxPage} data-testid="sidebar-inbox"
            aria-label={inboxTotal ? `Inbox, ${inboxTotal} waiting` : 'Inbox'}
            aria-current={onInboxPage ? 'page' : undefined} onClick={() => goTo('/inbox')}
          />
          <PluginSidebarLinks links={pluginSections.top} onNavigate={closeOnPhone} />
          {/* Closed, More stands for what is inside it: it says how many jobs are running, and is marked when its page is open. */}
          <NavRow
            icon={Ellipsis} label="More" active={!moreOpen && onMorePage} data-testid="sidebar-more"
            data-current={!moreOpen && onMorePage ? '' : undefined}
            aria-label={runningInMore ? `More, ${runningInMore}` : 'More'} title={runningInMore}
            aria-expanded={moreOpen} aria-controls="sidebar-more" onClick={() => toggleCollapse('more', true)}
            trailing={(
              <>
                {!moreOpen && <NavTabCount n={runningActive} tone="activity" icon={Activity} />}
                <MoreChevron size={12} className="opacity-60" />
              </>
            )}
          />
          {moreOpen && (
            <div id="sidebar-more" role="group" aria-label="More" className="flex flex-col gap-px pl-3">
              <NavRow
                icon={Activity} label="Jobs" count={runningActive} active={onRunningPage} data-testid="sidebar-running"
                aria-label={runningActive ? `Jobs, ${runningActive} running` : 'Jobs'}
                aria-current={onRunningPage ? 'page' : undefined} onClick={() => goTo('/running')}
              />
              <PluginSidebarLinks links={pluginSections.more} onNavigate={closeOnPhone} />
            </div>
          )}
        </div>

        <div data-testid="projects-section">
          <div className={`flex items-center justify-between ${SECTION_HEADER_PAD} pb-1.5 text-xs font-medium text-fg-3`}>
            <span>Projects</span>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  onClick={() => {
                    void navigate('/new?coordinator=1&mode=bypassPermissions');
                    if (window.innerWidth < 768) onClose();
                  }}
                  className="p-0.5 rounded-[4px] text-fg-3 hover:text-fg hover:bg-surface-2 cursor-pointer"
                  aria-label="New project"
                >
                  <Plus size={14} />
                </button>
              </TooltipTrigger>
              <TooltipContent>New project</TooltipContent>
            </Tooltip>
          </div>
          {!loading && projectRows.length === 0 && sleepingProjectRows.length === 0 && (
            <div className={`${SECTION_HEADER_PAD} py-1.5 text-xs text-fg-3`}>No projects yet</div>
          )}
          {(projectRows.length > 0 || sleepingProjectRows.length > 0) && (
            <div className="flex flex-col gap-px">
              {renderRows(projectRows, false)}
              {sleepingProjectRows.length > 0 && (
                <SleepingGroup
                  testId="sleeping-projects"
                  isCollapsed={sleepingProjectsCollapsed} onToggle={() => toggleCollapse('sleepingProjects', true)}
                >
                  {renderRows(sleepingProjectRows, false)}
                </SleepingGroup>
              )}
            </div>
          )}
        </div>

        <div>
          <div className={`flex items-center justify-between ${SECTION_HEADER_PAD} pb-1.5 text-xs font-medium text-fg-3`}>
            <span>Sessions</span>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  onClick={() => {
                    void navigate('/new?provider=claude&mode=bypassPermissions');
                    if (window.innerWidth < 768) onClose();
                  }}
                  className="p-0.5 rounded-[4px] text-fg-3 hover:text-fg hover:bg-surface-2 cursor-pointer"
                  aria-label="New session"
                >
                  <Plus size={14} />
                </button>
              </TooltipTrigger>
              <TooltipContent>New session</TooltipContent>
            </Tooltip>
          </div>

          {loading ? (
            // Loading skeleton - mirrors the SessionCard row: tile, title, second line
            <div className="flex flex-col gap-px">
              {['session-skeleton-1', 'session-skeleton-2', 'session-skeleton-3'].map((skeletonId) => (
                <div key={skeletonId} className="flex items-start gap-2.5 px-2 py-1.5 animate-pulse">
                  <div className="mt-0.5 h-7 w-7 rounded-[7px] bg-surface" />
                  <div className="flex-1 space-y-1.5 pt-1">
                    <div className="h-3 w-4/5 rounded bg-surface" />
                    <div className="h-2.5 w-3/5 rounded bg-surface" />
                  </div>
                </div>
              ))}
            </div>
          ) : pinnedRows.length + sessionRows.length + sleepingSessionRows.length === 0 ? (
            <div className="px-2 py-6 text-center text-sm text-fg-3">
              No active sessions
            </div>
          ) : (
            <div className="flex flex-col gap-5">
              {/* Pinned sessions sit above the rest */}
              {pinnedRows.length > 0 && (
                <CollapsibleGroup
                  title="Pinned"
                  isCollapsed={collapsed.pinned} onToggle={() => toggleCollapse('pinned')}
                >
                  {renderRows(pinnedRows, true)}
                </CollapsibleGroup>
              )}

              {(sessionRows.length > 0 || sleepingSessionRows.length > 0) && (
                <div className="flex flex-col gap-px">
                  {renderRows(sessionRows, true)}
                  {sleepingSessionRows.length > 0 && (
                    <SleepingGroup
                      testId="sleeping-sessions"
                      isCollapsed={sleepingSessionsCollapsed} onToggle={() => toggleCollapse('sleepingSessions', true)}
                    >
                      {renderRows(sleepingSessionRows, true)}
                    </SleepingGroup>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {(pluginSections.tools.length > 0 || pluginSections.experimental.length > 0 || !loading) && (
          <div className="border-t border-line/70 pt-3 flex flex-col gap-1.5" data-testid="sidebar-utility-footer">
            {pluginSections.tools.length > 0 && (
              <div data-testid="sidebar-tools-section">
                <CollapsibleGroup
                  title="Tools"
                  isCollapsed={toolsCollapsed}
                  onToggle={() => toggleCollapse('tools', true)}
                >
                  <PluginSidebarLinks
                    links={pluginSections.tools}
                    onNavigate={() => { if (window.innerWidth < 768) onClose(); }}
                  />
                </CollapsibleGroup>
              </div>
            )}

            {pluginSections.experimental.length > 0 && (
              <div data-testid="sidebar-experimental-section">
                <CollapsibleGroup
                  title="Experimental"
                  isCollapsed={experimentalCollapsed}
                  onToggle={() => toggleCollapse('experimental', true)}
                >
                  <PluginSidebarLinks
                    links={pluginSections.experimental}
                    onNavigate={() => { if (window.innerWidth < 768) onClose(); }}
                  />
                </CollapsibleGroup>
              </div>
            )}

            {!loading && (
              <CollapsibleGroup
                title="Archived"
                isCollapsed={archivedCollapsed}
                onToggle={() => toggleCollapse('archived', true)}
              >
                <ArchivedSessionList
                  archivedSessions={workspaceArchivedSessions}
                  currentSessionId={currentSessionId}
                  isLoading={archivedLoading}
                  onSelectSession={handleSessionClick}
                  onRestoreSession={handleRestoreArchivedSession}
                />
              </CollapsibleGroup>
            )}
          </div>
        )}
      </div>

      {/* Pinned footer: the update notice when there is one, then Settings on the rows' icon column, with Annotate as an icon at the right when screen annotations are on. */}
      <div className="shrink-0 flex flex-col gap-px border-t border-line/70 px-3 pt-2" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 0.5rem)' }}>
        <UpdateNotice />
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              if (!onSettingsPage) openSettings();
              if (window.innerWidth < 768) onClose();
            }}
            data-testid="sidebar-settings"
            aria-current={onSettingsPage ? 'page' : undefined}
            className={`nav-row nav-row-inset flex flex-1 items-center gap-2.5 px-2 py-1.5 rounded-sm text-sm transition-colors cursor-pointer ${
              onSettingsPage ? 'bg-surface-2 text-fg' : 'text-fg-2 hover:text-fg hover:bg-surface'
            }`}
          >
            <span className="flex w-7 shrink-0 justify-center"><Settings size={16} className={onSettingsPage ? 'text-fg-2' : 'nav-row-dim text-fg-3'} /></span>
            <span className="flex-1 text-left">Settings</span>
          </button>
          {annotate.enabled && <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => {
                  if (window.innerWidth < 768) onClose();
                  annotate.start();
                }}
                data-testid="sidebar-annotate"
                aria-label="Annotate"
                aria-pressed={annotate.active}
                className={`flex h-10 w-10 md:h-8 md:w-8 shrink-0 items-center justify-center rounded-sm transition-colors cursor-pointer ${
                  annotate.active ? 'bg-accent/15 text-accent' : 'text-fg-3 hover:text-fg hover:bg-surface'
                }`}
              >
                <Crosshair size={16} />
              </button>
            </TooltipTrigger>
            <TooltipContentPlain className="flex items-center gap-2 py-1 pl-2.5 pr-1">
              Annotate
              <span className="flex gap-1"><Kbd>{isApplePlatform() ? '⌥' : 'Alt'}</Kbd><Kbd>A</Kbd></span>
            </TooltipContentPlain>
          </Tooltip>}
        </div>
      </div>
    </aside>

    </TooltipProvider>
  );
}
