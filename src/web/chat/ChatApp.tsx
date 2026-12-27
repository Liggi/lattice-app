/* oxlint-disable react-doctor/no-cascading-set-state, react-doctor/no-giant-component, react-doctor/prefer-useReducer, react-doctor/no-render-in-render, react-doctor/no-effect-event-handler */
import { type JSX, lazy, Suspense, useEffect, useState } from 'react';
import { Routes, Route, Navigate, useNavigate, useParams } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Layout } from './components/Layout/Layout';
import { ConversationView } from './components/ConversationView/ConversationView';
import { useActivity } from './components/Home/useActivity';
import { HomePage } from './components/Home/HomePage';
import { LandscapeKeeper } from './components/Landscape/LandscapeKeeper';
import { NewSessionView } from './components/NewSessionView/NewSessionView';
import { CrossSessionSidebar } from './components/CrossSessionSidebar';
import { useConversations } from './contexts/ConversationsContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { InboxPage } from './components/Inbox/InboxPage';
import { RunningPage } from './components/Running/RunningPage';
import { PluginsProvider } from './plugins/PluginsContext';
import { PluginPageView } from './plugins/PluginPageView';
import { CommandPaletteProvider } from './components/CommandPalette/CommandPalette';
import { NotificationsProvider } from './components/Notifications/NotificationsProvider';
import { NavigationKeys } from './navigation/NavigationKeys';
import { AnnotationsProvider } from './components/Annotations/AnnotationsProvider';

import { ConversationsProvider } from './contexts/ConversationsContext';
import { ActivityStreamProvider } from './contexts/ActivityStreamContext';

import { PreferencesProvider } from './contexts/PreferencesContext';
import { ToastProvider } from './components/Toast/Toast';
import { TooltipProvider } from './components/ui/tooltip';
import { AttentionFaviconController } from './hooks/useAttentionFavicon';
import { InboxChangeSync } from './hooks/useInboxFeed';
import { useSessionTabNavigation } from './hooks/useSessionTabNavigation';
import { useViewingPresence } from './hooks/useViewingPresence';
import { useSidebarLists } from './hooks/useSidebarLists';
import { usePixels } from './utils/pixels';
import { sidebarOrderedIds } from './utils/sidebar-ordering';
import { useSessionsSidebarState } from './hooks/useSessionsSidebarState';
import './styles/global.css';

// Initialize debug logger - captures console.warn to ~/lattice-debug.log
import './services/debug-logger';
import { api } from './services/api';

/**
 * Pages most visits never open, each fetched when it is. Bundled in, they and
 * their libraries (elkjs alone is 1.5MB) were over half of what a phone had to
 * download and parse before showing a conversation.
 */
const DevHub = lazy(() => import('./components/DevHub/DevHub').then((page) => ({ default: page.DevHub })));
const ChangelogPage = lazy(() => import('./components/Changelog/ChangelogPage').then((page) => ({ default: page.ChangelogPage })));
const CollapsedGroupLab = lazy(() => import('./components/CollapsedGroupCard/CollapsedGroupLab').then((page) => ({ default: page.CollapsedGroupLab })));
const QueuedMessagesLab = lazy(() => import('./components/ConversationView/QueuedMessagesLab').then((page) => ({ default: page.QueuedMessagesLab })));
const AnnotatedMessageLab = lazy(() => import('./components/MessageList/AnnotatedMessageLab').then((page) => ({ default: page.AnnotatedMessageLab })));
const GalleryLab = lazy(() => import('./components/MessageList/GalleryLab').then((page) => ({ default: page.GalleryLab })));
const MapIndexPage = lazy(() => import('./components/LearningMap/MapIndexPage').then((page) => ({ default: page.MapIndexPage })));
const MapCanvasPage = lazy(() => import('./components/LearningMap/MapCanvasPage').then((page) => ({ default: page.MapCanvasPage })));
const RunningLab = lazy(() => import('./components/Running/RunningLab').then((page) => ({ default: page.RunningLab })));
const SpatialMotionLab = lazy(() => import('./components/Lab/SpatialMotionLab').then((page) => ({ default: page.SpatialMotionLab })));
const CarveLab = lazy(() => import('./components/shared/carve/CarveLab').then((page) => ({ default: page.CarveLab })));
const loadSettings = () => import('./components/Settings/SettingsPage');
const SettingsPage = lazy(() => loadSettings().then((page) => ({ default: page.SettingsPage })));
const SettingsIndexRedirect = lazy(() => loadSettings().then((page) => ({ default: page.SettingsIndexRedirect })));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000, // 30 seconds before data is considered stale
      gcTime: 5 * 60 * 1000, // 5 minutes garbage collection
      refetchOnWindowFocus: true,
      retry: 1,
    },
  },
});

