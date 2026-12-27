// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { BrowserRouter, Link, Route, Routes, useParams } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { runUndo } from '../../src/web/chat/components/ConversationHeader/pending-undo';
import { ConversationHeader } from '../../src/web/chat/components/ConversationHeader/ConversationHeader';

vi.mock('../../src/web/chat/services/client-telemetry', () => ({ sendClientTelemetry: vi.fn() }));
const refresh = vi.hoisted(() => vi.fn());
vi.mock('../../src/web/chat/services/api', () => ({ api: { unifiedUpdateConversation: async () => {} } }));
vi.mock('../../src/web/chat/contexts/ConversationsContext', () => ({
  useConversations: () => ({ conversations: [], invalidateConversations: refresh }),
}));
vi.mock('../../src/web/chat/contexts/PreferencesContext', () => ({ usePreferencesContext: () => ({ serverConfig: null }) }));
vi.mock('../../src/web/chat/components/CommandPalette/CommandPalette', () => ({ useCommandPalette: () => ({}) }));
vi.mock('../../src/web/chat/components/Annotations/AnnotationsProvider', () => ({ useAnnotate: () => ({}) }));
vi.mock('../../src/web/chat/components/ConversationView/RunningJobsStrip', () => ({ useLiveJobs: () => [], useNow: () => 0 }));
vi.mock('../../src/web/chat/components/ConversationHeader/PlanUsageControl', () => ({
  PlanUsageControl: () => null, CompactUsageControl: () => null, PlanUsageMenuRow: () => null, usePlanUsageAlert: () => null,
}));
vi.mock('../../src/web/chat/components/Settings/settings-route', () => ({
  useOpenSettings: () => vi.fn(), useResumePlanSignIn: () => {},
}));
vi.mock('../../src/web/chat/components/Toast/Toast', () => ({ useToast: () => ({}) }));
vi.mock('../../src/web/chat/components/Feedback/FeedbackDialog', () => ({ FeedbackDialog: () => null }));

function Project() {
  const { id } = useParams();
  return <ConversationHeader key={id} sessionId={id} />;
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it.each([
  { action: 'archive', switchProject: true, expected: '/c/second' },
  { action: 'undo', switchProject: true, expected: '/c/second' },
  { action: 'undo', switchProject: false, expected: '/c/first' },
])('$action respects later navigation (switchProject=$switchProject)', async ({ action, switchProject, expected }) => {
  window.history.replaceState(null, '', '/c/first');
  let finish!: () => void;
  if (action === 'undo') refresh.mockResolvedValueOnce(undefined);
  refresh.mockReturnValueOnce(new Promise<void>((resolve) => { finish = resolve; }));
  render(<QueryClientProvider client={new QueryClient()}>
    <BrowserRouter useTransitions={false}>
      <Link to="/c/second">Second</Link>
      <Routes>
        <Route path="/c/:id" element={<Project />} />
        <Route path="/sessions" element={<div>Next session</div>} />
      </Routes>
    </BrowserRouter>
  </QueryClientProvider>);
  fireEvent.click(screen.getByLabelText('More'));
  await act(async () => { fireEvent.click(screen.getByLabelText('Archive Task')); });
  expect(refresh).toHaveBeenCalledOnce();
  if (action === 'undo') {
    expect(window.location.pathname).toBe('/sessions');
    await act(async () => { runUndo(() => { throw new Error('Undo failed'); }); });
    expect(refresh).toHaveBeenCalledTimes(2);
  }
  if (switchProject) {
    fireEvent.click(screen.getByText('Second'));
    expect(window.location.pathname).toBe('/c/second');
  }
  await act(async () => { finish(); });
  expect(window.location.pathname).toBe(expected);
});
