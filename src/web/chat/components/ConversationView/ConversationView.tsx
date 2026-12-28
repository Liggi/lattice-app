/* oxlint-disable react-doctor/no-cascading-set-state, react-doctor/no-giant-component, react-doctor/prefer-useReducer, react-doctor/no-render-in-render, react-doctor/no-effect-event-handler */
import React, { type JSX, useState, useEffect, useLayoutEffect, useCallback, useRef, useMemo, Profiler } from 'react';
import { answerQuestion, DecisionsProvider, dismissQuestion } from '../Decision/DecisionAskCard';
import { ExplainsProvider } from '../Explain/ExplainCard';
import { CLAUDE_QUESTION_ID_PREFIX, isOpenDecision } from '@/types/decisions';
import type { ChatMessage, PendingQuestion, QuestionRequest } from '../../types';
import { QueuedMessages } from './QueuedMessages';
import { SenderNamesProvider } from '../shared/sender-names';
import { useParams, useLocation, useNavigate } from 'react-router-dom';
import { MessageJumpContext, readMessageTarget, withoutMessageTarget } from './message-jump';
import { usePagePart } from '../../navigation/shortcuts';
import { leaveCaret, leftAt } from '../../navigation/visits';
import { useToast } from '../Toast/Toast';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageList } from '../MessageList/MessageList';
import { Composer, ComposerRef } from '@/web/chat/components/Composer';
import { ComposerContextControl } from '@/web/chat/components/Composer/ComposerContextControl';
import { PhoneSwitcher } from '../../navigation/PhoneSwitcher';
import { ComposerDock } from '@/web/chat/components/Composer/ComposerDock';
import { ComposerGoalControl } from '@/web/chat/components/Composer/ComposerGoalControl';
import { NextStepsPrompt } from '../NextSteps';
import { QuickReplyRow } from '../QuickReplies/QuickReplyRow';
import { ConversationHeader } from '../ConversationHeader/ConversationHeader';
import { ErrorBoundary } from '../ErrorBoundary';
import { InsightsPanel, type SyncState } from '../InsightsPanel';
import { CoordinatorPanel } from '../InsightsPanel/CoordinatorPanel';
import { extractAllOutputs, extractOutputs, mergeOutputs, type ProjectOutputs } from '../InsightsPanel/project-outputs';
import { OutputsActionsContext, type OutputsActions } from '../InsightsPanel/OutputsBrowser';
import { conversationTitle as titleOf } from '../CommandPalette/command-palette-search';
import { PermissionBanner, PermissionWaitingLine } from '../PermissionBanner';
import { AnnotationSelectionLayer, AnnotationSpanIcons, AnnotationStatusBadge } from '../MessageAnnotations';
import { SideQuestions } from '../MessageAnnotations/SideQuestions';
import { useSideQuestions } from '../../hooks/useSideQuestions';
import type { AssistantSelectionTarget } from '../../utils/annotation-selection';
import { useMessageAnnotations } from '../../hooks/useMessageAnnotations';
import { ImageNotesContext, type ImageNotesApi } from '../MessageList/image-notes-context';
import { Import } from 'lucide-react';
import { ReactionsProvider, SelectionMessageActions } from '../MessageReactions/MessageReactions';
import { HintsContext } from '../StudyHint/hints';
import { api } from '../../services/api';
import { useHarnessSession } from '../../hooks/useHarnessSession';
import { useWorkers } from '../../hooks/useWorkers';
import { useConversationSendMessage } from './use-conversation-send-message';
import { resolveIsArchived, resolveIsCoordinator, resolveParentConversationId, resolveSessionTitle } from '../../utils/session-identity';
import { useDuplicateMessageDetector } from '../../hooks/useDuplicateMessageDetector';
import { usePermissions } from '../../hooks/usePermissions';
import { conversationKeys, useConversations } from '../../contexts/ConversationsContext';
import type {
  UnifiedConversationSummary,
  ToolResult,
  NextStepProposal,
  PendingWork,
} from '../../types';
import { TeamColorProvider, useTeamColorContext } from '../../contexts/TeamColorContext';
import { usePreferencesContext } from '../../contexts/PreferencesContext';
import { ToolkitProvider } from '@liggi/agent-ui-toolkit';
import { debugFlags } from '../../services/debug-logger';
import { MessageDebugOverlay } from '../MessageDebugOverlay/MessageDebugOverlay';
import {
  dedupeNearDuplicateUserMessages,
} from './message-dedupe';
import {
  evaluateSessionLoadWatchdogRecovery,
  logSessionLoadWatchdogTriggered,
  reconnectClaudeStreamIfNeeded,
  reconnectFromConversationStatus,
  refetchSessionWatchdogQueries,
  type SessionLoadWatchdogReason,
} from './session-load-watchdog';
import {
  maybeApplyProposedNextStepsFromConversationDetails,
  maybeFocusComposerOnInitialConversationLoad,
} from './conversation-load-helpers';
import { useMessagePagination } from './use-message-pagination';
import { useInsightsPanelState } from './use-insights-panel-state';
import { forgetSent, noteSent } from '../../utils/just-sent';
import { newestIn, newestSaid } from '../../utils/newest';
import { linesOf } from '../../project/said';
import { foldCoordinatorMachinery } from '../../utils/coordinator-thread';
import { useDocumentTitle } from './use-document-title';
import { usePendingQuestions } from './use-pending-questions';
import { useSessionVisibilityRefresh } from './use-session-visibility-refresh';
import { useConversationNavigationTelemetry } from './use-conversation-navigation-telemetry';
import { useConversationSendHandlers } from './use-conversation-send-handlers';
import { useConversationStopHandler } from './use-conversation-stop-handler';
import { useSessionStatus, sessionStatusKeys } from '../../hooks/useSessionStatus';
import { useTransientErrorDismiss } from './use-transient-error-dismiss';
import { shouldRefetchOnCompletion } from './session-active-state';
import { setBrowserIncidentContext, clearBrowserIncidentContext } from '../../services/browser-incidents';
import { loadConversationDetails } from '../../services/conversation-details';
import type { Provider } from '@/types/unified-messages';
import { useClaudeModels } from '../../hooks/useClaudeModels';
import { CLAUDE_EFFORTS, DEFAULT_CLAUDE_EFFORT, effortsForClaudeModel } from '@/constants/claude-models';
import { endpointModelOption } from '@/constants/claude-endpoint';
import { ModelMark } from '../Composer/ModelMark';
import {
  ANTIGRAVITY_EFFORT_LABELS,
  ANTIGRAVITY_MODELS,
  DEFAULT_ANTIGRAVITY_PICKER_ID,
  antigravityModelEffort,
  antigravityModelEntry,
  antigravityModelId,
} from '@/constants/antigravity-models.js';
import { inklingModelEntry } from '@/constants/inkling-models.js';
import { RunningJobsStrip, useLiveJobs } from './RunningJobsStrip';
import { jobHref } from '../Running/job-links';
import { useDepthNavigation } from '../../utils/depth-morph';
import { WorkersByIdContext } from '../shared/session-state-icon/worker-glyph';
import {
  codexEffortColumns,
  codexDefaultEffortForModel,
  CODEX_MODELS,
  DEFAULT_CODEX_EFFORT,
  DEFAULT_CODEX_MODEL_ID,
  effortsForCodexModel,
} from '@/constants/codex-models';
import { getProviderCapabilities, supportsAttachments } from '@/types/provider-capabilities';
import type { ProjectModel } from '../../project/model';
import { moveLetterDraft, useQuoted } from '../../project/quoted';
import { useReplyBoxHost } from '../../project/reply-box';
import { useHearing, useSeenInChat } from '../../project/seen';
import { useLatest } from '../../project/use-latest';
import { viewOf } from '../../views/registry';
import { useProjectView } from '../../views/use-view';
const AGENT_NAMES: Record<Provider, string> = { claude: 'Claude', codex: 'Codex', opencode: 'OpenCode', antigravity: 'Gemini', inkling: 'Inkling' };
const SESSION_LOAD_MAX_RECOVERY_ATTEMPTS = 2;

/**
 * What the composer calls the thing it is waiting on between turns. The status
 * bar is the one place that says why a live session isn't asking for input, so
 * it names the actual kind rather than calling every one a background task.
 */
const PENDING_WORK_STATUS_LABEL: Record<PendingWork, string> = {
  background_task: 'Waiting for background task',
  subagent: 'Waiting for subagent',
  workflow: 'Waiting for workflow',
  scheduled_wakeup: 'Waiting for scheduled wake-up',
};

/** Map raw fetch/network errors into friendlier messages for the error banner. */
function humanizeLoadError(msg: string): string {
  if (msg.includes('Failed to fetch') || msg.includes('Load failed') || msg.includes('NetworkError')) {
    return 'Connection lost — retrying…';
  }
  if (msg.includes('timeout')) {
    return 'Session load timed out — retrying…';
  }
  return msg;
}

/** Bridges Lattice's TeamColorContext → toolkit's ToolkitProvider. */
function ToolkitBridge({ children }: { children: React.ReactNode }): JSX.Element {
  const { agentColors } = useTeamColorContext();
  const resolveAgentColor = useCallback(
    (name: string) => agentColors[name],
    [agentColors],
  );
  return (
    <ToolkitProvider theme="dark" resolveAgentColor={resolveAgentColor}>
      {children}
    </ToolkitProvider>
  );
}

/**
 * How long opening at a place left earlier waits to hear what has happened since. It takes a moment
 * when the server answers; without a limit, a phone that can't reach it would show an empty chat.
 */
const CATCH_UP_MS = 1500;

interface ConversationViewProps {
  sidebarOpen?: boolean;
  onToggleSidebar?: () => void;
  /** Show this conversation rather than the route's. */
  conversationId?: string;
  /**
   * Shown inside another conversation's side chat (MessageAnnotations/SideQuestions):
   * the thread and composer only, with no header, side panel, notes or side questions of its own.
   */
  embedded?: boolean;
}