// Wrapper that renders CrossSessionSidebar outside the keyed ConversationView
// This prevents sidebar from remounting (and losing scroll position) on session changes
function ConversationViewWrapper(): JSX.Element {
  const { conversationId } = useParams<{ conversationId: string }>();
  const navigate = useNavigate();

  useSessionTabNavigation(conversationId);
  useViewingPresence(conversationId);

  // Sidebar state lives here so it persists across session changes
  const { sidebarOpen, openSidebar, closeSidebar, toggleSidebar } = useSessionsSidebarState();

  // Legacy sessions (Claude UUIDs, codex-*, etc.) are migrated on-demand into unified
  // conversations with a stable conv-* ID. Redirect early so the rest of the UI
  // only has to reason about unified IDs.
  useEffect(() => {
    if (!conversationId) return;

    if (conversationId.startsWith('conv-')) return;
    if (conversationId.startsWith('pending-')) {
      void navigate('/', { replace: true });
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const resolved = await api.resolveUnifiedConversationId(conversationId);
        if (cancelled) return;
        if (resolved.conversationId && resolved.conversationId.startsWith('conv-')) {
          void navigate(`/c/${resolved.conversationId}`, { replace: true });
          return;
        }
        void navigate('/', { replace: true });
      } catch (_error) {
        if (cancelled) return;
        void navigate('/', { replace: true });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [conversationId, navigate]);

  const resolvingLegacy = !!conversationId && !conversationId.startsWith('conv-');

  return (
    <div className="relative h-full flex overflow-hidden">
      <CrossSessionSidebar
        currentSessionId={conversationId}
        isOpen={sidebarOpen}
        onClose={closeSidebar}
        onOpen={openSidebar}
      />
      {resolvingLegacy ? (
        <main
          className="flex-1 min-w-0 flex items-center justify-center text-fg-2"
          aria-label="Conversation view"
        >
          <div className="text-sm">Resolving legacy session...</div>
        </main>
      ) : (
        <ConversationView
          key={conversationId}
          sidebarOpen={sidebarOpen}
          onToggleSidebar={toggleSidebar}
        />
      )}
    </div>
  );
}

// /sessions opens the sidebar's top row, or shows the empty state with the sidebar.
// It is where archiving a session goes next.
// The top row, not the newest conversation: coordinators dispatch workers all
// the time, so the newest was usually a worker the sidebar does not even list.
function FirstSessionRedirect(): JSX.Element {
  const navigate = useNavigate();
  const { conversations, loading } = useConversations();
  const sidebarLists = useSidebarLists();

  useSessionTabNavigation(undefined);

  const { sidebarOpen, openSidebar, closeSidebar, toggleSidebar } = useSessionsSidebarState();

  useEffect(() => {
    if (loading) return;

    const pending = new Set(conversations.filter(c => c.status === 'pending').map(c => c.conversationId));
    const first = sidebarOrderedIds(sidebarLists).find(id => id.startsWith('conv-') && !pending.has(id));
    if (first) {
      void navigate(`/c/${first}`, { replace: true });
    }
  }, [conversations, sidebarLists, loading, navigate]);

  if (loading) {
    return (
      <div className="h-full flex items-center justify-center">
        <div className="text-fg-3 text-sm">Loading sessions...</div>
      </div>
    );
  }

  return (
    <div className="relative h-full flex overflow-hidden">
      <CrossSessionSidebar
        currentSessionId={undefined}
        isOpen={sidebarOpen}
        onClose={closeSidebar}
        onOpen={openSidebar}
      />
      <NewSessionView
        sidebarOpen={sidebarOpen}
        onToggleSidebar={toggleSidebar}
      />
    </div>
  );
}

function NewSessionWrapper(): JSX.Element {
  useSessionTabNavigation(undefined);

  const { sidebarOpen, openSidebar, closeSidebar, toggleSidebar } = useSessionsSidebarState();

  return (
    <div className="relative h-full flex overflow-hidden">
      <CrossSessionSidebar
        currentSessionId={undefined}
        isOpen={sidebarOpen}
        onClose={closeSidebar}
        onOpen={openSidebar}
      />
      <NewSessionView
        sidebarOpen={sidebarOpen}
        onToggleSidebar={toggleSidebar}
      />
    </div>
  );
}

/** Home is a landscape. With pixel art off the app opens on the first session, as it did before there was one. */
const AppStart = (): JSX.Element => (usePixels() ? <HomeWrapper /> : <FirstSessionRedirect />);

/** A new install asks for the first piece of work. It stays put while that is being sent. */
function HomeOrFirstRun(props: { sidebarOpen: boolean; onToggleSidebar: () => void }): JSX.Element | null {
  const { totals } = useActivity();
  const [first, setFirst] = useState<boolean | null>(null);
  const known = totals.projects !== null && totals.sessions !== null;
  const empty = totals.projects === 0 && totals.sessions === 0;
  useEffect(() => {
    if (first !== null || !known) return;
    if (!empty) { setFirst(false); return; }
    let left = false;
    // Everything put away is not the same as nothing done yet.
    void api.listUnifiedConversations({ includeIdentityImage: false, archived: true, limit: 1 })
      .then(({ conversations }) => conversations.length === 0, () => false)
      .then((none) => { if (!left) setFirst(none); });
    return () => { left = true; };
  }, [first, known, empty]);
  if (first === null) return null;
  return first ? <NewSessionView {...props} firstRun /> : <HomePage {...props} />;
}

function HomeWrapper(): JSX.Element {
  useSessionTabNavigation(undefined);

  const { sidebarOpen, openSidebar, closeSidebar, toggleSidebar } = useSessionsSidebarState();

  return (
    <div className="relative h-full flex overflow-hidden">
      <CrossSessionSidebar
        currentSessionId={undefined}
        isOpen={sidebarOpen}
        onClose={closeSidebar}
        onOpen={openSidebar}
      />
      <ErrorBoundary name="Home">
        <HomeOrFirstRun sidebarOpen={sidebarOpen} onToggleSidebar={toggleSidebar} />
      </ErrorBoundary>
    </div>
  );
}

function InboxWrapper(): JSX.Element {
  useSessionTabNavigation(undefined);

  const { sidebarOpen, openSidebar, closeSidebar, toggleSidebar } = useSessionsSidebarState();

  return (
    <div className="relative h-full flex overflow-hidden">
      <CrossSessionSidebar
        currentSessionId={undefined}
        isOpen={sidebarOpen}
        onClose={closeSidebar}
        onOpen={openSidebar}
      />
      <InboxPage sidebarOpen={sidebarOpen} onToggleSidebar={toggleSidebar} />
    </div>
  );
}

function RunningWrapper(): JSX.Element {
  useSessionTabNavigation(undefined);

  const { sidebarOpen, openSidebar, closeSidebar, toggleSidebar } = useSessionsSidebarState();

  return (
    <div className="relative h-full flex overflow-hidden">
      <CrossSessionSidebar
        currentSessionId={undefined}
        isOpen={sidebarOpen}
        onClose={closeSidebar}
        onOpen={openSidebar}
      />
      <RunningPage sidebarOpen={sidebarOpen} onToggleSidebar={toggleSidebar} />
    </div>
  );
}

function PluginPageWrapper(): JSX.Element {
  useSessionTabNavigation(undefined);

  const { sidebarOpen, openSidebar, closeSidebar, toggleSidebar } = useSessionsSidebarState();

  return (
    <div className="relative h-full flex overflow-hidden">
      <CrossSessionSidebar
        currentSessionId={undefined}
        isOpen={sidebarOpen}
        onClose={closeSidebar}
        onOpen={openSidebar}
      />
      <PluginPageView sidebarOpen={sidebarOpen} onToggleSidebar={toggleSidebar} />
    </div>
  );
}

function ChatApp(): JSX.Element {
  return (
    <QueryClientProvider client={queryClient}>
      <ActivityStreamProvider>
        <PreferencesProvider>
              <ConversationsProvider>
                  <TooltipProvider>
                  <ToastProvider>
                  <PluginsProvider>
                  <NotificationsProvider>
                  <CommandPaletteProvider>
                    <NavigationKeys />
                    <AttentionFaviconController />
                    <InboxChangeSync />
                    <LandscapeKeeper />
                    <AnnotationsProvider>
                    <Suspense fallback={null}>
                    <Routes>
                      <Route path="/" element={
                        <Layout>
                          <AppStart />
                        </Layout>
                      } />
                      <Route path="/sessions" element={
                        <Layout>
                          <FirstSessionRedirect />
                        </Layout>
                      } />
                      <Route path="/new" element={
                        <Layout>
                          <NewSessionWrapper />
                        </Layout>
                      } />
                      <Route path="/inbox" element={
                        <Layout>
                          <InboxWrapper />
                        </Layout>
                      } />
                      <Route path="/running" element={
                        <Layout>
                          <RunningWrapper />
                        </Layout>
                      } />
                      <Route path="/settings" element={
                        <SettingsIndexRedirect />
                      } />
                      <Route path="/settings/:section" element={
                        <Layout>
                          <SettingsPage />
                        </Layout>
                      } />
                      <Route path="/p/run-monitor" element={
                        <Navigate to="/running" replace />
                      } />
                      <Route path="/p/run-monitor/*" element={
                        <Navigate to="/running" replace />
                      } />
                      <Route path="/feedback" element={
                        <Navigate to="/inbox?tab=feedback" replace />
                      } />
                      <Route path="/p/:pluginId/*" element={
                        <Layout>
                          <PluginPageWrapper />
                        </Layout>
                      } />
                      <Route path="/c/:conversationId" element={
                        <Layout>
                          <ConversationViewWrapper />
                        </Layout>
                      } />
                      {/* Old bookmarks for the deleted review and cross-session
                          analysis pages (their backend was removed months ago;
                          every call the page made 404'd). Land on home. */}
                      <Route path="/session/:sessionId/review" element={
                        <Navigate to="/" replace />
                      } />
                      <Route path="/analysis/cross-session" element={
                        <Navigate to="/" replace />
                      } />
                      <Route path="/lab/collapsed-group" element={
                        <CollapsedGroupLab />
                      } />
                      <Route path="/lab/queued-messages" element={
                        <QueuedMessagesLab />
                      } />
                      <Route path="/lab/annotated-message" element={
                        <AnnotatedMessageLab />
                      } />
                      <Route path="/lab/gallery" element={
                        <GalleryLab />
                      } />
                      <Route path="/lab/carved" element={
                        <Layout>
                          <CarveLab />
                        </Layout>
                      } />
                      <Route path="/lab/running" element={
                        <Layout>
                          <RunningLab />
                        </Layout>
                      } />
                      <Route path="/lab/spatial-motion/*" element={
                        <Layout>
                          <SpatialMotionLab />
                        </Layout>
                      } />
                      {/* Learning map */}
                      <Route path="/map" element={
                        <MapIndexPage />
                      } />
                      <Route path="/map/:mapId" element={
                        <MapCanvasPage />
                      } />
                      <Route path="/map/:mapId/article/:articleId" element={
                        <MapCanvasPage />
                      } />
                      <Route path="/dev" element={
                        <DevHub />
                      } />
                      <Route path="/changelog" element={
                        <Layout>
                          <ChangelogPage />
                        </Layout>
                      } />
                      <Route path="*" element={
                        <div className="p-8 text-white">
                          <h1>404 - Route not found</h1>
                          <p>Path: {window.location.pathname}</p>
                        </div>
                      } />
                    </Routes>
                    </Suspense>
                    </AnnotationsProvider>
                  </CommandPaletteProvider>
                  </NotificationsProvider>
                  </PluginsProvider>
                  </ToastProvider>
                  </TooltipProvider>
              </ConversationsProvider>
        </PreferencesProvider>
      </ActivityStreamProvider>
    </QueryClientProvider>
  );
}

export default ChatApp;
