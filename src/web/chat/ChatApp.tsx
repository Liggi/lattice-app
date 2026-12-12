/* oxlint-disable react-doctor/no-cascading-set-state, react-doctor/no-giant-component, react-doctor/prefer-useReducer, react-doctor/no-render-in-render, react-doctor/no-effect-event-handler */
import { type JSX, useEffect } from 'react';
import { Routes, Route, Navigate, useNavigate, useParams } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Layout } from './components/Layout/Layout';
import { ConversationView } from './components/ConversationView/ConversationView';
import { NewSessionView } from './components/NewSessionView/NewSessionView';
import { CrossSessionSidebar } from './components/CrossSessionSidebar';
import { useConversations } from './contexts/ConversationsContext';
import { DevHub } from './components/DevHub/DevHub';
import { ChangelogPage } from './components/Changelog/ChangelogPage';
import { CollapsedGroupLab } from './components/CollapsedGroupCard/CollapsedGroupLab';
import { QueuedMessagesLab } from './components/ConversationView/QueuedMessagesLab';
import { AnnotatedMessageLab } from './components/MessageList/AnnotatedMessageLab';
import { GalleryLab } from './components/MessageList/GalleryLab';
import { MapIndexPage } from './components/LearningMap/MapIndexPage';
import { MapCanvasPage } from './components/LearningMap/MapCanvasPage';
import { InboxPage } from './components/Inbox/InboxPage';
import { RunningPage } from './components/Running/RunningPage';
import { RunningLab } from './components/Running/RunningLab';
import { SpatialMotionLab } from './components/Lab/SpatialMotionLab';
import { CarveLab } from './components/shared/carve/CarveLab';
import { SettingsIndexRedirect, SettingsPage } from './components/Settings/SettingsPage';
import { PluginsProvider } from './plugins/PluginsContext';
import { PluginPageView } from './plugins/PluginPageView';
import { CommandPaletteProvider } from './components/CommandPalette/CommandPalette';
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
import { sidebarOrderedIds } from './utils/sidebar-ordering';
import { useSessionsSidebarState } from './hooks/useSessionsSidebarState';
import './styles/global.css';

// Initialize debug logger - captures console.warn to ~/lattice-debug.log
import './services/debug-logger';
import { api } from './services/api';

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
    <div className="h-full flex overflow-hidden">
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

// Redirect from / to the sidebar's top row, or show empty state with sidebar.
// The top row, not the newest conversation: coordinators dispatch workers all
// the time, so the newest was usually a worker the sidebar does not even list.
function HomeRedirect(): JSX.Element {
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
    <div className="h-full flex overflow-hidden">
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
    <div className="h-full flex overflow-hidden">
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

function InboxWrapper(): JSX.Element {
  useSessionTabNavigation(undefined);

  const { sidebarOpen, openSidebar, closeSidebar, toggleSidebar } = useSessionsSidebarState();

  return (
    <div className="h-full flex overflow-hidden">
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
    <div className="h-full flex overflow-hidden">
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
    <div className="h-full flex overflow-hidden">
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
                  <CommandPaletteProvider>
                    <AttentionFaviconController />
                    <InboxChangeSync />
                    <AnnotationsProvider>
                    <Routes>
                      {/* Home is the most recent session. */}
                      <Route path="/" element={
                        <Layout>
                          <HomeRedirect />
                        </Layout>
                      } />
                      <Route path="/sessions" element={
                        <Layout>
                          <HomeRedirect />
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
                    </AnnotationsProvider>
                  </CommandPaletteProvider>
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