export function ConversationView({ sidebarOpen, onToggleSidebar, conversationId: shownConversationId, embedded = false }: ConversationViewProps = {}): JSX.Element {
  const { conversationId: routeConversationId } = useParams<{ conversationId: string }>();
  const conversationId = shownConversationId ?? routeConversationId;
  const location = useLocation();
  const navigate = useNavigate();
  const depth = useDepthNavigation();
  const queryClient = useQueryClient();
  // A job in the panel or the job strip opens that job in Jobs; Back returns here.
  const openJob = useCallback((jobId: string) => { void navigate(jobHref(jobId)); }, [navigate]);

  // Keep browser incident context in sync with current conversation
  useEffect(() => {
    if (embedded) return;
    if (conversationId) {
      setBrowserIncidentContext({ conversationId, sessionId: conversationId });
    }
    return () => clearBrowserIncidentContext();
  }, [conversationId, embedded]);

  // Message debug overlay: ?debug=messages URL param or __latticeDebug.enable('messages')
  const showMessageDebug = useMemo(() => {
    const params = new URLSearchParams(location.search);
    return params.get('debug') === 'messages' || debugFlags.messages === true;
  }, [location.search]);

  // --- Harness session + permissions ---
  const {
    events: harnessEvents,
    status: harnessStatus,
    connected: harnessConnected,
    lost: harnessLost,
    hydrationPhase: harnessHydrationPhase,
    caughtUp: harnessCaughtUp,
    processAlive,
    error: harnessError,
    messages: harnessMessages,
    renderItems: harnessRenderItems,
    childrenMessages: harnessChildrenMessages,
    usage: harnessUsage,
    sessionModel: windowSessionModel,
    sessionModelFallback: harnessSessionModelFallback,
    codexGoal: harnessCodexGoal,
    codexGoalEventSeen,
    compaction: harnessCompaction,
    compactionAfterReply: harnessCompactionAfterReply,
    activeStartTime: harnessActiveStartTime,
    pendingWork: windowPendingWork,
    backgroundTaskStates,
    pendingMessages: harnessPendingMessages,
    actionTrace: harnessActionTrace,
    send: harnessSend,
    compact: harnessCompact,
    stop: harnessStopFn,
    reconnect: harnessReconnect,
    injectEvent: _harnessInjectEvent,
    fetchHistory: harnessFetchHistory,
    releaseHistory: harnessReleaseHistory,
    lastWorkerEventSeq,
    lastEventSeq,
    firstEventSeq,
    loadedCount,
    reactions: harnessReactions,
    agentReactions: harnessAgentReactions,
    hints: harnessHints,
    decisions: harnessDecisions,
    explains: harnessExplains,
    openDecisions: harnessOpenDecisions,
    currentDecisions: harnessCurrentDecisions,
    heldReplies: harnessHeldReplies,
    repliedAt: harnessRepliedAt,
  } = useHarnessSession(conversationId ?? null);
  // The harness hook reads only the events the page has loaded, the newest
  // hundred on a cold load. A background subagent writes its tool calls into
  // the same log, so a long one pushes the session's own last message and its
  // run:ready out of that window and the hook finds no model. The server's
  // record of the latest segment's model covers that case.
  const recordedModel = queryClient.getQueryData<{ metadata?: { model?: string } }>(
    conversationKeys.details(conversationId || ''),
  )?.metadata?.model;
  const harnessSessionModel = windowSessionModel
    ?? (recordedModel && recordedModel !== 'unknown' ? recordedModel : null);
  // A message from another session arrives on the harness stream, which carries
  // no worker event and need not change our status — so nothing else here would
  // refetch the names. Keying the fetch on the senders actually seen means the
  // first message from a peer we have never heard from resolves on its arrival
  // rather than waiting for the next unrelated event. A sender the server
  // cannot name changes this key once and then stops, so there is no retry loop.
  const seenSenders = useMemo(() => {
    const ids = new Set<string>();
    for (const m of harnessMessages) {
      const sender = m.attribution?.sender;
      if (sender) ids.add(sender);
    }
    for (const p of harnessPendingMessages) {
      const sender = p.attribution?.sender;
      if (sender) ids.add(sender);
    }
    return [...ids].sort().join(',');
  }, [harnessMessages, harnessPendingMessages]);
  const { workers, project: record, place: placeGiven, character, people, refresh: refreshWorkers, senders, references: sessionReferences, repliedAt: serverRepliedAt, profile: profileRoster, known: workersKnown } = useWorkers(conversationId ?? null, lastWorkerEventSeq, harnessStatus, seenSenders, lastEventSeq);
  const workersById = useMemo(() => new Map(workers.map((worker) => [worker.worker, worker])), [workers]);
  // The page's own events say when a reply has just gone; the server's read
  // reaches back past what the page has loaded.
  const repliedAt = useMemo(() => {
    const merged = new Map(Object.entries(serverRepliedAt ?? {}));
    for (const [key, at] of harnessRepliedAt) merged.set(key, Math.max(merged.get(key) ?? 0, at));
    return merged;
  }, [serverRepliedAt, harnessRepliedAt]);
  const {
    permissionRequest,
    answerPermission,
    answerPermissionWithPattern,
    answerPermissionWithPatterns,
  } = usePermissions(conversationId);

  // Local UI state
  const [expandedTasks, setExpandedTasks] = useState<Set<string>>(new Set());
  const [proposedNextSteps, setProposedNextSteps] = useState<NextStepProposal[] | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  // Mid-session model switch: the user's pending selection from the composer
  // badge. Rides every send as extra.model (the harness respawns with --resume
  // when it differs from the running config) and clears once the session
  // reports it is actually on the selected model.
  const [pendingModel, setPendingModel] = useState<string | null>(null);
  const { claudeEndpoints, serverConfig } = usePreferencesContext();
  const levels = serverConfig?.codexLevels;
  const codexColumns = useMemo(() => codexEffortColumns(levels), [levels]);
  // Codex reasoning effort works the same way, except that the conversation
  // records what it is running at, so the control shows that and this holds
  // only a choice the user has made and not yet sent.
  const [pendingReasoningEffort, setPendingReasoningEffort] = useState<string | null>(null);

  // Clear the pending selection once the session confirms it. Prefix
  // comparison tolerates alias vs dated-id forms of the same model (same
  // pattern as sessionModelFallback detection in useHarnessSession).
  useEffect(() => {
    if (!pendingModel || !harnessSessionModel) return;
    if (harnessSessionModel.startsWith(pendingModel) || pendingModel.startsWith(harnessSessionModel)) {
      setPendingModel(null);
    }
  }, [pendingModel, harnessSessionModel]);


  // Models offered by the composer badge for mid-session switching. No entry
  // is a creation default: choosing any model here is an explicit switch.
  // A saved endpoint's model is offered alongside: switching to it moves this
  // session onto that server, and switching back returns it to the sign-in.
  const claudeModels = useClaudeModels();
  const switchableClaudeModels = useMemo(
    () => [
      ...claudeModels.models.map((m) => ({
        id: m.id,
        label: m.label,
        description: m.description,
        isDefault: false,
        other: m.other,
        icon: <ModelMark kind="claude" />,
        group: 'Claude',
        efforts: effortsForClaudeModel(m.id),
        defaultEffort: DEFAULT_CLAUDE_EFFORT,
      })),
      ...claudeEndpoints.map((endpoint) => ({
        ...endpointModelOption(endpoint),
        icon: <ModelMark kind="endpoint" />,
        group: 'Your endpoints',
      })),
    ],
    [claudeEndpoints, claudeModels],
  );

  const switchableCodexModels = useMemo(
    () => CODEX_MODELS.filter((model) => model.composerSelectable).map((model) => ({
      id: model.id,
      label: model.label,
      description: model.description,
      isDefault: false,
      other: model.other,
      icon: <ModelMark kind="openai" />,
      group: 'OpenAI',
      efforts: effortsForCodexModel(model.id, levels),
      defaultEffort: codexDefaultEffortForModel(model.id, DEFAULT_CODEX_EFFORT, levels),
    })),
    [levels],
  );

  const switchableAntigravityModels = useMemo(
    () => ANTIGRAVITY_MODELS.map((model) => ({
      id: model.id,
      label: model.label,
      description: model.description,
      isDefault: false,
      icon: <ModelMark kind="antigravity" />,
      group: 'Google',
      efforts: model.efforts,
      defaultEffort: model.defaultEffort,
    })),
    [],
  );

  const switchableEffortsByGroup = useMemo(() => ({
    Claude: CLAUDE_EFFORTS,
    OpenAI: codexColumns.map((effort) => ({
      id: effort.id,
      label: effort.label,
      description: effort.description,
      isDefault: effort.id === DEFAULT_CODEX_EFFORT,
    })),
    Google: (['low', 'medium', 'high', 'xhigh'] as const).map((effortId) => ({
      id: effortId,
      label: ANTIGRAVITY_EFFORT_LABELS[effortId] ?? effortId,
      isDefault: effortId === 'high',
    })),
  }), [codexColumns]);

  const switchableClaudeEfforts = useMemo(() => {
    const model = pendingModel ?? harnessSessionModel ?? '';
    const allowed = new Set(effortsForClaudeModel(model));
    return CLAUDE_EFFORTS.filter((effort) => allowed.has(effort.id));
  }, [harnessSessionModel, pendingModel]);

  const switchableCodexEfforts = useMemo(() => {
    const model = pendingModel ?? harnessSessionModel ?? DEFAULT_CODEX_MODEL_ID;
    return effortsForCodexModel(model, levels).map((effortId) => {
      const effort = codexColumns.find((candidate) => candidate.id === effortId);
      return {
        id: effortId,
        label: effort?.label ?? effortId,
        description: effort?.description,
        isDefault: effortId === DEFAULT_CODEX_EFFORT,
      };
    });
  }, [harnessSessionModel, pendingModel, levels, codexColumns]);

  const switchableAntigravityEfforts = useMemo(() => {
    const entry = antigravityModelEntry(pendingModel ?? harnessSessionModel ?? DEFAULT_ANTIGRAVITY_PICKER_ID);
    return (entry?.efforts ?? []).map((effortId) => ({
      id: effortId,
      label: ANTIGRAVITY_EFFORT_LABELS[effortId] ?? effortId,
      isDefault: effortId === entry?.defaultEffort,
    }));
  }, [harnessSessionModel, pendingModel]);

  // Derived state
  const isCompacting = harnessHydrationPhase === 'ready'
    && harnessCompaction?.phase === 'started';
  // Compaction that runs once a reply has finished (the server's automatic
  // one, or the compact control) is not the agent working: the composer
  // shows it as a quiet 'Compacting context' with no timer or Stop, and a
  // message sent meanwhile is held and answered as soon as it ends.
  const isCompactingAfterReply = isCompacting && harnessCompactionAfterReply;
  const isActive = harnessStatus !== 'idle' || isCompacting;
  const isIdle = harnessStatus === 'idle' && !isCompacting;
  const isInitializing = harnessStatus === 'initializing';
  const isStreaming = harnessStatus === 'streaming';
  const sessionError = harnessError ?? localError;
  const clearSessionError = useCallback(() => setLocalError(null), []);

  // Messages come directly from the harness — single pipeline, no merge.
  // Single pipeline: harness events are the sole message source.
  // No merge, no dedup, no timestamp comparison.
  const mergedMessages = harnessMessages;

  // Derive toolResults from messages — scan for tool_result content blocks
  // so MessageList can resolve tool_use spinners.
  const toolResults = useMemo(() => {
    const results: Record<string, ToolResult> = {};
    for (const msg of mergedMessages) {
      if (!Array.isArray(msg.content)) continue;
      for (const block of msg.content) {
        const b = block as Record<string, unknown>;
        if (b.type === 'tool_result' && typeof b.tool_use_id === 'string') {
          results[b.tool_use_id] = {
            status: 'completed',
            result: typeof b.content === 'string' ? b.content : undefined,
            is_error: typeof b.is_error === 'boolean' ? b.is_error : undefined,
          };
        }
      }
    }
    return results;
  }, [mergedMessages]);

  // Action wrappers
  /** The open question a message sent now is about, without being the answer to it. */
  const discussesRef = useRef<string | null>(null);
  const sendAbout = useCallback<typeof harnessSend>(
    (message, extra) => harnessSend(message, discussesRef.current ? { ...extra, discusses: discussesRef.current } : extra),
    [harnessSend],
  );
  const sendMessage = useConversationSendMessage({
    conversationId,
    connected: harnessConnected,
    send: sendAbout,
    compact: harnessCompact,
    reconnect: harnessReconnect,
    setLocalError,
  });

  const harnessStop = useCallback(async (): Promise<boolean> => {
    try {
      await harnessStopFn();
      return true;
    } catch {
      return false;
    }
  }, [harnessStopFn]);

  const forceKill = useCallback(async () => { await harnessStopFn(); }, [harnessStopFn]);

  const toggleTaskExpanded = useCallback((toolUseId: string) => {
    setExpandedTasks(prev => {
      const next = new Set(prev);
      if (next.has(toolUseId)) next.delete(toolUseId);
      else next.add(toolUseId);
      return next;
    });
  }, []);

  const clearNextSteps = useCallback(() => setProposedNextSteps(null), []);

  const enqueueMessage = useCallback(async (displayMessage: string) => {
    // Always send directly — sendMessage handles mid-turn injection via harnessSend
    await sendMessage(displayMessage);
  }, [sendMessage]);


  // Narrow objects for sub-hooks
  const sendSession = useMemo(() => ({
    messages: mergedMessages,
    isActive,
    isConnected: harnessConnected,
    proposedNextSteps,
    clearNextSteps,
    addOptimisticUserMessage: (_text: string) => {},
    sendMessage,
    enqueueMessage,
  }), [mergedMessages, isActive, harnessConnected, proposedNextSteps, clearNextSteps, sendMessage, enqueueMessage]);

  const stopSession = useMemo(() => ({
    stop: harnessStop,
    forceKill,
  }), [harnessStop, forceKill]);

  const [conversationTitle] = useState<string>('Conversation');
  const [isPermissionDecisionLoading, setIsPermissionDecisionLoading] = useState(false);
  const [sessionFailureError, setSessionFailureError] = useState<string | null>(null);
  const [isStopRequested, setIsStopRequested] = useState(false);

  // Auto-dismiss transient network errors (e.g., "Load failed" on mobile app-switch)
  const clearSessionFailureError = useCallback(() => setSessionFailureError(null), []);
  useTransientErrorDismiss({
    sessionError: sessionError,
    sessionFailureError,
    clearSessionError: clearSessionError,
    clearSessionFailureError,
  });

  const { insightsPanelOpen, toggleInsightsPanel, closeInsightsPanel } = useInsightsPanelState({ open: sidebarOpen ?? false, toggle: onToggleSidebar });
  /** The panel over a view that starts with it closed. */
  const [panelOverView, setPanelOverView] = useState(false);

  // Cross-session sidebar state is managed by parent (ConversationViewWrapper)
  // to prevent remount on session change
  const crossSessionSidebarOpen = sidebarOpen ?? false;

  // Cross-session overlay (inline panel over messages)

  // Feedback panel overlay

  // Stable callbacks for Composer (avoids re-creating on every render, which would
  // trigger useEffect re-fires in Composer for directory/command fetching)
  const handleFetchFileSystem = useCallback(async (directory: string) => {
    try {
      const response = await api.listDirectory({
        path: directory || '',
        recursive: false,
        respectGitignore: true,
      });
      return response.entries;
    } catch (error) {
      console.error('Failed to fetch file system entries:', error);
      return [];
    }
  }, []);

  const handleFetchCommands = useCallback(async (workingDirectory?: string) => {
    try {
      const response = await api.getCommands(workingDirectory || '');
      return response.commands;
    } catch (error) {
      console.error('Failed to fetch commands:', error);
      return [];
    }
  }, []);

  const {
    conversations,
    pendingInsightsUpdates,
    invalidateConversations,
    setSessionOptimisticOngoing,
  } = useConversations();
  const conversationSummary = useMemo<UnifiedConversationSummary | null>(() => {
    if (!conversationId) return null;
    return conversations.find((conversation) => conversation.conversationId === conversationId) || null;
  }, [conversations, conversationId]);
  const sessionStatus = useSessionStatus(conversationId);
  // Same window limit as the model above: the subagent's `task:started` can be
  // older than every loaded event, and the page then called a session with a
  // subagent running Ready. The server derives this from the whole run.
  const pendingWork = windowPendingWork ?? sessionStatus.pendingWork ?? null;
  // The turn is running, but only on a command or timer it started.
  const turnWaiting = sessionStatus.turnWait !== null;
  const activeProvider: Provider = conversationSummary?.activeProvider
    ?? conversationSummary?.latestProvider
    ?? sessionStatus.provider
    ?? 'claude';
  const activeProviderCapabilities = getProviderCapabilities(activeProvider);


  // Refs
  const columnRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<ComposerRef>(null);
  const hasInitiallyFocusedRef = useRef(false);
  const nextStepsDismissedRef = useRef(false);
  const navStartRef = useRef<{ conversationId?: string; time?: number; traceId?: string }>({});
  const loadRecoveryAttemptsRef = useRef<Record<string, number>>({});
  const loadRecoveryInFlightRef = useRef(false);

  // Clear navigation state to prevent issues on refresh
  useEffect(() => {
    if (location.state) {
      try {
        window.history.replaceState({}, document.title);
      } catch (_error) {
        // Navigation state replacement is best-effort.
      }
    }
  }, [location]);

  // Reset focus tracking when conversationId changes
  useEffect(() => {
    hasInitiallyFocusedRef.current = false;
    nextStepsDismissedRef.current = false;
  }, [conversationId]);

  // Refetch conversation details when a session completes (ongoing → completed).
  // See session-active-state.ts for shouldRefetchOnCompletion logic.
  const prevOngoing = useRef(sessionStatus.isOngoing);
  useEffect(() => {
    const wasOngoing = prevOngoing.current;
    prevOngoing.current = sessionStatus.isOngoing;

    if (shouldRefetchOnCompletion(wasOngoing, sessionStatus.isOngoing) && conversationId) {
      // The status endpoint only reports 'completed' after the backend has
      // finished writing; HTTP fetch latency provides natural debounce.
      // eslint-disable-next-line no-console
      console.debug(`[DETAIL-TRACE] completion-edge invalidating details for ${conversationId?.slice(0, 12)}`);
      void queryClient.invalidateQueries({ queryKey: conversationKeys.details(conversationId) });
    }
  }, [sessionStatus.isOngoing, conversationId, queryClient]);

  // Reset state when navigating to a different session
  const prevSessionIdRef = useRef(conversationId);
  useEffect(() => {
    if (prevSessionIdRef.current === conversationId) return;
    prevSessionIdRef.current = conversationId;
    setIsStopRequested(false);
    setPendingModel(null);
    setPendingReasoningEffort(null);

    if (conversationId) {
      // Force fresh conversation details on session switch. The details query
      // has a 30s staleTime, so cached data from a previous visit may be missing
      // the final response if the session completed in between.
      // eslint-disable-next-line no-console
      console.debug(`[DETAIL-TRACE] session-switch invalidating details for ${conversationId?.slice(0, 12)}`);
      void queryClient.invalidateQueries({ queryKey: conversationKeys.details(conversationId) });

      // Force fresh session status so stale 'ongoing' from a previous visit
      // doesn't keep the Live indicator stuck after the session has completed.
      void queryClient.invalidateQueries({ queryKey: sessionStatusKeys.one(conversationId) });
    }
  }, [conversationId, queryClient]);

  const INITIAL_MESSAGE_LIMIT = 50;

  const {
    data: conversationDetails,
    isLoading: detailsLoading,
    error: detailsError,
    isFetching: detailsFetching,
  } = useQuery({
    queryKey: conversationKeys.details(conversationId || ''),
    queryFn: () => {
      const traceId = navStartRef.current.conversationId === conversationId
        ? navStartRef.current.traceId
        : undefined;
      // eslint-disable-next-line no-console
      console.debug(`[DETAIL-TRACE] queryFn executing for ${conversationId?.slice(0, 12)} traceId=${traceId?.slice(0, 16)}`);
      return loadConversationDetails(conversationId!, {
        // Messages come from harness events; this is for the rest.
        metadataOnly: true,
        traceId,
        timeout: 20_000,
      });
    },
    enabled: !!conversationId,
    staleTime: 30_000,
    // Reuse fresh query data on rapid revisits during session-switch/archive flows.
    // Query keys are conversation-specific, so this does not risk showing a different session.
    refetchOnMount: true,
    // Visibility refresh is handled explicitly in the effect above.
    refetchOnWindowFocus: false,
    // Retry transient failures: 404s (new session, JSONL not yet written),
    // network errors (tab resume before network stack wakes up), and timeouts.
    retry: (failureCount, error) => {
      if (failureCount >= 3) return false;
      if (!(error instanceof Error)) return false;
      const msg = error.message;
      const is404 = msg.includes('not found');
      const isNetwork = msg.includes('Failed to fetch') || msg.includes('NetworkError') || msg.includes('Load failed');
      const isTimeout = msg.includes('timeout');
      return is404 || isNetwork || isTimeout;
    },
    retryDelay: (attemptIndex) => Math.min(500 * 2 ** attemptIndex, 3000),
  });

  // The effort the conversation is recorded as running at, from the segment
  // (Codex) or encoded in the serving model id (Antigravity). Shown when the
  // user has not picked anything, so the control tells the truth instead of
  // falling back to the default entry.
  const savedReasoningEffort = conversationDetails?.reasoningEffort ?? null;
  const currentAntigravityModel = activeProvider === 'antigravity'
    ? (antigravityModelEntry(harnessSessionModel)?.id ?? harnessSessionModel)
    : null;
  const currentAntigravityEffort = activeProvider === 'antigravity'
    ? antigravityModelEffort(harnessSessionModel)
    : null;
  const effectiveAntigravityEffort = useMemo(() => {
    if (activeProvider !== 'antigravity') return null;
    const entry = antigravityModelEntry(pendingModel ?? harnessSessionModel ?? DEFAULT_ANTIGRAVITY_PICKER_ID);
    const candidate = pendingReasoningEffort ?? currentAntigravityEffort;
    if (candidate && entry?.efforts.includes(candidate)) return candidate;
    return entry?.defaultEffort ?? null;
  }, [activeProvider, pendingModel, harnessSessionModel, pendingReasoningEffort, currentAntigravityEffort]);

  // Drop the pending choice once the conversation is actually on it: the saved
  // value takes over from there, and a later change made elsewhere is not
  // masked by a selection the user has already had applied.
  const confirmedReasoningEffort = activeProvider === 'antigravity'
    ? currentAntigravityEffort
    : activeProvider === 'claude'
      ? (savedReasoningEffort ?? DEFAULT_CLAUDE_EFFORT)
      : savedReasoningEffort;
  useEffect(() => {
    if (pendingReasoningEffort && pendingReasoningEffort === confirmedReasoningEffort) {
      setPendingReasoningEffort(null);
    }
  }, [pendingReasoningEffort, confirmedReasoningEffort]);

  // Drop a pending effort if the newly selected model does not offer it.
  useEffect(() => {
    if (!pendingReasoningEffort) return;
    if (activeProvider === 'antigravity') {
      const efforts = antigravityModelEntry(pendingModel ?? harnessSessionModel ?? DEFAULT_ANTIGRAVITY_PICKER_ID)?.efforts ?? [];
      if (!efforts.includes(pendingReasoningEffort)) setPendingReasoningEffort(null);
    } else if (activeProvider === 'codex') {
      const efforts = effortsForCodexModel(pendingModel ?? harnessSessionModel ?? DEFAULT_CODEX_MODEL_ID, levels);
      if (!efforts.includes(pendingReasoningEffort)) setPendingReasoningEffort(null);
    } else if (activeProvider === 'claude') {
      const efforts = effortsForClaudeModel(pendingModel ?? harnessSessionModel ?? '');
      if (!efforts.includes(pendingReasoningEffort)) setPendingReasoningEffort(null);
    }
  }, [activeProvider, pendingModel, harnessSessionModel, pendingReasoningEffort, levels]);

  const handleConversationModelChange = useCallback((modelId: string | null) => {
    if (activeProvider === 'antigravity') {
      setPendingModel(modelId === currentAntigravityModel ? null : modelId);
      return;
    }
    setPendingModel(modelId === harnessSessionModel ? null : modelId);
  }, [activeProvider, currentAntigravityModel, harnessSessionModel]);

  const handleConversationEffortChange = useCallback((effortId: string | null) => {
    if (activeProvider === 'antigravity') {
      const entry = antigravityModelEntry(pendingModel ?? harnessSessionModel ?? DEFAULT_ANTIGRAVITY_PICKER_ID);
      const chosen = effortId ?? entry?.defaultEffort ?? null;
      setPendingReasoningEffort(chosen === currentAntigravityEffort ? null : chosen);
      return;
    }
    if (activeProvider === 'claude') {
      const currentClaudeEffort = savedReasoningEffort ?? DEFAULT_CLAUDE_EFFORT;
      const chosen = effortId ?? DEFAULT_CLAUDE_EFFORT;
      setPendingReasoningEffort(chosen === currentClaudeEffort ? null : chosen);
      return;
    }
    const chosen = effortId ?? DEFAULT_CODEX_EFFORT;
    setPendingReasoningEffort(chosen === savedReasoningEffort ? null : chosen);
  }, [activeProvider, pendingModel, harnessSessionModel, currentAntigravityEffort, savedReasoningEffort]);

  const handleConversationModelAndEffortChange = useCallback(
    (modelId: string | null, effortId: string | null, meta: { optionId: string; group?: string }) => {
      if (activeProvider === 'antigravity') {
        const pickedModel = modelId ?? meta.optionId;
        const entry = antigravityModelEntry(pickedModel);
        const chosenEffort = effortId ?? entry?.defaultEffort ?? null;
        setPendingModel(pickedModel === currentAntigravityModel ? null : pickedModel);
        setPendingReasoningEffort(chosenEffort === currentAntigravityEffort ? null : chosenEffort);
        return;
      }
      if (activeProvider === 'claude') {
        if (meta.group === 'Your endpoints') {
          setPendingModel(modelId === harnessSessionModel ? null : modelId);
          setPendingReasoningEffort(null);
          return;
        }
        setPendingModel(modelId === harnessSessionModel ? null : modelId);
        const currentClaudeEffort = savedReasoningEffort ?? DEFAULT_CLAUDE_EFFORT;
        const chosenEffort = effortId ?? DEFAULT_CLAUDE_EFFORT;
        setPendingReasoningEffort(chosenEffort === currentClaudeEffort ? null : chosenEffort);
        return;
      }
      setPendingModel(modelId === harnessSessionModel ? null : modelId);
      const chosenEffort = effortId ?? DEFAULT_CODEX_EFFORT;
      setPendingReasoningEffort(chosenEffort === savedReasoningEffort ? null : chosenEffort);
    },
    [activeProvider, currentAntigravityModel, currentAntigravityEffort, harnessSessionModel, savedReasoningEffort],
  );

  // A coordinator's thread is its conversation with the user and its worker
  // blocks; its own tool use folds behind one line. The flag comes from the
  // list or the details route (an archived session is not in the list), and
  // a thread that already has workers is a coordinator whatever the flag says.
  const isCoordinator = resolveIsCoordinator(conversationSummary, conversationDetails, workers.length) || character?.role === 'coordinator';
  // The project this thread was picked up from, resolved the same way, so a
  // completed worker reached from a report link behaves like a live one. It
  // is both the header's way back and the test for a worker session.
  const parentConversationId = resolveParentConversationId(
    conversationSummary,
    conversationDetails,
    conversations.find(c => c.conversationId === (conversationSummary?.pickedUpFrom ?? conversationDetails?.pickedUpFrom)),
  );
  // A worker's mission and history restate the project thread it was picked up
  // from, so it gets no panel — and no toggle offering one. A worker that is
  // itself a coordinator keeps its own workers panel.
  const isWorkerSession = Boolean(parentConversationId);
  const liveJobs = useLiveJobs(embedded ? undefined : conversationId);
  // Same list-then-details resolution: without it an archived session, which
  // has no list row, reads as active and its header offers Archive again
  // instead of Restore.
  const isArchived = resolveIsArchived(conversationSummary, conversationDetails);
  // A worker with no list row (archived, or not yet listed) takes its title
  // from the task its project dispatched it with.
  const { data: workerTask } = useQuery({
    queryKey: ['worker-task', parentConversationId, conversationId],
    queryFn: async (): Promise<string | null> => {
      const response = await api.getWorkers(parentConversationId!);
      return response.workers.find((worker) => worker.worker === conversationId)?.task ?? null;
    },
    enabled: Boolean(parentConversationId && conversationId && !conversationSummary),
    staleTime: 5 * 60_000,
  });
  const sessionTitle = resolveSessionTitle(
    conversationSummary ? titleOf(conversationSummary) : null,
    conversationDetails,
    workerTask,
  );
  // The loaded messages give what was just streamed; the server reads the
  // whole log, so older screenshots and links stay listed.
  const { data: indexedOutputs } = useQuery({
    queryKey: ['conversation-outputs', conversationId],
    queryFn: async (): Promise<ProjectOutputs | null> => {
      const response = await fetch(`/api/conv/${encodeURIComponent(conversationId!)}/outputs`);
      return response.ok ? (await response.json() as ProjectOutputs) : null;
    },
    enabled: Boolean(conversationId && isCoordinator && (insightsPanelOpen || panelOverView)),
    staleTime: 60_000,
    refetchInterval: 120_000,
  });
  const projectOutputs = useMemo(
    () => (isCoordinator && (insightsPanelOpen || panelOverView) ? mergeOutputs(extractOutputs(harnessMessages), indexedOutputs ?? null) : null),
    [isCoordinator, insightsPanelOpen, panelOverView, harnessMessages, indexedOutputs],
  );
  const threadRenderItems = useMemo(
    () => (isCoordinator ? foldCoordinatorMachinery(harnessRenderItems, isStreaming) : harnessRenderItems),
    [isCoordinator, harnessRenderItems, isStreaming],
  );

  const {
    data: codexGoalResponse,
  } = useQuery({
    queryKey: ['codex-goal', conversationId],
    queryFn: () => api.getCodexGoal(conversationId!),
    enabled: Boolean(conversationId && activeProvider === 'codex'),
    staleTime: 10_000,
    refetchOnWindowFocus: false,
  });

  const codexGoal = activeProvider === 'codex'
    ? (codexGoalEventSeen ? harnessCodexGoal : codexGoalResponse?.goal ?? null)
    : null;

  const setCodexGoal = useCallback((goal: typeof codexGoal) => {
    queryClient.setQueryData(['codex-goal', conversationId], { goal });
  }, [conversationId, queryClient]);

  const handleSaveCodexGoal = useCallback(async (objective: string) => {
    if (!conversationId) return;
    const response = await api.updateCodexGoal(conversationId, {
      objective,
      status: 'active',
    });
    setCodexGoal(response.goal);
  }, [conversationId, setCodexGoal]);

  const handlePauseCodexGoal = useCallback(async () => {
    if (!conversationId) return;
    const response = await api.pauseCodexGoal(conversationId);
    setCodexGoal(response.goal);
  }, [conversationId, setCodexGoal]);

  const handleResumeCodexGoal = useCallback(async () => {
    if (!conversationId) return;
    const response = await api.resumeCodexGoal(conversationId);
    setCodexGoal(response.goal);
  }, [conversationId, setCodexGoal]);

  const handleClearCodexGoal = useCallback(async () => {
    if (!conversationId) return;
    await api.clearCodexGoal(conversationId);
    setCodexGoal(null);
  }, [conversationId, setCodexGoal]);

  useSessionVisibilityRefresh({
    conversationId,
    queryClient,
  });

  // Load insights
  const { data: insights } = useQuery({
    queryKey: ['insights', conversationId],
    queryFn: () => api.unifiedGetInsights(conversationId!, true),
    enabled: !!conversationId,
    staleTime: 30_000,
    refetchOnMount: true,
    refetchOnWindowFocus: false,
  });

  const { data: history } = useQuery({
    queryKey: ['insights', conversationId, 'turns'],
    queryFn: () => api.getSessionTurns(conversationId!),
    enabled: Boolean(conversationId && !embedded && !isCoordinator && !isWorkerSession),
    retry: false,
  });
  // Keep the saved open preference while there's nothing to display.
  const turns = history?.turns ?? [];
  const mission = insights?.context?.mission?.trim();
  const hasInsightsPanel = isCoordinator || (!isWorkerSession && Boolean(mission || turns.length || liveJobs.length));

  const { onPerfRender } = useConversationNavigationTelemetry({
    conversationId,
    conversationDetails,
    insights,
    navStartRef,
    navigationDebugEnabled: debugFlags.navigation,
  });

  const {
    pendingQuestions,
    handleAnswerPendingQuestion,
    handleDismissPendingQuestion,
  } = usePendingQuestions({
    conversationId,
    isSessionIdle: isIdle,
    reconnectToStream: harnessReconnect,
  });

  // Claude's AskUserQuestion is answered on its own tool card in the thread.
  // The rest have no card there and are shown below the messages: Codex's,
  // and the prompts Claude Code asks itself (its mod hot-reload confirm),
  // which come under a made-up tool_use id that no message carries.
  const threadToolUseIds = useMemo(() => {
    const ids = new Set<string>();
    const collect = (messages: ChatMessage[]) => {
      for (const m of messages) {
        if (typeof m.content === 'string') continue;
        for (const block of m.content) {
          if (block.type === 'tool_use' && typeof block.id === 'string') ids.add(block.id);
        }
      }
    };
    collect(harnessMessages);
    for (const children of Object.values(harnessChildrenMessages)) collect(children);
    return ids;
  }, [harnessMessages, harnessChildrenMessages]);
  const isOnToolCard = (q: PendingQuestion) => q.id.startsWith(CLAUDE_QUESTION_ID_PREFIX) && threadToolUseIds.has(q.toolUseId);
  const inlineQuestion = pendingQuestions.find(isOnToolCard);
  const bannerQuestion = pendingQuestions.find((q) => !isOnToolCard(q)) ?? null;
  const currentQuestionRequest = useMemo<QuestionRequest | null>(() => inlineQuestion ? {
    id: inlineQuestion.id,
    streamingId: inlineQuestion.streamingId,
    toolUseId: inlineQuestion.toolUseId,
    questions: inlineQuestion.questions,
    timestamp: inlineQuestion.createdAt,
    status: 'pending',
  } : null, [inlineQuestion]);

  // Compute sync state for insights panel
  const syncState = useMemo((): SyncState | undefined => {
    if (!insights) return undefined;
    const lastUpdateTime = insights.patchedAt || insights.computedAt || null;

    return { lastUpdateTime };
  }, [insights]);

  // Process conversation details for metadata only — messages come from harness events.
  useEffect(() => {
    if (!conversationDetails) return;
    if (conversationDetails.sessionId !== conversationId) return;

    maybeApplyProposedNextStepsFromConversationDetails({
      conversationDetails,
      currentProposedNextSteps: proposedNextSteps,
      isSessionIdle: isIdle,
      isDismissedThisSession: nextStepsDismissedRef.current,
      setProposedNextSteps: setProposedNextSteps,
    });


    maybeFocusComposerOnInitialConversationLoad({
      hasInitiallyFocusedRef,
      // With the caret where it was left. A draft otherwise reopens with it before the first word.
      composerRef: { current: { focusInput: () => {
        const composer = composerRef.current;
        const caret = (conversationId && leftAt(conversationId).caret) ?? Number.MAX_SAFE_INTEGER;
        composer?.setSelectionRange(Number(caret), Number(caret));
        composer?.focusInput();
      } } },
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationDetails, proposedNextSteps]);

  useDocumentTitle({
    conversationSummary,
    insights,
    conversationTitle,
  });

  const toggleCrossSessionSidebar = useCallback(() => {
    onToggleSidebar?.();
  }, [onToggleSidebar]);

  // Highlight-a-span-and-note-it annotations for this conversation. Owned here
  // so the chips (above the composer) and the send path see the same list.
  const {
    annotations: pendingAnnotations,
    addAnnotation,
    updateAnnotation,
    removeAnnotation,
    clearAnnotations,
    getPendingAnnotations,
    sendingCount: sendingAnnotationCount,
    beginSendingAnnotations,
    releaseAnnotations,
    consumeAnnotations,
  } = useMessageAnnotations(conversationId);
  const unsentAnnotationCount = pendingAnnotations.length - sendingAnnotationCount;
  // Notes on passages are highlighted in the transcript; notes on screenshots are drawn in the image viewer.
  const passageAnnotations = useMemo(() => pendingAnnotations.filter((annotation) => !annotation.image), [pendingAnnotations]);
  const imageNotes = useMemo<ImageNotesApi>(() => ({
    notes: pendingAnnotations.filter((annotation) => annotation.image),
    add: ({ messageId, src, path, label, box, note }) => addAnnotation({ messageId, quote: label, note, image: { src, ...(path ? { path } : {}), box } }),
    update: updateAnnotation,
    remove: removeAnnotation,
  }), [pendingAnnotations, addAnnotation, updateAnnotation, removeAnnotation]);
  const sideQuestionsApi = useSideQuestions(embedded ? undefined : conversationId);
  const [askDraft, setAskDraft] = useState<AssistantSelectionTarget | null>(null);
  const clearAskDraft = useCallback(() => setAskDraft(null), []);
  const [sideChatExpanded, setSideChatExpanded] = useState(false);

  const {
    handleSendMessage,
  } = useConversationSendHandlers({
    conversationId,
    provider: activeProvider,
    conversationPausedReason: conversationSummary?.pausedReason,
    session: sendSession,
    setSessionOptimisticOngoing,
    invalidateConversations,
    setSessionFailureError,
    nextStepsDismissedRef,
    getPendingAnnotations,
    onAnnotationsSending: beginSendingAnnotations,
    onAnnotationsReleased: releaseAnnotations,
    onAnnotationsSent: consumeAnnotations,
  });

  // Antigravity encodes model and thinking level in one id (`agy:gemini-4-neon-xhigh`).
  // Combine pending model/effort changes into that full id on send, and omit both
  // when neither changed so ordinary turns don't trigger a respawn.
  /** Each send goes to the latest message, wherever the reader was. */
  const [sends, setSends] = useState(0);
  useEffect(() => (embedded ? undefined : forgetSent), [embedded]);
  const handleComposerSubmit = useCallback(async (
    message: string,
    workingDirectory?: string,
    model?: string,
    permissionMode?: string,
    attachments?: Parameters<typeof handleSendMessage>[4],
    reasoningEffort?: string,
    pastes?: Parameters<typeof handleSendMessage>[6],
  ) => {
    noteSent(message);
    setSends((n) => n + 1);
    if (activeProvider === 'antigravity') {
      let targetModel: string | undefined;
      if (pendingModel !== null || pendingReasoningEffort !== null) {
        const base = pendingModel ?? currentAntigravityModel ?? DEFAULT_ANTIGRAVITY_PICKER_ID;
        const full = antigravityModelId(base, pendingReasoningEffort ?? currentAntigravityEffort);
        if (full !== harnessSessionModel) targetModel = full;
      }
      return handleSendMessage(message, workingDirectory, targetModel, permissionMode, attachments, undefined, pastes);
    }
    if (activeProvider === 'claude') {
      const targetEffort = pendingReasoningEffort ?? undefined;
      const accepted = await handleSendMessage(message, workingDirectory, model, permissionMode, attachments, targetEffort, pastes);
      if (targetEffort && conversationId) {
        void queryClient.invalidateQueries({ queryKey: conversationKeys.details(conversationId) });
      }
      return accepted;
    }
    return handleSendMessage(message, workingDirectory, model, permissionMode, attachments, reasoningEffort, pastes);
  }, [
    activeProvider,
    conversationId,
    pendingModel,
    pendingReasoningEffort,
    currentAntigravityModel,
    currentAntigravityEffort,
    harnessSessionModel,
    handleSendMessage,
    queryClient,
  ]);

  // The toolkit composer refuses an empty submit, so "notes with no typed
  // message" needs its own entry point into the same send path.
  const handleSendNotesOnly = useCallback(() => {
    if (getPendingAnnotations().length === 0) return;
    setSends((n) => n + 1);
    void handleSendMessage('', undefined, undefined, conversationSummary?.permissionMode || undefined);
  }, [handleSendMessage, getPendingAnnotations, conversationSummary?.permissionMode]);

  // Composer status controls are deliberately ordered Notes → Goal → Context.
  // Each control disappears when it has nothing useful to show.
  const renderComposerStatusControls = useCallback(() => (
    <>
      <AnnotationStatusBadge
        annotations={pendingAnnotations}
        onClearAll={clearAnnotations}
        onRemove={removeAnnotation}
        onSendNotesOnly={handleSendNotesOnly}
        sendDisabled={isPermissionDecisionLoading}
        sendingCount={sendingAnnotationCount}
      />
      {activeProviderCapabilities.goals && codexGoal && (
        <ComposerGoalControl
          placement="status"
          objective={codexGoal.objective}
          status={codexGoal.status}
          disabled={isActive}
          onSave={handleSaveCodexGoal}
          onPause={handlePauseCodexGoal}
          onResume={handleResumeCodexGoal}
          onClear={handleClearCodexGoal}
        />
      )}
      <ComposerContextControl
        usage={harnessUsage}
        compaction={harnessCompaction}
        canCompact={isIdle}
        onCompact={harnessCompact}
      />
    </>
  ), [
    activeProviderCapabilities.goals,
    clearAnnotations,
    codexGoal,
    handleClearCodexGoal,
    handlePauseCodexGoal,
    handleResumeCodexGoal,
    handleSaveCodexGoal,
    handleSendNotesOnly,
    harnessCompact,
    harnessCompaction,
    harnessUsage,
    isActive,
    isIdle,
    isPermissionDecisionLoading,
    pendingAnnotations,
    removeAnnotation,
    sendingAnnotationCount,
  ]);

  const renderComposerGoalAction = useCallback(() => {
    if (!activeProviderCapabilities.goals || codexGoal || !isIdle) return null;
    return (
      <ComposerGoalControl
        placement="action"
        objective=""
        disabled={!isIdle}
        onSave={handleSaveCodexGoal}
        onClear={handleClearCodexGoal}
      />
    );
  }, [
    activeProviderCapabilities.goals,
    codexGoal,
    handleClearCodexGoal,
    handleSaveCodexGoal,
    isIdle,
  ]);

  const handleSelectNextStep = useCallback((prompt: string) => {
    nextStepsDismissedRef.current = true;
    clearNextSteps();
    const sessionPermissionMode = conversationSummary?.permissionMode;
    void handleSendMessage(prompt, undefined, undefined, sessionPermissionMode || undefined);
  }, [handleSendMessage, conversationSummary?.permissionMode, clearNextSteps]);

  const handleDismissNextSteps = useCallback(() => {
    nextStepsDismissedRef.current = true;
    clearNextSteps();
  }, [clearNextSteps]);

  const handlePermissionDecision = useCallback(async (
    requestId: string,
    action: 'approve' | 'deny',
    denyReason?: string
  ) => {
    if (isPermissionDecisionLoading) return;

    setIsPermissionDecisionLoading(true);
    try {
      await answerPermission(requestId, action, denyReason);
    } catch (err) {
      console.error('Failed to send permission decision:', err);
    } finally {
      setIsPermissionDecisionLoading(false);
    }
  }, [isPermissionDecisionLoading, answerPermission]);

  const handlePermissionPattern = useCallback(async (
    requestId: string,
    pattern: string,
    scope: 'session' | 'global'
  ) => {
    if (isPermissionDecisionLoading) return;

    setIsPermissionDecisionLoading(true);
    try {
      await answerPermissionWithPattern(requestId, pattern, scope);
    } catch (err) {
      console.error(`Failed to add pattern to ${scope} allowlist:`, err);
    } finally {
      setIsPermissionDecisionLoading(false);
    }
  }, [isPermissionDecisionLoading, answerPermissionWithPattern]);

  const handlePermissionPatterns = useCallback(async (
    requestId: string,
    patterns: string[],
    scope: 'session' | 'global'
  ) => {
    if (isPermissionDecisionLoading) return;

    setIsPermissionDecisionLoading(true);
    try {
      await answerPermissionWithPatterns(requestId, patterns, scope);
    } catch (err) {
      console.error(`Failed to add patterns to ${scope} allowlist:`, err);
    } finally {
      setIsPermissionDecisionLoading(false);
    }
  }, [isPermissionDecisionLoading, answerPermissionWithPatterns]);

  const { handleStop } = useConversationStopHandler({
    session: stopSession,
    conversationId,
    setStopRequested: setIsStopRequested,
  });
  // Reset session-level state when navigating between sessions
  useEffect(() => {
    setSessionFailureError(null);
  }, [conversationId]);

  const recoverStuckSessionLoad = useCallback(async (reason: SessionLoadWatchdogReason) => {
    if (!conversationId) return;
    if (loadRecoveryInFlightRef.current) return;

    const attempt = (loadRecoveryAttemptsRef.current[conversationId] || 0) + 1;
    if (attempt > SESSION_LOAD_MAX_RECOVERY_ATTEMPTS) return;
    loadRecoveryAttemptsRef.current[conversationId] = attempt;
    loadRecoveryInFlightRef.current = true;

    const navState = navStartRef.current;
    const elapsedMs = navState.conversationId === conversationId && navState.time
      ? Math.round(performance.now() - navState.time)
      : null;

    logSessionLoadWatchdogTriggered({
      sessionId: conversationId,
      reason,
      attempt,
      elapsedMs,
    });

    try {
      reconnectClaudeStreamIfNeeded({
        streamingId: null,
        isConnected: harnessConnected,
        reconnectToStream: harnessReconnect,
      });

      await reconnectFromConversationStatus({
        sessionId: conversationId,
        reconnectToStream: harnessReconnect,
      });

      await refetchSessionWatchdogQueries({
        queryClient,
        sessionId: conversationId,
      });
    } finally {
      loadRecoveryInFlightRef.current = false;
    }
  }, [
    conversationId,
    harnessConnected,
    harnessReconnect,
    queryClient,
  ]);

  const unifiedHydrating = !detailsError && detailsLoading;
  const isLoading = unifiedHydrating;

  const combinedMessages = useMemo(() => {
    return dedupeNearDuplicateUserMessages(mergedMessages);
  }, [mergedMessages]);

  // Diagnostic: detect duplicate messages and ship telemetry with causal trace
  useDuplicateMessageDetector({
    conversationId: conversationId ?? null,
    messages: combinedMessages,
    actionTrace: harnessActionTrace,
    connected: harnessConnected,
    status: harnessStatus,
  });

  const [atEnd, setAtEnd] = useState(true);
  const {
    hasMoreMessages,
    isLoadingMore,
    jumpToMessageId,
    loadMoreMessages,
    handleJumpToTurn,
    jumpToMessage,
    onJumpHandled,
    onJumpMissing,
    onFollowLive,
  } = useMessagePagination({
    conversationId,
    combinedMessages,
    fetchHistory: harnessFetchHistory,
    releaseHistory: harnessReleaseHistory,
    firstEventSeq,
    loadedCount,
    atLiveEnd: atEnd,
    initialMessageLimit: INITIAL_MESSAGE_LIMIT,
  });

  // Outputs' way back to a screenshot's message, however far back it is. On a
  // phone the panel is a sheet over the chat, so it closes to show the message.
  const harnessMessagesRef = useRef(harnessMessages);
  harnessMessagesRef.current = harnessMessages;
  const outputsActions = useMemo<OutputsActions | null>(() => (conversationId ? {
    conversationId,
    showSource: async (target) => {
      const result = await jumpToMessage(target);
      if (result === 'shown' && window.matchMedia?.('(max-width: 767px)').matches) closeInsightsPanel();
      return result;
    },
    freshAll: () => extractAllOutputs(harnessMessagesRef.current),
  } : null), [conversationId, closeInsightsPanel, jumpToMessage]);

  // Composer display status — derived directly from harness signals.
  // processAlive = keep-alive process connected (from events: turn:end = alive, run:end = dead)
  // isActive/isStreaming = harness status derivation
  const isProviderBusy = isActive;
  // A turn held on its own question card (a Codex request_user_input_async) waits on the user, not on the agent.
  const awaitingAnswer = isProviderBusy && [...harnessDecisions.byId.values()].some((decision) => decision.asked.holdsTurn && isOpenDecision(decision));
  // An open question stays in reach once its card is out of sight: a strip
  // above the composer for the newest such, and a row in the panel. Either
  // takes the user back to the card to answer it.
  const [cardsInSight, setCardsInSight] = useState<ReadonlySet<string>>(() => new Set());
  const handleCardInSight = useCallback((id: string, inSight: boolean) => setCardsInSight((now) => {
    if (now.has(id) === inSight) return now;
    const next = new Set(now);
    if (inSight) next.add(id); else next.delete(id);
    return next;
  }), []);
  const harnessOpenDecision = harnessOpenDecisions.at(-1) ?? null;
  const cardOutOfSight = harnessOpenDecisions.filter(({ asked }) => !cardsInSight.has(asked.id)).at(-1) ?? null;
  // A coordinator's chat opens at its latest message, unless the reader left it part-way up and nothing has come since.
  const newest = useMemo(() => newestIn(harnessRenderItems), [harnessRenderItems]);
  const said = useMemo(() => newestSaid(harnessRenderItems), [harnessRenderItems]);
  const lastLine = useMemo(() => (isIdle ? linesOf(harnessRenderItems, harnessPendingMessages).at(-1) : undefined), [isIdle, harnessRenderItems, harnessPendingMessages]);
  const [waited, setWaited] = useState(false);
  useEffect(() => { const timer = setTimeout(() => setWaited(true), CATCH_UP_MS); return () => clearTimeout(timer); }, []);
  const settled = harnessHydrationPhase === 'ready' && (harnessCaughtUp || waited);
  const messageJump = useMemo(() => ({ jumpToMessage }), [jumpToMessage]);
  const arrivalTarget = embedded ? null : readMessageTarget(location.search);
  const arrivalQuestion = embedded ? null : new URLSearchParams(location.search).get('question');
  // Coming back to a conversation left part-way up: put exactly where it was. A link to a message goes to that instead.
  const [returnTo, setReturnTo] = useState(() => (embedded || !conversationId || arrivalTarget || arrivalQuestion ? null : leftAt(conversationId).reading ?? null));
  // Being put back is not following something to a message, so it leaves the view showing.
  const followedTo = jumpToMessageId === returnTo?.messageId ? null : jumpToMessageId;
  // Opened with the Chat button on somebody's card: the transcript for this visit, and the view picked for it is kept.
  const openTranscript = Boolean(conversationId && (location.state as { chatFor?: string } | null)?.chatFor === conversationId);
  // Started on the first screen, it goes on there with the user's words still up.
  const [begun] = useState(() => Boolean(conversationId && (location.state as { begun?: string } | null)?.begun === conversationId));
  /** The project as it was last drawn, which is what its functions go by. */
  const projectNow = useRef<ProjectModel | null>(null);
  const projectView = useProjectView({ conversationId: embedded ? undefined : conversationId, parent: parentConversationId, followedTo, openTranscript, latest: projectNow });
  const { control: viewControl, module: viewModule } = projectView;
  /** The view is over the transcript. */
  const covered = projectView.over && !embedded && Boolean(conversationId);
  const replyBox = useReplyBoxHost(), boxed = covered ? replyBox.shown : null;
  // Before the box is drawn with what is kept for it.
  useMemo(() => { if (conversationId && !embedded) moveLetterDraft(conversationId); }, [conversationId, embedded]);
  const quoted = useQuoted(embedded ? undefined : conversationId);
  const [aboveReply, setAboveReply] = useState<HTMLDivElement | null>(null);
  const handleSubmit: typeof handleComposerSubmit = (message, ...args) => {
    const transmit = (text: string): Promise<boolean> => handleComposerSubmit(text, ...args);
    return quoted.send(message, (text) => replyBox.latest.current?.send?.(text, transmit) ?? transmit(text));
  };
  discussesRef.current = boxed?.discusses ?? null;
  // A view that is still being fetched shows the transcript for a moment, which nobody has read.
  const readingTranscript = !covered && !embedded && !projectView.arriving;
  useHearing(conversationId, readingTranscript && settled && atEnd && returnTo === null, said);
  // Taken from a view to one message: that says nothing of the others, so what is new in the view stays new.
  const cameToMessage = useRef(false);
  if (covered) cameToMessage.current = followedTo !== null;
  useSeenInChat(conversationId, readingTranscript && !cameToMessage.current && isCoordinator && harnessHydrationPhase === 'ready', harnessEvents.at(-1)?.timestamp);
  // One that has what is in the panel starts with it closed, and opening it there is for that visit.
  const ownsPanel = covered && viewOf(viewControl.view).panel === 'closed';
  const panelOpen = ownsPanel ? panelOverView : insightsPanelOpen;
  const togglePanel = useCallback(() => { if (ownsPanel) setPanelOverView((open) => !open); else toggleInsightsPanel(); }, [ownsPanel, toggleInsightsPanel]);
  const closePanel = useCallback(() => { if (ownsPanel) setPanelOverView(false); else closeInsightsPanel(); }, [ownsPanel, closeInsightsPanel]);
  // A link to one message (`?message=…&seq=…`, from search or another view):
  // jump once the conversation has loaded, and drop the params so a reload or
  // Back does not jump again.
  const { showToast } = useToast();
  /** Gives why it couldn't be done, or null. */
  const makeProject = useCallback(async (): Promise<string | null> => {
    if (!conversationId) return null;
    try {
      const result = await api.promoteConversation(conversationId);
      if (result.status === 'refused') return result.reason;
      refreshWorkers();
      void invalidateConversations();
      void queryClient.invalidateQueries({ queryKey: conversationKeys.details(conversationId) });
      return null;
    } catch (error) {
      console.error('[Promotion] failed:', error);
      return 'Lattice didn’t answer. Try again in a moment.';
    }
  }, [conversationId, refreshWorkers, invalidateConversations, queryClient]);
  const arrivalKey = arrivalTarget ? `${conversationId}:${arrivalTarget.messageId}:${arrivalTarget.seq ?? ''}` : null;
  useEffect(() => {
    if (!arrivalTarget || !arrivalKey || harnessHydrationPhase !== 'ready') return;
    void navigate({ pathname: location.pathname, search: withoutMessageTarget(location.search) }, { replace: true, state: location.state as unknown });
    void jumpToMessage(arrivalTarget).then((result) => {
      if (result === 'missing') showToast({ title: 'That message is no longer in this conversation', type: 'info', duration: 4000 });
    });
    // Keyed on the target, not the parsed object, which is new every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arrivalKey, harnessHydrationPhase]);
  // A link to an open question (`?question=…`, from the notifications). One already in sight stays where it is.
  useEffect(() => {
    if (!arrivalQuestion || harnessHydrationPhase !== 'ready' || !settled) return;
    void navigate({ pathname: location.pathname, search: withoutMessageTarget(location.search) }, { replace: true, state: location.state as unknown });
    const card = readingTranscript && cardsInSight.has(arrivalQuestion) ? null : harnessCurrentDecisions.find(({ state }) => state.asked.id === arrivalQuestion);
    // A card's message is named for its place in the log.
    if (card) void jumpToMessage({ messageId: card.messageId, seq: Number(card.messageId.slice(2)) });
    // Keyed on the question, as above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arrivalQuestion, harnessHydrationPhase, settled]);
  useEffect(() => {
    if (!returnTo || harnessHydrationPhase !== 'ready') return;
    if (isCoordinator || returnTo.newest !== undefined) {
      if (!settled) return;
      if (newest > (returnTo.newest ?? 0)) { setReturnTo(null); return; }
    }
    void jumpToMessage({ messageId: returnTo.messageId, seq: returnTo.loadedFrom ?? undefined }).finally(() => setReturnTo(null));
    // Only as it opens: once it is being brought back, what arrives leaves it there.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [returnTo, harnessHydrationPhase, settled, jumpToMessage]);
  useLayoutEffect(() => {
    if (embedded || !conversationId) return;
    // The composer as it is on leaving, whichever that is by then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    return () => { if (composerRef.current) leaveCaret(conversationId, composerRef.current.selectionStart); };
  }, [conversationId, embedded]);
  usePagePart('panel', panelOpen, hasInsightsPanel && !embedded ? togglePanel : null);
  /** The question the strip holds. Under a view no card is in the chat to be seen, so it is the newest. */
  const heldCard = covered ? harnessOpenDecision : cardOutOfSight;
  const jumpToOpenCard = useCallback(() => {
    if (heldCard) void jumpToMessage({ messageId: heldCard.messageId, seq: heldCard.seq });
  }, [heldCard, jumpToMessage]);
  // Claude's and Codex's own questions are answered in the thread, so while a view covers it they are held the same way.
  const [toolQuestion] = covered ? pendingQuestions : [];
  const coveredQuestion = toolQuestion ? {
    id: toolQuestion.id,
    question: toolQuestion.questions.map((each) => each.question).join(' '),
    onJump: viewControl.onTranscript,
    onDismiss: () => handleDismissPendingQuestion(toolQuestion.id),
  } : null;
  const dismissOpenCard = useCallback(async () => {
    if (heldCard && conversationId) await dismissQuestion(conversationId, heldCard.asked.id);
  }, [heldCard, conversationId]);

  const actions = useLatest<ProjectModel['actions']>({
    send: async (text, { answers } = {}) => {
      handleDismissNextSteps();
      if (conversationId && conversationSummary?.pausedReason) void api.unifiedUpdateConversation(conversationId, { pausedReason: null });
      const accepted = await sendMessage(text, undefined, undefined, undefined, undefined, undefined, answers);
      if (!accepted) return false;
      setSends((n) => n + 1);
      if (conversationId) setSessionOptimisticOngoing(conversationId, activeProvider);
      void invalidateConversations();
      return true;
    },
    answerQuestion: (question, answer) => answerQuestion(conversationId!, question, answer),
    dismissQuestion: (question) => dismissQuestion(conversationId!, question),
    makeProject,
  });
  const go = useLatest<ProjectModel['go']>({
    transcript: viewControl.onTranscript,
    message: jumpToMessage,
    question: (question) => {
      const card = harnessCurrentDecisions.find(({ state }) => state.asked.id === question);
      // A card's message is named for its place in the log.
      return card ? jumpToMessage({ messageId: card.messageId, seq: Number(card.messageId.slice(2)) }) : Promise.resolve('missing');
    },
    worker: (worker, open) => depth.drillIn(worker, open && 'chat'),
    job: openJob,
    loadBackTo: async (seq) => {
      try {
        await harnessFetchHistory({ untilSeq: seq });
      } catch (error) {
        console.error('Failed to load history back to an event:', error);
      }
    },
  });
  const project: ProjectModel | null = conversationId && !embedded ? {
    id: conversationId,
    title: sessionTitle,
    agent: isCoordinator ? 'Coordinator' : AGENT_NAMES[activeProvider],
    provider: AGENT_NAMES[activeProvider],
    isProject: isCoordinator,
    parent: parentConversationId,
    readOnly: Boolean(conversationSummary?.importedAt),
    ready: harnessHydrationPhase === 'ready',
    settled,
    begun,
    known: workersKnown,
    lost: harnessLost,
    connected: harnessConnected,
    running: harnessStatus === 'streaming' || harnessStatus === 'initializing',
    waitingFor: pendingWork ? PENDING_WORK_STATUS_LABEL[pendingWork] : null,
    error: sessionError,
    events: harnessEvents,
    items: harnessRenderItems,
    unsent: harnessPendingMessages,
    newest,
    workers,
    record,
    jobs: liveJobs,
    questions: harnessOpenDecisions,
    decisions: harnessCurrentDecisions,
    toolQuestion: coveredQuestion && { id: coveredQuestion.id, question: coveredQuestion.question },
    character,
    people,
    place: placeGiven,
    listed: conversationSummary,
    references: sessionReferences,
    panel: hasInsightsPanel ? { open: panelOpen, toggle: togglePanel } : null,
    actions,
    go,
    replyBox: { use: replyBox.use, above: aboveReply, editor: composerRef },
  } : null;
  projectNow.current = project;

  const wasIdleRef = useRef(isIdle);
  useEffect(() => {
    const wasIdle = wasIdleRef.current;
    wasIdleRef.current = isIdle;

    if (!conversationId && isStopRequested) {
      setIsStopRequested(false);
      return;
    }

    // Only clear isStopRequested when the session TRANSITIONS to idle (wasIdle=false → isIdle=true).
    // If the session was already idle when stop was clicked (Connected state),
    // the stop handler's cleanupAll() handles clearing — not this effect.
    if (!isProviderBusy && isIdle && !wasIdle && isStopRequested) {
      setIsStopRequested(false);
    }
  }, [conversationId, isProviderBusy, isIdle, isStopRequested]);

  // Diagnostic: log full status picture on mount (before any transitions)
  const hasLoggedMountRef = useRef(false);
  useEffect(() => {
    hasLoggedMountRef.current = false;
  }, [conversationId]);
  useEffect(() => {
    if (hasLoggedMountRef.current) return;
    hasLoggedMountRef.current = true;
    // eslint-disable-next-line no-console
    console.debug(
      `[status:mount] ${conversationId?.slice(0, 12)}`,
      `alive=${processAlive} busy=${isProviderBusy}`,
      {
        'status.status': sessionStatus.status,
        'status.streamingId': sessionStatus.streamingId?.slice(0, 8) ?? '-',
        'status.isFetching': sessionStatus.isFetching,
        'status.isLoading': sessionStatus.isLoading,
        'status.dataUpdatedAt': sessionStatus.dataUpdatedAt,
        'harnessStatus': harnessStatus,
        'isActive': isActive,
        'harnessConnected': harnessConnected,
        'session.streamingId': '-',
      }
    );
    // `hasLoggedMountRef` is the real guard: it logs once per conversation, and the
    // reset effect above (same dep, declared first, so it commits first) is the only
    // thing that can unblock another log. Depending on the logged values as well would
    // just re-enter and bail, which is what running on every render was already doing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId]);

  // Diagnostic: structured status transition logging for autonomous debugging
  const prevStatusRef = useRef({ isProviderBusy, processAlive });
  useEffect(() => {
    const prev = prevStatusRef.current;
    if (prev.isProviderBusy !== isProviderBusy || prev.processAlive !== processAlive) {
      // eslint-disable-next-line no-console
      console.debug(
        `[status:view] ${conversationId?.slice(0, 12)}`,
        `busy=${isProviderBusy} (was ${prev.isProviderBusy})`,
        `alive=${processAlive} (was ${prev.processAlive})`,
        {
          'isActive': isActive,
          'harnessConnected': harnessConnected,
          'harnessStatus': harnessStatus,
          'status.isOngoing': sessionStatus.isOngoing,
          'status.isFetching': sessionStatus.isFetching,
        }
      );
      prevStatusRef.current = { isProviderBusy, processAlive };
    }
    // The body is a no-op unless one of these two flipped, so these are the only deps
    // that can produce a log. The other values are read from the same render that
    // flipped them, exactly as before.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isProviderBusy, processAlive]);

  // Reset watchdog attempt tracking when switching sessions
  useEffect(() => {
    if (!conversationId) return;
    loadRecoveryAttemptsRef.current[conversationId] = 0;
    loadRecoveryInFlightRef.current = false;
  }, [conversationId]);

  // Session-switch watchdog:
  // - "empty-active": active state present but no content arrives
  // - "slow-hydration": data loading hangs for too long
  useEffect(() => {
    if (!conversationId) return;

    const isNotFoundDetailsError = detailsError instanceof Error && detailsError.message.includes('not found');
    if (detailsError && !(isNotFoundDetailsError && processAlive)) return;

    const attempts = loadRecoveryAttemptsRef.current[conversationId] || 0;
    if (attempts >= SESSION_LOAD_MAX_RECOVERY_ATTEMPTS) return;

    const hasActiveSignal = isProviderBusy;
    const noVisibleContent = combinedMessages.length === 0;
    const slowHydration = detailsLoading || detailsFetching;
    const recovery = evaluateSessionLoadWatchdogRecovery({
      hasActiveSignal,
      noVisibleContent,
      slowHydration,
    });
    if (!recovery.shouldRecover) return;

    const timer = setTimeout(() => {
      void recoverStuckSessionLoad(recovery.reason);
    }, recovery.delayMs);

    return () => clearTimeout(timer);
  }, [
    conversationId,
    detailsError,
    detailsLoading,
    detailsFetching,
    isProviderBusy,
    processAlive,
    combinedMessages.length,
    recoverStuckSessionLoad,
  ]);

  // Suppress 404 errors for new sessions that are actively starting/streaming
  // The JSONL file may not exist yet when navigating immediately after session start
  const isNewSessionStarting = isProviderBusy || processAlive;
  const isNotFoundError = detailsError instanceof Error && detailsError.message.includes('not found');
  const queryError = (detailsError && !(isNotFoundError && isNewSessionStarting))
    ? humanizeLoadError((detailsError as Error).message)
    : null;
  // Also suppress error while retrying
  const displayError = sessionError === 'session_limit' ? null
    : sessionError === 'init_timeout' ? null  // Handled by dedicated banner below
    : detailsFetching ? null  // Suppress errors while retrying
    : (sessionFailureError || sessionError || queryError);

  // A worker's request is its coordinator's to decide until it escalates.
  const inlinePermissionPrompt = permissionRequest?.coordinator && !permissionRequest.escalation ? (
    <PermissionWaitingLine permission={permissionRequest} />
  ) : permissionRequest ? (
    <PermissionBanner
      permission={permissionRequest}
      streamingId={undefined}
      workingDirectory={conversationSummary?.workingDirectory}
      onApprove={() => handlePermissionDecision(permissionRequest!.id, 'approve')}
      onApprovePattern={(pattern, scope) => handlePermissionPattern(permissionRequest!.id, pattern, scope)}
      onApprovePatterns={(patterns, scope) => handlePermissionPatterns(permissionRequest!.id, patterns, scope)}
      onDeny={(reason) => handlePermissionDecision(permissionRequest!.id, 'deny', reason)}
      isLoading={isPermissionDecisionLoading}
    />
  ) : null;

  /** The message a quick reply would answer: the agent's last words, when it has finished and nothing else is waiting on the user. */
  const answerable = readingTranscript && settled && isIdle && !conversationSummary?.importedAt && !permissionRequest && !pendingQuestions.length
    && !harnessOpenDecision && !proposedNextSteps?.length && lastLine?.by === 'them' && !lastLine.ask ? lastLine.id : null;

  // Plan approval callbacks — bound to current conversationId, passed through to toolkit ToolUseRenderer
  const handlePlanApprove = useCallback(async () => {
    if (!conversationId) return;
    await api.resumeConversation(conversationId, {
      message: 'Approved. Proceed with the plan.',
      permissionMode: 'bypassPermissions',
    });
  }, [conversationId]);

  const handlePlanReject = useCallback(async () => {
    if (!conversationId) return;
    await api.resumeConversation(conversationId, {
      message: 'Plan rejected — please revise or take a different approach.',
      permissionMode: 'plan',
    });
  }, [conversationId]);

  return (
    <Profiler id="ConversationView" onRender={onPerfRender}>
      <TeamColorProvider teamName={conversationSummary?.teamName ?? null}>
      <SenderNamesProvider senders={senders}>
      <ReactionsProvider key={conversationId} sessionId={conversationId ?? undefined} reactions={harnessReactions} agentReactions={harnessAgentReactions}>
      <HintsContext.Provider value={harnessHints}>
      <DecisionsProvider sessionId={conversationId ?? undefined} decisions={harnessDecisions} onCardInSight={handleCardInSight}>
      <ExplainsProvider sessionId={conversationId ?? undefined} explains={harnessExplains}>
      <ToolkitBridge>
      <MessageJumpContext.Provider value={messageJump}>
      <div className="h-full w-full flex flex-col bg-background relative overflow-hidden" data-peel-root {...(embedded ? { 'data-side-chat-view': 'true' } : { role: 'main', 'aria-label': 'Conversation view', 'data-morph-part': 'view' })}>
      {!embedded && <ErrorBoundary name="ConversationHeader" inline><ConversationHeader
        sessionId={conversationId}
        isArchived={isArchived}
        isPinned={conversationSummary?.pinned || false}
        subtitle={conversationSummary ? {
          date: new Date(conversationSummary.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
          repo: conversationSummary.workingDirectory.split('/').pop() || 'project',
        } : undefined}
        parentConversationId={parentConversationId}
        workerCube={isWorkerSession ? { working: (harnessStatus === 'streaming' && !turnWaiting) || harnessStatus === 'initializing', model: harnessSessionModel } : undefined}
        title={sessionTitle}
        liveJobs={liveJobs}
        insightsPanelOpen={hasInsightsPanel && panelOpen}
        onToggleInsightsPanel={hasInsightsPanel ? togglePanel : undefined}
        crossSessionSidebarOpen={crossSessionSidebarOpen}
        onToggleCrossSessionSidebar={toggleCrossSessionSidebar}
        views={conversationId ? viewControl : undefined}
        project={character?.canPromote ? { name: people?.[conversationId ?? '']?.name ?? AGENT_NAMES[activeProvider], onMake: makeProject } : undefined}
      /></ErrorBoundary>}

      {displayError && !boxed?.hides?.error && (
        <div
          className="bg-[rgb(var(--color-rose-rgb)/0.1)] border-b border-line text-rose-300 px-4 py-2 text-sm text-center animate-in slide-in-from-top duration-300"
          role="alert"
        >
          {displayError}
        </div>
      )}

      {sessionError === 'init_timeout' && (
        <div
          className="bg-[rgb(var(--color-amber-rgb)/0.1)] border-b border-line text-amber-400 px-4 py-2 text-sm text-center animate-in slide-in-from-top duration-300"
          role="alert"
        >
          Session initialization timed out — the conversation may be too large. Consider starting a fresh session.
        </div>
      )}

      <div className="flex-1 flex overflow-hidden relative" data-morph-part={embedded ? undefined : 'page'}>
        <div ref={columnRef} className="lattice-chat-column flex-1 flex flex-col min-w-0 relative">
          <ImageNotesContext.Provider value={embedded ? null : imageNotes}>
          <Profiler id="MessageList" onRender={onPerfRender}>
            <WorkersByIdContext.Provider value={workersById}>
            <MessageList
              sessionId={conversationId}
              messages={unifiedHydrating && combinedMessages.length === 0 ? [] : combinedMessages}
              renderItems={threadRenderItems}
              toolResults={toolResults}
              childrenMessages={harnessChildrenMessages}
              expandedTasks={expandedTasks}
              onToggleTaskExpanded={toggleTaskExpanded}
              isLoading={isLoading}
              isStreaming={isStreaming}
              streamingProvider={activeProvider}
              pendingQuestion={bannerQuestion}
              currentQuestionRequest={currentQuestionRequest}
              onAnswerQuestion={handleAnswerPendingQuestion}
              onAnswerPendingQuestion={handleAnswerPendingQuestion}
              onDismissPendingQuestion={handleDismissPendingQuestion}
              hasMore={hasMoreMessages}
              isLoadingMore={isLoadingMore}
              onLoadMore={loadMoreMessages}
              branchLineage={conversationDetails?.sessionInfo?.branched_from_session_id ? {
                parentSessionId: conversationDetails.sessionInfo.branched_from_session_id,
                atTurn: conversationDetails.sessionInfo.branched_at_turn || 0,
                branchPointMessageId: conversationDetails.branchPointMessageId,
              } : undefined}
              onNavigateToSession={(targetSessionId) => (workersById.has(targetSessionId) ? depth.drillIn(targetSessionId) : void navigate(`/c/${targetSessionId}`))}
              isSwitchingProvider={false}
              switchingToProvider={activeProvider}
              jumpToMessageId={jumpToMessageId}
              returnTo={returnTo}
              onJumpHandled={onJumpHandled}
              onJumpMissing={onJumpMissing}
              onFollowLive={onFollowLive}
              historyStart={firstEventSeq}
              newest={isCoordinator ? newest : undefined}
              covered={covered}
              settled={settled}
              sends={sends}
              onFollowing={setAtEnd}
              inlinePermissionPrompt={covered ? null : inlinePermissionPrompt}
              replies={answerable && <QuickReplyRow key={answerable} name={isCoordinator ? 'the coordinator' : AGENT_NAMES[activeProvider]} send={(reply) => actions.send(reply, { answers: answerable })} />}
              onPlanApprove={handlePlanApprove}
              onPlanReject={handlePlanReject}
              backgroundTaskStates={backgroundTaskStates}
              actionTrace={harnessActionTrace}
              hydrationPhase={harnessHydrationPhase}
            />
            </WorkersByIdContext.Provider>
          </Profiler>

          {/* Message debug overlay — activated via ?debug=messages URL param */}
          {showMessageDebug && (
            <MessageDebugOverlay
              messages={combinedMessages}
              toolResults={toolResults}
              childrenMessages={harnessChildrenMessages}
              sessionId={conversationId}
            />
          )}

          {/*
            Persistent per-span markers for pending notes. Portals into each
            annotated assistant message, so its mount point here is arbitrary —
            it only needs to render whenever the transcript does.
          */}
          {!embedded && (
            <AnnotationSpanIcons
              annotations={passageAnnotations}
              onUpdate={updateAnnotation}
              onRemove={removeAnnotation}
            />
          )}

          {/* The view lays itself over the message list and under everything else, which keeps working as usual. Placed right before the dock, whose top edge it ends at. */}
          {project && viewModule && (
            <ErrorBoundary key={`${viewControl.view} ${projectView.attempt}`} name={`View ${viewControl.view}`} fallback={null} onError={projectView.fail}>
              <WorkersByIdContext.Provider value={workersById}>
                <viewModule.default project={project} variant={viewControl.variant} shown={covered} onFail={projectView.fail} />
              </WorkersByIdContext.Provider>
            </ErrorBoundary>
          )}
          </ImageNotesContext.Provider>
          {conversationSummary?.importedAt ? (
            <div
              className="flex-shrink-0 z-10 w-full flex justify-center py-3"
              style={{ paddingBottom: 'calc(var(--lattice-composer-dock-bottom-gap) + var(--lattice-safe-area-bottom))' }}
            >
              <div className="inline-flex items-center gap-2 rounded-md bg-surface px-3 py-1.5">
                <Import size={14} className="text-fg-3" />
                <span className="text-xs text-fg-2">
                  Imported session — read-only
                </span>
              </div>
            </div>
          ) : (
            <div
              className="lattice-chat-footer flex-shrink-0 bg-bg z-10 w-full flex flex-col items-center pt-3"
              style={{ paddingBottom: embedded ? 8 : 'calc(var(--app-composer-dock-bottom-gap) + var(--app-safe-area-bottom))' }}
            >
              {/* A view covers the thread, where this is otherwise shown. */}
              {covered && inlinePermissionPrompt && <div className="w-full max-w-3xl px-4 mb-3">{inlinePermissionPrompt}</div>}
              {/* Proposed next steps from Claude */}
              {proposedNextSteps
                && proposedNextSteps.length > 0
                && isIdle && (
                <div className="w-full max-w-3xl px-4 mb-2">
                  <NextStepsPrompt
                    steps={proposedNextSteps}
                    onSelect={handleSelectNextStep}
                    onDismiss={handleDismissNextSteps}
                  />
                </div>
              )}
              {!embedded && conversationId && boxed?.jobs !== 'hidden' && <RunningJobsStrip conversationId={conversationId} hideOnDesktop={hasInsightsPanel && panelOpen} overScene={boxed?.jobs === 'folded'} onOpenJob={openJob} />}
              {/* Pending mid-turn injected messages — floating above composer */}
              <QueuedMessages key={conversationId} messages={boxed?.hides?.unsent ? harnessPendingMessages.filter((each) => each.attribution || each.unsettled) : harnessPendingMessages} peel={harnessHydrationPhase === 'ready'} />
              {/*
                "Add note" affordance for highlighted spans. Always portalled
                and fixed-position, so it adds nothing to this dock's layout.
                The pending-note count lives in the composer status bar, next
                to the model badge (renderStatusExtra below).
              */}
              {/* Side questions fork the session; Claude only until a Codex fork can be checked here. */}
              {!embedded && (
                <>
                  <AnnotationSelectionLayer onAdd={addAnnotation} onAsk={activeProvider === 'claude' ? setAskDraft : undefined} renderDockedActions={(messageId) => <SelectionMessageActions messageId={messageId} />} />
                  <SideQuestions
                    api={sideQuestionsApi}
                    draft={askDraft}
                    onDraftHandled={clearAskDraft}
                    expanded={sideChatExpanded}
                    onExpandedChange={setSideChatExpanded}
                  />
                </>
              )}
              {/* Measured by AnnotationSelectionLayer, whose touch selection bar covers the composer. */}
              <div data-composer-box="true" className="w-full max-w-3xl px-4">
                {!embedded && conversationId && <PhoneSwitcher key={conversationId} conversationId={conversationId} />}
                {/* The open question the chat has scrolled away from rises out of the composer's top edge. */}
                <ComposerDock columnRef={columnRef} held={harnessOpenDecision && boxed?.hides?.question ? null : heldCard ? { id: heldCard.asked.id, question: heldCard.asked.question, others: harnessOpenDecisions.length - 1, onJump: () => { const open = replyBox.latest.current?.openQuestion; if (open) open(); else jumpToOpenCard(); }, onDismiss: dismissOpenCard } : coveredQuestion}>
                <div ref={setAboveReply} className="contents" />
                {quoted.header}
                <Composer
                  key={conversationId}
                  ref={composerRef}
                  core={{
                    sessionId: conversationId,
                    disabled: quoted.sending,
                    onSubmit: handleSubmit,
                    isLoading: harnessConnected || isPermissionDecisionLoading,
                    // Compaction no longer locks the composer: sends made while
                    // it runs are queued and drained on completion, so a couple
                    // of minutes of compaction is not a couple of minutes of
                    // being unable to type.
                    placeholder: boxed?.placeholder ?? (embedded ? 'Ask a follow-up' : isCoordinator ? 'Send a message' : 'Reply'),
                    // Pending notes fill the outgoing message on their own, so
                    // the composer may submit empty while any are queued and
                    // not already on a send that has not resolved.
                    allowEmptySubmit: unsentAnnotationCount > 0,
                  }}
                  features={{
                    enableAttachments: supportsAttachments(activeProvider),
                    enableFileAutocomplete: true,
                  }}
                  provider={activeProvider}
                  permissionMode={conversationSummary?.permissionMode || undefined}
                  workingDirectory={conversationSummary?.workingDirectory}
                  permissionConfig={{
                    onStop: handleStop,
                    onInterrupt: forceKill,
                  }}
                  renderStatusExtra={renderComposerStatusControls}
                  renderActionsExtra={renderComposerGoalAction}
                  runtimeConfig={{
                    isSessionActive: isProviderBusy && !isCompactingAfterReply,
                    awaitingAnswer,
                    isTurnWaiting: turnWaiting,
                    // While hydrating, status is gated to 'idle' (see
                    // useHarnessSession) but processAlive derives from the
                    // partial event log — the pair reads alive+idle, which the
                    // composer renders as Ready mid-spawn. Gate liveness the
                    // same way so the composer never sees the contradiction.
                    isSessionConnected: processAlive && harnessHydrationPhase === 'ready',
                    isStopRequested,
                    isInitializing: isInitializing,
                    isCompacting,
                    hasBackgroundTasks: pendingWork !== null,
                    backgroundTaskLabel: pendingWork
                      ? PENDING_WORK_STATUS_LABEL[pendingWork]
                      : undefined,
                    sessionStartTime: harnessActiveStartTime ?? undefined,
                    onFetchFileSystem: handleFetchFileSystem,
                    onFetchCommands: handleFetchCommands,
                    sessionModel: activeProvider === 'antigravity' ? currentAntigravityModel : harnessSessionModel,
                    sessionModelFallback: harnessSessionModelFallback,
                    ...(inklingModelEntry(harnessSessionModel) ? { sessionModelLabel: inklingModelEntry(harnessSessionModel)!.label } : {}),
                    ...(activeProviderCapabilities.modelSwitching.model ? {
                      availableModels: activeProvider === 'codex'
                        ? switchableCodexModels
                        : activeProvider === 'antigravity'
                          ? switchableAntigravityModels
                          : switchableClaudeModels,
                      availableEffortsByGroup: switchableEffortsByGroup,
                      modelMenuNote: activeProvider === 'claude' ? claudeModels.note : undefined,
                      modelMenuLayout: 'rail',
                      selectedModel: pendingModel,
                      onModelChange: handleConversationModelChange,
                      onModelAndEffortChange: handleConversationModelAndEffortChange,
                    } : {}),
                    ...(activeProviderCapabilities.modelSwitching.reasoningEffort ? {
                      availableEfforts: activeProvider === 'antigravity'
                        ? switchableAntigravityEfforts
                        : activeProvider === 'codex'
                          ? switchableCodexEfforts
                          : switchableClaudeEfforts,
                      selectedEffort: activeProvider === 'antigravity'
                        ? effectiveAntigravityEffort
                        : (pendingReasoningEffort ?? savedReasoningEffort),
                      onEffortChange: handleConversationEffortChange,
                    } : {}),
                  }}
                />
                </ComposerDock>
              </div>
            </div>
          )}
        </div>

        <Profiler id="InsightsPanel" onRender={onPerfRender}>
          {embedded ? null : isCoordinator ? (
          <OutputsActionsContext.Provider value={outputsActions}>
          <ImageNotesContext.Provider value={imageNotes}>
          <CoordinatorPanel
            isOpen={panelOpen}
            onClose={closePanel}
            workers={workers}
            project={record}
            profile={profileRoster}
            coordinatorRunning={harnessStatus === 'streaming' || harnessStatus === 'initializing'}
            onOpenWorker={depth.drillIn}
            onOpenJob={openJob}
            coordinatorId={conversationId}
            sessionReferences={sessionReferences}
            decisions={harnessCurrentDecisions}
            heldReplies={harnessHeldReplies}
            repliedAt={repliedAt}
            outputs={projectOutputs}
            title={conversationSummary ? titleOf(conversationSummary) : null}
          />
          </ImageNotesContext.Provider>
          </OutputsActionsContext.Provider>
          ) : isWorkerSession ? null : (
          <InsightsPanel
            mission={mission}
            turns={turns}
            jobs={liveJobs}
            isOpen={hasInsightsPanel && panelOpen}
            onClose={closePanel}
            syncState={syncState}
            isPendingInsightsUpdate={conversationId ? pendingInsightsUpdates.has(conversationId) : false}
            sessionId={conversationId}
            canBranch={activeProviderCapabilities.branching !== 'unsupported'}
            onJumpToTurn={handleJumpToTurn}
            onOpenJob={openJob}
            onBranch={async (newSessionId, stillHere) => {
              await invalidateConversations();
              if (stillHere()) void navigate(`/c/${newSessionId}`);
            }}
          />
          )}
        </Profiler>
      </div>

      </div>
      </MessageJumpContext.Provider>
      </ToolkitBridge>
      </ExplainsProvider>
      </DecisionsProvider>
      </HintsContext.Provider>
      </ReactionsProvider>
      </SenderNamesProvider>
      </TeamColorProvider>
    </Profiler>
  );
}
