// @vitest-environment happy-dom
/**
 * New Project and New Session launch defaults:
 * - New Project uses coordinator Codex defaults (e.g. Astra 6.3 High)
 * - New Session uses server.defaultProvider / defaultCodexModel / defaultCodexEffort (e.g. Astra 6.3 Medium)
 * - Toggling Project <-> Session keeps picker and create request in sync and clears stale overrides
 * - Explicit effort/provider overrides and unconfigured installations behave as expected
 * - Sidebar and Command Palette "New session" entry points drop the pinned provider=claude while keeping mode
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CoordinatorConfig } from '../../src/types/config.js';
import { publicConfig } from '../../src/routes/system/config.routes.js';
import { ConfigService } from '../../src/services/infrastructure/config-service.js';

type MockServerConfig = {
  defaultProvider?: 'claude' | 'codex' | 'antigravity' | 'inkling' | 'endpoint';
  defaultModel?: string;
  defaultCodexModel?: string;
  defaultCodexEffort?: string;
  defaultClaudeEffort?: string;
  codexLevels?: Record<string, string[]>;
  defaultWorkingDirectory?: string;
};

const prefsState = vi.hoisted(() => ({
  serverConfig: null as MockServerConfig | null,
  coordinatorConfig: null as CoordinatorConfig | null,
  claudeEndpoints: [] as Array<{ id: string; baseUrl: string; model: string; name?: string }>,
  isLoading: false,
}));

const apiMock = vi.hoisted(() => ({
  createConversation: vi.fn(),
  getInboxFeed: vi.fn(),
  getJobsFeed: vi.fn(),
  getArchivedSessions: vi.fn(),
  getFeedbackStatus: vi.fn(),
}));

const openSettingsMock = vi.hoisted(() => vi.fn());

vi.mock('../../src/web/chat/services/api', () => ({ api: apiMock }));
vi.mock('../../src/web/chat/contexts/PreferencesContext', () => ({
  useFeatureOn: () => false,
  usePreferencesContext: () => ({
    preferences: null,
    serverConfig: prefsState.serverConfig,
    coordinatorConfig: prefsState.coordinatorConfig,
    claudeEndpoints: prefsState.claudeEndpoints,
    setClaudeEndpointsFrom: vi.fn(),
    theme: { mode: 'dark', colorScheme: 'dark', toggle: vi.fn() },
    updatePreferences: vi.fn(),
    setServerConfig: vi.fn(),
    isLoading: prefsState.isLoading,
    error: null,
    devMode: false,
  }),
}));
vi.mock('../../src/web/chat/contexts/ConversationsContext', () => ({
  useConversations: () => ({
    conversations: [],
    loading: false,
    error: null,
    addOptimisticSession: vi.fn(),
    addPendingLaunch: vi.fn(),
    removePendingLaunch: vi.fn(),
    invalidateConversations: vi.fn(),
    refreshConversations: vi.fn(),
    setConversations: vi.fn(),
    updateConversation: vi.fn(),
  }),
}));
vi.mock('../../src/web/chat/hooks/useProviderSignIn', () => ({
  useProviderSignIn: () => ({ data: { claude: 'signed-in', codex: 'signed-in' } }),
}));
vi.mock('../../src/web/chat/hooks/useInklingStatus', () => ({
  useInklingStatus: () => ({ data: { installed: false, serverReachable: false, baseUrl: '' } }),
}));
vi.mock('../../src/web/chat/hooks/useClaudeModels', () => ({
  useClaudeModels: () => ({
    models: [
      { id: 'claude-opus-5-5', label: 'Opus 5.5' },
      { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5' },
    ],
    cliDefaultModel: 'claude-opus-5-5',
    note: null,
  }),
}));
vi.mock('../../src/web/chat/components/Settings/settings-route', () => ({
  useOpenSettings: () => openSettingsMock,
  useResumePlanSignIn: () => undefined,
}));
vi.mock('../../src/web/chat/components/ConversationHeader/pending-undo', () => ({
  usePendingUndo: () => null,
  runUndo: vi.fn(),
}));
vi.mock('../../src/web/chat/components/ConversationHeader/PlanUsageControl', () => ({
  PlanUsageControl: () => null, CompactUsageControl: () => null,
  PlanUsageMenuRow: () => null,
  usePlanUsageAlert: () => null,
}));
vi.mock('../../src/web/chat/components/NewSessionView/PausedList', () => ({
  PausedList: () => null,
}));
vi.mock('../../src/web/chat/components/NewSessionView/ProviderSignInStatus', () => ({
  ProviderSignInStatus: () => null,
}));
vi.mock('../../src/web/chat/components/Toast/Toast', () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));
vi.mock('../../src/web/chat/components/Annotations/AnnotationsProvider', () => ({
  useAnnotate: () => ({ open: false, setOpen: vi.fn(), toggle: vi.fn(), count: 0 }),
}));
vi.mock('../../src/web/chat/plugins/PluginsContext', () => ({
  usePlugins: () => ({ plugins: [], links: [], pages: new Map() }),
  pluginPagePath: (id: string) => `/p/${id}`,
}));
vi.mock('../../src/web/chat/plugins/PluginSidebarLinks', () => ({
  PluginBadgeWatcher: () => null,
  PluginSidebarLinks: () => null,
}));
vi.mock('../../src/web/chat/hooks/useFeedback', () => ({
  useFeedbackStatus: () => ({ data: { enabled: false, inboxCount: 0 } }),
  useFeedbackInboxUnread: () => 0,
}));
vi.mock('../../src/web/chat/hooks/useInboxFeed', () => ({
  useInboxFeed: () => ({ data: { items: [], counts: { total: 0, decisions: 0, waiting: 0, messages: 0 } } }),
}));
vi.mock('../../src/web/chat/hooks/useJobsFeed', () => ({
  useJobsFeed: () => ({ data: { jobs: [] } }),
}));
vi.mock('../../src/web/chat/hooks/useArchivedSidebarSessions', () => ({
  archivedSidebarQueryKey: ['archived-sidebar'],
  useArchivedSidebarSessions: () => ({ archivedSessions: [], isLoading: false }),
}));
vi.mock('../../src/web/chat/hooks/useTeamStatus', () => ({
  useTeamStatus: () => ({ data: {} }),
}));
vi.mock('../../src/web/chat/hooks/useAmbientReads', () => ({
  useAmbientReads: () => ({ unreadCount: 0, markRead: vi.fn() }),
}));
vi.mock('../../src/web/chat/components/shared/user-send-marks', () => ({
  useUserSendMarks: () => ({}),
}));
vi.mock('../../src/web/chat/hooks/useSidebarLists', () => ({
  useSidebarLists: () => ({
    projects: [],
    sleepingProjects: [],
    pinned: [],
    sessions: [],
    sleepingSessions: [],
  }),
}));
vi.mock('../../src/web/chat/hooks/useLeavingRows', () => ({
  LeavingRow: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useLeavingRows: () => [],
}));
vi.mock('../../src/web/chat/components/Update/UpdateNotice', () => ({
  UpdateNotice: () => null,
}));
vi.mock('../../src/web/chat/components/CrossSessionSidebar/ArchivedSessionList', () => ({
  ArchivedSessionList: () => null,
}));
vi.mock('../../src/web/chat/utils/timeline-reporter', () => ({
  reportMilestone: vi.fn(),
}));

const { NewSessionView } = await import('../../src/web/chat/components/NewSessionView/NewSessionView.js');
const { CrossSessionSidebar } = await import('../../src/web/chat/components/CrossSessionSidebar/CrossSessionSidebar.js');
const { CommandPaletteProvider, useCommandPalette } = await import('../../src/web/chat/components/CommandPalette/CommandPalette.js');

function LocationDisplay() {
  const location = useLocation();
  return <div data-testid="current-location">{`${location.pathname}${location.search}`}</div>;
}

function renderNewScreen(initialEntry: string, draft = 'Check launch defaults') {
  localStorage.setItem('composer-draft-home', JSON.stringify(draft));
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <LocationDisplay />
      <Routes>
        <Route path="/new" element={<NewSessionView />} />
        <Route path="/c/:conversationId" element={<div data-testid="conversation-page" />} />
      </Routes>
    </MemoryRouter>,
  );
}

async function submitPrompt() {
  fireEvent.click(screen.getByTestId('send-button'));
  await waitFor(() => expect(apiMock.createConversation).toHaveBeenCalled());
}

beforeEach(() => {
  localStorage.clear();
  prefsState.serverConfig = {
    defaultProvider: 'codex',
    defaultCodexModel: 'gpt-6.3-astra',
    defaultCodexEffort: 'medium',
    defaultWorkingDirectory: '/tmp',
  };
  prefsState.coordinatorConfig = {
    provider: 'codex',
    model: 'gpt-6.3-astra',
    reasoningEffort: 'high',
    defaultProfile: 'astra-front',
  };
  prefsState.claudeEndpoints = [];
  prefsState.isLoading = false;

  apiMock.createConversation.mockReset();
  apiMock.createConversation.mockResolvedValue({
    conversationId: 'conv-created',
    streamingId: 'stream-1',
    cwd: '/tmp',
    model: 'gpt-6.3-astra',
    permissionMode: 'bypassPermissions',
    provider: 'codex',
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('NewSessionView project vs standalone session Codex defaults', () => {
  it('starts a New Project on Astra 6.3 High and sends coordinator: true with reasoningEffort: high', async () => {
    renderNewScreen('/new?coordinator=1&mode=bypassPermissions');

    const modelButton = screen.getByTestId('session-model');
    expect(modelButton.textContent).toBe('Astra 6.3');
    fireEvent.click(modelButton);
    expect(screen.getByTestId('matrix-active-model').textContent).toBe('Astra 6.3');
    expect(screen.getByTestId('matrix-active-effort').textContent).toBe('High');
    fireEvent.click(modelButton);
    expect(screen.queryByTestId('model-menu')).toBeNull();

    await submitPrompt();
    expect(apiMock.createConversation).toHaveBeenCalledWith(expect.objectContaining({
      provider: 'codex',
      model: 'gpt-6.3-astra',
      reasoningEffort: 'high',
      coordinator: true,
      permissionMode: 'bypassPermissions',
    }));
  });

  it('starts a standalone New Session on Astra 6.3 Medium and sends reasoningEffort: medium without coordinator', async () => {
    renderNewScreen('/new?mode=bypassPermissions', 'Start a standalone session');

    const modelButton = screen.getByTestId('session-model');
    expect(modelButton.textContent).toBe('Astra 6.3');
    fireEvent.click(modelButton);
    expect(screen.getByTestId('matrix-active-model').textContent).toBe('Astra 6.3');
    expect(screen.getByTestId('matrix-active-effort').textContent).toBe('Medium');
    fireEvent.click(modelButton);
    expect(screen.queryByTestId('model-menu')).toBeNull();

    await submitPrompt();
    const [payload] = apiMock.createConversation.mock.calls[0] as [Record<string, unknown>];
    expect(payload).toMatchObject({
      provider: 'codex',
      model: 'gpt-6.3-astra',
      reasoningEffort: 'medium',
      permissionMode: 'bypassPermissions',
    });
    expect(payload.coordinator).toBeUndefined();
  });

  it('keeps picker and create request aligned when toggling Project <-> Session, clearing prior explicit picks', async () => {
    renderNewScreen('/new?coordinator=1&mode=bypassPermissions', 'Session after toggling');

    // Make an explicit effort pick on Project first and wait for the menu to close.
    fireEvent.click(screen.getByTestId('session-model'));
    fireEvent.click(screen.getByTestId('effort-option-low'));
    expect(screen.getByTestId('session-model').textContent).toContain('Low');
    await waitFor(() => expect(screen.queryByTestId('model-menu')).toBeNull());

    // Toggle to Session: even though both kinds default to codex, the stale override clears to Medium.
    fireEvent.click(screen.getByTestId('start-session'));
    expect(screen.getByTestId('current-location').textContent).toBe('/new?mode=bypassPermissions');
    expect(screen.getByTestId('session-model').textContent).toBe('Astra 6.3');
    fireEvent.click(screen.getByTestId('session-model'));
    expect(screen.getByTestId('matrix-active-effort').textContent).toBe('Medium');
    fireEvent.click(screen.getByTestId('session-model'));
    expect(screen.queryByTestId('model-menu')).toBeNull();

    // Toggle back to Project: default effort returns to High.
    fireEvent.click(screen.getByTestId('start-project'));
    expect(screen.getByTestId('current-location').textContent).toBe('/new?mode=bypassPermissions&coordinator=1');
    fireEvent.click(screen.getByTestId('session-model'));
    expect(screen.getByTestId('matrix-active-effort').textContent).toBe('High');
    fireEvent.click(screen.getByTestId('session-model'));
    expect(screen.queryByTestId('model-menu')).toBeNull();

    // Toggle to Session once more and submit to verify the create payload matches Medium.
    fireEvent.click(screen.getByTestId('start-session'));
    await submitPrompt();
    const [payload] = apiMock.createConversation.mock.calls[0] as [Record<string, unknown>];
    expect(payload).toMatchObject({
      provider: 'codex',
      model: 'gpt-6.3-astra',
      reasoningEffort: 'medium',
    });
    expect(payload.coordinator).toBeUndefined();
  });

  it.each([['high', 'High'], ['persistent', 'Persistent'], ['future_mode', 'Future mode']])(
    'sends the chosen %s level on a standalone session', async (id, label) => {
      prefsState.serverConfig = { ...prefsState.serverConfig, codexLevels: { 'gpt-6.3-astra': ['medium', 'high', 'persistent', 'future_mode'] } };
      renderNewScreen('/new?mode=bypassPermissions', 'Override effort');

      fireEvent.click(screen.getByTestId('session-model'));
      fireEvent.click(screen.getByTestId(`effort-option-${id}`));
      expect(screen.getByTestId('session-model').textContent).toContain(label);
      await waitFor(() => expect(screen.queryByTestId('model-menu')).toBeNull());

      await submitPrompt();
      const [payload] = apiMock.createConversation.mock.calls[0] as [Record<string, unknown>];
      expect(payload).toMatchObject({
        provider: 'codex',
        model: 'gpt-6.3-astra',
        reasoningEffort: id,
      });
      expect(payload.coordinator).toBeUndefined();
    },
  );

  it('preserves an explicitly requested provider in the URL without applying Codex effort', async () => {
    renderNewScreen('/new?provider=claude&mode=bypassPermissions', 'Explicit Claude session');

    expect(screen.getByTestId('session-model').textContent).toBe('Claude Code default');
    await submitPrompt();
    const [payload] = apiMock.createConversation.mock.calls[0] as [Record<string, unknown>];
    expect(payload.provider).toBe('claude');
    expect(payload.model).toBeUndefined();
    expect(payload.reasoningEffort).toBeUndefined();
  });

  it('starts a standalone session on the configured Claude effort and leaves a Claude project without it', async () => {
    prefsState.serverConfig = { defaultProvider: 'claude', defaultModel: 'claude-opus-5-6', defaultClaudeEffort: 'medium', defaultWorkingDirectory: '/tmp' };
    prefsState.coordinatorConfig = { provider: 'claude', claudeModel: 'claude-opus-5-5' };
    renderNewScreen('/new?mode=bypassPermissions', 'Claude session');
    await submitPrompt();
    expect(apiMock.createConversation).toHaveBeenLastCalledWith(expect.objectContaining({ provider: 'claude', model: 'claude-opus-5-6', reasoningEffort: 'medium' }));

    cleanup();
    apiMock.createConversation.mockClear();
    renderNewScreen('/new?coordinator=1&mode=bypassPermissions', 'Claude project');
    await submitPrompt();
    const [payload] = apiMock.createConversation.mock.calls[0] as [Record<string, unknown>];
    expect(payload).toMatchObject({ provider: 'claude', model: 'claude-opus-5-5', coordinator: true });
    expect(payload.reasoningEffort).toBeUndefined();
  });

  it('keeps the unconfigured standalone Codex fallback intact when server.defaultCodexEffort is unset', async () => {
    prefsState.serverConfig = { defaultWorkingDirectory: '/tmp' };
    prefsState.coordinatorConfig = null;
    renderNewScreen('/new?mode=bypassPermissions', 'Unconfigured Codex session');

    // Unconfigured starts on Claude; switch picker to OpenAI without picking a custom effort.
    fireEvent.click(screen.getByTestId('session-model'));
    fireEvent.click(screen.getByTestId('model-group-OpenAI'));
    fireEvent.click(screen.getByTestId('model-option-gpt-6-astra'));

    await submitPrompt();
    const [payload] = apiMock.createConversation.mock.calls[0] as [Record<string, unknown>];
    expect(payload).toMatchObject({
      provider: 'codex',
      model: 'gpt-6-astra',
    });
    expect(payload.reasoningEffort).toBeUndefined();
  });
});

describe('Generic New Session entry points omit provider=claude and preserve mode', () => {
  it('sidebar New session button navigates to /new?mode=bypassPermissions and New project keeps coordinator=1', () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/c/conv-existing']}>
          <LocationDisplay />
          <CrossSessionSidebar isOpen={true} onClose={vi.fn()} onOpen={vi.fn()} />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'New session' }));
    expect(screen.getByTestId('current-location').textContent).toBe('/new?mode=bypassPermissions');

    fireEvent.click(screen.getByRole('button', { name: 'New project' }));
    expect(screen.getByTestId('current-location').textContent).toBe('/new?coordinator=1&mode=bypassPermissions');
  });

  it('Command Palette New session action navigates to /new?mode=bypassPermissions', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ items: [] }), { status: 200 })));
    try {
      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      function PaletteOpener() {
        const { open } = useCommandPalette();
        return <button type="button" onClick={open}>Open palette</button>;
      }
      render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={['/c/conv-existing']}>
            <LocationDisplay />
            <CommandPaletteProvider>
              <PaletteOpener />
            </CommandPaletteProvider>
          </MemoryRouter>
        </QueryClientProvider>,
      );

      fireEvent.click(screen.getByRole('button', { name: 'Open palette' }));
      fireEvent.click(await screen.findByRole('option', { name: 'New session' }));
      expect(screen.getByTestId('current-location').textContent).toBe('/new?mode=bypassPermissions');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('server.defaultCodexEffort config exposure and validation', () => {
  it('passes server.defaultCodexEffort through publicConfig and validates it as a string in ConfigService', async () => {
    const shown = publicConfig({
      server: {
        host: '127.0.0.1',
        port: 3001,
        defaultProvider: 'codex',
        defaultCodexModel: 'gpt-6.3-astra',
        defaultCodexEffort: 'medium',
      },
      interface: { colorScheme: 'dark', language: 'en' },
    });
    expect((shown.server as Record<string, unknown>).defaultCodexEffort).toBe('medium');

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-codex-effort-cfg-'));
    try {
      fs.writeFileSync(
        path.join(tmpDir, 'config.json'),
        JSON.stringify({
          server: { host: '127.0.0.1', port: 3001, defaultCodexEffort: 'medium' },
          interface: { colorScheme: 'dark', language: 'en' },
        }),
      );
      ConfigService.resetInstance();
      ConfigService.setConfigDir(tmpDir);
      const service = ConfigService.getInstance();
      await service.initialize();
      expect(service.getConfig().server.defaultCodexEffort).toBe('medium');

      fs.writeFileSync(
        path.join(tmpDir, 'config.json'),
        JSON.stringify({
          server: { host: '127.0.0.1', port: 3001, defaultCodexEffort: 42 },
          interface: { colorScheme: 'dark', language: 'en' },
        }),
      );
      ConfigService.resetInstance();
      ConfigService.setConfigDir(tmpDir);
      await expect(ConfigService.getInstance().initialize()).rejects.toThrow(/defaultCodexEffort must be a string/);
    } finally {
      ConfigService.resetInstance();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
