/**
 * NewSessionView — Draft composer for creating new sessions.
 *
 * Renders a quiet Start screen: a Project/Session toggle (?coordinator=1), the
 * Composer ready to type, and the work left paused under it. On send, creates
 * the conversation via API and navigates to /c/{conversationId}.
 *
 * Provider and permission mode are read from URL search params
 * (set by the sidebar "New Session" button) or fall back to defaults.
 */

import { captureNavigationOrigin } from '../../utils/navigation-origin';
import type { PastedSpan } from '@liggi/agent-ui-harness/protocol';
import React, { type JSX, useState, useCallback, useEffect } from 'react';
import { useSearchParams, useNavigate, useLocation } from 'react-router-dom';
import { Menu as MenuIcon, MoreHorizontal, PanelLeft, Search, Settings } from 'lucide-react';
import { coordinatorProviderFor } from '@/constants/coordinator-defaults';
import { Composer, type ComposerRef } from '@/web/chat/components/Composer';
import { ComposerGoalControl } from '@/web/chat/components/Composer/ComposerGoalControl';
import { api } from '../../services/api';
import { usePreferencesContext } from '../../contexts/PreferencesContext';
import { useConversations } from '../../contexts/ConversationsContext';
import type { Provider } from '@/types/unified-messages';
import type { ContentBlockParam } from '@anthropic-ai/sdk/resources/messages';
import { resolveInitialLaunchPermissionMode } from '../../utils/session-launch-permissions';
import { LatticeLogo } from '../shared/LatticeLogo';
import { canStart, FirstRun } from '../Home/FirstRun';
import { LaunchFolder } from '../Home/LaunchFolder';
import { runUndo, usePendingUndo } from '../ConversationHeader/pending-undo';
import { UndoButton } from '../ConversationHeader/UndoButton';
import { PlanUsageControl, PlanUsageMenuRow, usePlanUsageAlert } from '../ConversationHeader/PlanUsageControl';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { BackTo, SearchButton } from '../../navigation/WayAround';
import { useCommandPalette } from '../CommandPalette/CommandPalette';
import { Contained } from '../ErrorBoundary';
import { useToast } from '../Toast/Toast';
import { TooltipProvider } from '../ui/tooltip';
import { useOpenSettings, useResumePlanSignIn } from '../Settings/settings-route';
import { type SignInProvider, useProviderSignIn } from '../../hooks/useProviderSignIn';
import { useInklingStatus } from '../../hooks/useInklingStatus';
import { ProviderSignInStatus } from './ProviderSignInStatus';
import { PausedList } from './PausedList';
import { StartStrip } from '../Landscape/strips/StartStrip';
import { startKindSearch } from './start-screen';
import { reportMilestone } from '../../utils/timeline-reporter';
import { refusalReason } from '../../utils/send-refusal';
import { originOnlyMessage, type SessionOrigin } from '@/types/session-origin';
import { SessionOriginStrip } from './SessionOriginStrip';
import { sessionOriginFrom } from './session-origin-state';
import { effortsFor, launchModelRequest, pickerSelectedModel, settingsDefaultProvider, useLaunchModelOptions } from '../Composer/launch-models';

interface NewSessionViewProps {
  /** Home on a new install: always a project, over the landscape (FirstRun). */
  firstRun?: boolean;
  sidebarOpen?: boolean;
  onToggleSidebar?: () => void;
}

/** Header attention count refresh cadence; pauses while the tab is hidden. */


function createPendingLaunchId(): string {
  return `pending-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function NewSessionView({ sidebarOpen, onToggleSidebar, firstRun = false }: NewSessionViewProps): JSX.Element {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const navState: unknown = location.state;
  const { showToast } = useToast();
  const pendingUndo = usePendingUndo();
  const pendingArchive = pendingUndo?.action === 'archive' ? pendingUndo : null;
  const { serverConfig, coordinatorConfig, claudeEndpoints, isLoading: preferencesLoading } = usePreferencesContext();
  const {
    addOptimisticSession,
    addPendingLaunch,
    removePendingLaunch,
    invalidateConversations,
  } = useConversations();
  const { data: signIn, isPending: lookingForAgents } = useProviderSignIn({ live: firstRun });
  const [signingIn, setSigningIn] = useState<SignInProvider | null>(null);
  const { data: inkling } = useInklingStatus();
  const openSettings = useOpenSettings();
  useResumePlanSignIn();
  const [menuOpen, setMenuOpen] = useState(false);
  const [usageOpen, setUsageOpen] = useState(false);
  const usageAlert = usePlanUsageAlert();
  const palette = useCommandPalette();
  const workspaceId = 'main';

  const [isCreating, setIsCreating] = useState(false);
  // What a plugin started this from (`web.startSession`). Kept in state so the
  // Project/Session toggle, which rewrites the search, does not drop it.
  const locationOrigin = sessionOriginFrom(navState);
  const [origin, setOrigin] = useState<SessionOrigin | null>(locationOrigin);
  const composerRef = React.useRef<ComposerRef>(null);
  useEffect(() => {
    if (!locationOrigin) return;
    setOrigin(locationOrigin);
    // Arriving from an item, the next thing to do is say what you want, so the cursor is there.
    requestAnimationFrame(() => composerRef.current?.focusInput());
    // A new click carries a new state object; the same origin re-read is a no-op.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navState]);
  const clearOrigin = useCallback(() => {
    setOrigin(null);
    void navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: null });
  }, [navigate, location.pathname, location.search]);
  // Read provider and permission mode from URL params or fall back to defaults
  const _paramProvider = searchParams.get('provider');
  const paramMode = searchParams.get('mode');

  // "New project" (?coordinator=1) starts a coordinator on any model a new
  // session can use, on the configured model unless one is picked; the server prepends the `front` preamble when the create
  // call says so.
  const coordinator = firstRun || searchParams.get('coordinator') === '1';
  const coordinatorSettings = {
    coordinator: coordinatorConfig ?? undefined,
    server: serverConfig ?? undefined,
  };
  const searchParamProvider: Provider = _paramProvider === 'codex' ? 'codex'
    : _paramProvider === 'claude' ? 'claude'
    : _paramProvider === 'antigravity' ? 'antigravity'
    : _paramProvider === 'inkling' && !coordinator ? 'inkling'
    : coordinator ? coordinatorProviderFor(coordinatorSettings, signIn)
    : settingsDefaultProvider(serverConfig?.defaultProvider, inkling?.installed === true);
  const [provider, setProvider] = useState<Provider>(searchParamProvider);
  const [goalObjective, setGoalObjective] = useState('');
  const [selectedModel, setSelectedModel] = useState<string | null>(null);
  // A saved endpoint picked beside Claude and Codex: a Claude session on that
  // server's model. Null is Claude on the sign-in.
  const [endpointModel, setEndpointModel] = useState<string | null>(null);
  // Settings can make a saved endpoint the default; it applies once config has
  // loaded, only when the address named no provider.
  const defaultEndpointModel = !coordinator && !_paramProvider && serverConfig?.defaultProvider === 'endpoint'
    ? claudeEndpoints.find((candidate) => candidate.model === serverConfig.defaultEndpointModel)?.model ?? null
    : null;
  useEffect(() => {
    if (defaultEndpointModel) setEndpointModel(defaultEndpointModel);
  }, [defaultEndpointModel]);
  const endpoint = claudeEndpoints.find((candidate) => candidate.model === endpointModel) ?? null;
  const [selectedEffort, setSelectedEffort] = useState<string | null>(null);

  useEffect(() => {
    setProvider(searchParamProvider);
  }, [searchParamProvider]);

  // On provider switch, both model and effort selections are provider-specific,
  // so drop them back to their respective defaults.
  // A pick in the model picker sets its own model, so it skips this reset.
  const keepPickedModelRef = React.useRef(false);
  useEffect(() => {
    if (keepPickedModelRef.current) {
      keepPickedModelRef.current = false;
      return;
    }
    setSelectedModel(null);
    setSelectedEffort(null);
  }, [provider, endpointModel]);

  const launchOptions = useLaunchModelOptions({ coordinator });
  const { models: pickerModels, effortsByGroup: availableEffortsByGroup, defaults: launchDefaults } = launchOptions;

  // Reasoning-effort options depend on the selected model. If the current
  // effort choice isn't offered by the newly-selected model, reset it.
  useEffect(() => {
    if (selectedEffort === null) return;
    if (!effortsFor(provider, selectedModel, launchDefaults).includes(selectedEffort)) {
      setSelectedEffort(null);
    }
  }, [provider, selectedModel, selectedEffort, launchDefaults]);

  const pickerSelected = pickerSelectedModel({ provider, model: selectedModel, endpointModel: endpoint?.model ?? null }, launchDefaults);

  const permissionMode = resolveInitialLaunchPermissionMode({
    explicit: paramMode ?? (firstRun ? 'bypassPermissions' : undefined),
    fallback: serverConfig?.defaultPermissionMode,
    provider: searchParamProvider,
  });

  // Not the server's own cwd: on a source install that is Lattice's checkout.
  // Every session launches from the one folder set in Settings; the agents
  // find the repos under it that the work involves.
  const workingDirectory = serverConfig?.defaultWorkingDirectory?.trim() || '~';

  const _handleProviderChange = useCallback((nextProvider: Provider) => {
    setProvider(nextProvider);
    setEndpointModel(null);

    const nextSearchParams = new URLSearchParams(searchParams);
    nextSearchParams.set('provider', nextProvider);
    setSearchParams(nextSearchParams, { replace: true, state: navState });
  }, [searchParams, setSearchParams, navState]);


  // Project and Session are the same screen; the toggle flips ?coordinator=1
  // and lets the new kind pick its own default provider.
  const setStartKind = useCallback((kind: 'project' | 'session') => {
    if ((kind === 'project') === coordinator) return;
    setEndpointModel(null);
    setSearchParams(startKindSearch(searchParams, kind), { replace: true, state: navState });
  }, [coordinator, searchParams, setSearchParams, navState]);

  const handlePickModel = useCallback((model: string | null, optionId?: string) => {
    const option = pickerModels.find((candidate) => candidate.id === optionId);
    if (!option) return;
    if (option.group === 'Your endpoints') {
      if (provider !== 'claude') _handleProviderChange('claude');
      setEndpointModel(option.id);
      return;
    }
    const nextProvider: Provider = option.group === 'OpenAI' ? 'codex'
      : option.group === 'Google' ? 'antigravity'
      : option.group === 'Local' ? 'inkling'
      : 'claude';
    const providerChanged = nextProvider !== provider;
    if (providerChanged || endpoint) {
      keepPickedModelRef.current = true;
      _handleProviderChange(nextProvider);
    }
    setSelectedModel(model);
    if (providerChanged) {
      setSelectedEffort(null);
    }
  }, [pickerModels, provider, endpoint, _handleProviderChange]);

  const handlePickEffort = useCallback((effort: string | null, group?: string) => {
    if (group === 'Claude' && (provider !== 'claude' || endpoint)) {
      keepPickedModelRef.current = true;
      _handleProviderChange('claude');
      setSelectedModel(null);
      setSelectedEffort(effort);
      return;
    }
    if (group === 'OpenAI' && (provider !== 'codex' || endpoint)) {
      keepPickedModelRef.current = true;
      _handleProviderChange('codex');
      setSelectedModel(null);
      setSelectedEffort(effort);
      return;
    }
    if (group === 'Google' && (provider !== 'antigravity' || endpoint)) {
      keepPickedModelRef.current = true;
      _handleProviderChange('antigravity');
      setSelectedModel(null);
      setSelectedEffort(effort);
      return;
    }
    setSelectedEffort(effort);
  }, [provider, endpoint, _handleProviderChange]);

  const handlePickModelAndEffort = useCallback(
    (model: string | null, effort: string | null, meta: { optionId: string; group?: string }) => {
      const option = pickerModels.find((candidate) => candidate.id === meta.optionId);
      if (!option) return;
      if (option.group === 'Your endpoints') {
        if (provider !== 'claude') _handleProviderChange('claude');
        setEndpointModel(option.id);
        setSelectedEffort(null);
        return;
      }
      const nextProvider: Provider = option.group === 'OpenAI' ? 'codex'
        : option.group === 'Google' ? 'antigravity'
        : 'claude';
      if (nextProvider !== provider || endpoint) {
        keepPickedModelRef.current = true;
        _handleProviderChange(nextProvider);
      }
      setSelectedModel(model);
      setSelectedEffort(effort);
    },
    [pickerModels, provider, endpoint, _handleProviderChange],
  );

  const handleSubmit = useCallback(async (
    message: string,
    _workingDirectory?: string,
    model?: string,
    _permissionMode?: string,
    attachments?: ContentBlockParam[],
    effort?: string,
    pastes?: PastedSpan[],
  ) => {
    // A bare screenshot paste with no typed text is a valid first message —
    // /api/conv/create accepts message-or-initialContent.
    const hasAttachments = Array.isArray(attachments) && attachments.length > 0;
    // With an origin attached, sending nothing typed is a request too: the
    // server makes the first message say what was opened.
    if ((!message.trim() && !hasAttachments && !origin) || isCreating || preferencesLoading) return false;

    // Nothing to run it on yet: keep what they wrote and open the sign-in.
    if (firstRun && provider !== 'opencode' && provider !== 'inkling' && !endpoint && !canStart(signIn?.[provider])) { setSigningIn(provider); return false; }

    setIsCreating(true);

    const launch = launchModelRequest({
      provider,
      model: model ?? null,
      effort: effort ?? null,
      endpoint: endpoint?.model ?? null,
      defaults: launchDefaults,
      coordinator,
    });
    const requestProvider = launch.provider;
    const targetProvider = requestProvider;
    const requestModel = launch.model;
    // Always use the permission mode from URL params (set by sidebar controls),
    // not the Composer's internal selectedPermissionMode.
    const effectiveMode = permissionMode;
    const pendingLaunchId = createPendingLaunchId();
    let accepted = false;

    addPendingLaunch({
      tempId: pendingLaunchId,
      workingDirectory: _workingDirectory || workingDirectory,
      initialPrompt: message.trim() || hasAttachments || !origin ? message : originOnlyMessage(origin),
      // The server records 'unknown' for a Claude run on the CLI's default.
      model: requestModel ?? 'unknown',
      permissionMode: effectiveMode,
      workspace: workspaceId,
      provider: targetProvider,
    });

    try {
      const stillHere = captureNavigationOrigin('create');
      const response = await api.createConversation({
        provider: requestProvider,
        ...(requestModel ? { model: requestModel } : {}),
        message,
        workingDirectory: _workingDirectory || workingDirectory,
        permissionMode: effectiveMode,
        workspace: workspaceId,
        // Composer attachments for the first turn. The provider adapter validates
        // the concrete block types it supports and fails visibly on a mismatch.
        ...(hasAttachments ? { initialContent: attachments } : {}),
        ...(pastes && pastes.length > 0 ? { pastes } : {}),
        ...(requestProvider === 'codex' && goalObjective.trim()
          ? { goalObjective: goalObjective.trim() }
          : {}),
        ...(launch.reasoningEffort ? { reasoningEffort: launch.reasoningEffort } : {}),
        ...(coordinator ? { coordinator: true } : {}),
        ...(origin ? { origin } : {}),
      });

      accepted = true;

      // Persist last provider
      try {
        localStorage.setItem(`lattice:last-provider:${response.conversationId}`, response.provider);
      } catch { /* ignore */ }

      // Add optimistic session
      addOptimisticSession({
        conversationId: response.conversationId,
        streamingId: response.streamingId,
        workingDirectory: response.cwd,
        model: response.model,
        permissionMode: response.permissionMode || effectiveMode,
        initialPrompt: message.trim() || hasAttachments || !origin ? message : originOnlyMessage(origin),
        workspace: workspaceId,
        provider: response.provider,
      });

      if (stillHere()) {
        reportMilestone(response.conversationId, 'client.navigate_to_conversation');
        void navigate(`/c/${response.conversationId}`);
      }

      // Refresh sidebar in background
      void invalidateConversations();
    } catch (error) {
      console.error('Failed to create session:', error);
      const reason = refusalReason(error);
      alert(reason ? `Failed to create session: ${reason}` : "Lattice didn't answer, so the session may have started. Check your sessions before sending this again.");
    } finally {
      removePendingLaunch(pendingLaunchId);
      setIsCreating(false);
    }
    return accepted; // If not, the composer puts the draft back.
  }, [
    firstRun,
    signIn,
    isCreating,
    preferencesLoading,
    provider,
    endpoint,
    coordinator,
    permissionMode,
    workingDirectory,
    workspaceId,
    goalObjective,
    launchDefaults,
    origin,
    addOptimisticSession,
    addPendingLaunch,
    removePendingLaunch,
    invalidateConversations,
    navigate,
  ]);

  const renderGoalStatus = useCallback(() => {
    if (provider !== 'codex' || !goalObjective.trim()) return null;
    return (
      <ComposerGoalControl
        placement="status"
        objective={goalObjective}
        disabled={isCreating}
        onSave={setGoalObjective}
        onClear={() => setGoalObjective('')}
      />
    );
  }, [goalObjective, isCreating, provider]);

  const renderGoalAction = useCallback(() => {
    if (firstRun) return <LaunchFolder />;
    if (provider !== 'codex' || goalObjective.trim()) return null;
    return (
      <ComposerGoalControl
        placement="action"
        objective=""
        disabled={isCreating}
        onSave={setGoalObjective}
        onClear={() => setGoalObjective('')}
      />
    );
  }, [firstRun, goalObjective, isCreating, provider]);

  const phoneMenuItem = 'flex items-center gap-3 w-full px-3 py-2 rounded-sm text-sm text-fg-2 hover:text-fg hover:bg-surface-2 transition-colors cursor-pointer';

  const composer = (
    <Composer
              ref={composerRef}
              core={{
                onSubmit: handleSubmit,
                isLoading: isCreating,
                disabled: isCreating || preferencesLoading,
                placeholder: origin ? 'Add a message, or send as is' : firstRun ? 'Fix a bug, plan a feature, tidy up a repo' : coordinator ? 'What are we working on?' : 'Start a session',
                allowEmptySubmit: origin !== null,
              }}
              features={{
                enableAttachments: true,
                enableFileAutocomplete: true,
              }}
              provider={provider}
              permissionMode={permissionMode}
              workingDirectory={workingDirectory}
              renderStatusExtra={renderGoalStatus}
              renderActionsExtra={renderGoalAction}
              runtimeConfig={{
                isInitializing: isCreating,
                availableModels: pickerModels,
                modelMenuLayout: 'rail',
                modelMenuNote: launchOptions.note,
                selectedModel: pickerSelected,
                onModelChange: handlePickModel,
                onModelAndEffortChange: handlePickModelAndEffort,
                availableEffortsByGroup,
                selectedEffort,
                onEffortChange: handlePickEffort,
              }}
            />
  );

  if (firstRun) {
    return (
      <TooltipProvider>
        <FirstRun
          signIn={signIn} looking={lookingForAgents} signingIn={signingIn} composer={composer} sidebarOpen={sidebarOpen === true} onToggleSidebar={() => onToggleSidebar?.()}
          onSignIn={setSigningIn} onSignedIn={(signedIn) => { _handleProviderChange(signedIn); setSigningIn(null); }} onOpenSettings={() => openSettings('models')}
        />
      </TooltipProvider>
    );
  }

  return (
    <TooltipProvider>
      <div className={`flex-1 min-w-0 flex flex-col h-full relative overflow-hidden ${sidebarOpen ? 'hidden md:flex' : ''}`}>
      {/* Phone: the same quiet band as a conversation — sidebar, title, Search,
          and a menu holding usage and Settings. */}
      <div className="sm:hidden flex items-center gap-1 h-[52px] px-1.5 bg-bg border-b border-line flex-shrink-0">
        <button type="button" onClick={onToggleSidebar} aria-label="Open sessions sidebar" className="flex items-center justify-center w-10 h-10 ui-icon-btn touch-manipulation">
          <MenuIcon size={20} />
        </button>
        <h1 data-testid="new-session-title" className="min-w-0 flex-1 truncate text-[14.5px] font-medium leading-[1.25] text-fg">New</h1>
        {pendingArchive && (
          <UndoButton
            pending={pendingArchive}
            onUndo={() => runUndo(() => showToast({ title: 'Could not undo archive', type: 'error' }))}
            variant="icon"
          />
        )}
        <button
          type="button"
          onClick={() => palette.open()}
          aria-label="Search"
          className="flex items-center justify-center w-10 h-10 ui-icon-btn touch-manipulation"
        >
          <Search size={19} />
        </button>
        <Popover open={menuOpen} onOpenChange={(next) => { setMenuOpen(next); if (!next) setUsageOpen(false); }}>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={usageAlert ? `More, usage ${usageAlert === 'rose' ? 'used up or nearly' : 'runs out before the reset'}` : 'More'}
              className={`relative flex items-center justify-center w-10 h-10 ui-icon-btn touch-manipulation ${menuOpen ? 'text-fg bg-surface' : ''}`}
            >
              <MoreHorizontal data-usage-alert={usageAlert ?? undefined} className={`size-5 ${usageAlert === 'rose' ? 'text-rose-300' : usageAlert === 'amber' ? 'text-amber-400' : ''}`} />
            </button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            sideOffset={8}
            onOpenAutoFocus={(event) => event.preventDefault()}
            onCloseAutoFocus={(event) => event.preventDefault()}
            className="w-72 max-w-[calc(100vw-24px)] max-h-[var(--radix-popover-content-available-height)] overflow-y-auto p-1.5 bg-surface border border-line rounded-lg shadow-none z-[100]"
          >
            <div className="flex flex-col gap-px">
              <Contained name="PlanUsage"><PlanUsageMenuRow open={usageOpen} onToggle={() => setUsageOpen((v) => !v)} className={`${phoneMenuItem} py-0`} /></Contained>
              <div className="border-t border-line my-1" />
              <button
                type="button"
                onClick={() => { setMenuOpen(false); openSettings(); }}
                data-testid="new-session-settings-phone"
                className={phoneMenuItem}
              >
                <Settings size={16} />
                <span>Settings</span>
              </button>
            </div>
          </PopoverContent>
        </Popover>
      </div>

      {/* Desktop: sidebar toggle and brand on the left, usage and Settings on the right. */}
      <div className="@container/header hidden sm:flex relative justify-between items-center gap-3 h-[52px] pl-4 pr-4 bg-bg">
        <div className="flex items-center gap-2.5 shrink-0">
          {!sidebarOpen && (
            <>
              <button
                onClick={onToggleSidebar}
                aria-label="Open sessions sidebar"
                className="p-1.5 ui-icon-btn"
              >
                <PanelLeft size={18} />
              </button>
              <span className="hidden items-center gap-2 @min-[1040px]/header:flex" aria-label="Lattice">
                <LatticeLogo size={24} interactive={true} colorScheme="gradient" />
                <span className="wordmark text-[15px] text-white">lattice</span>
              </span>
              <SearchButton />
            </>
          )}
        </div>

        <div className="flex items-center gap-2 min-w-0">
          <BackTo />
          {/* Archiving the last open session lands here, so its Undo does too. */}
          {pendingArchive && (
            <UndoButton
              pending={pendingArchive}
              onUndo={() => runUndo(() => showToast({ title: 'Could not undo archive', type: 'error' }))}
              variant="icon"
            />
          )}
          <Contained name="PlanUsage"><PlanUsageControl /></Contained>
          {/* The open sidebar has Settings at its foot; the gear stands in only while it is closed. */}
          {!sidebarOpen && (
            <button
              type="button"
              onClick={() => openSettings()}
              aria-label="Settings"
              data-testid="new-session-settings"
              className="p-1.5 ui-icon-btn"
            >
              <Settings size={18} />
            </button>
          )}
        </div>
      </div>

      {/* A quiet start: Project or Session, the composer, a view of the village
          or the camp, and what was left paused. On a phone the composer sits at
          the bottom, in thumb reach, and Paused scrolls above it; on desktop
          they all stack, centred. */}
      <div className="flex-1 min-h-0 flex justify-center md:overflow-y-auto">
        <div className="flex w-full max-w-[640px] min-h-0 flex-col px-4 pt-4 md:self-start md:pt-[18vh] md:pb-10">
          <div className="mb-3 flex shrink-0 justify-center">
            <div className="flex gap-0.5 rounded-lg border border-line p-0.5" role="radiogroup" aria-label="Start a project or a session">
              {(['project', 'session'] as const).map((kind) => {
                const on = (kind === 'project') === coordinator;
                return (
                  <button
                    key={kind}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    data-testid={`start-${kind}`}
                    onClick={() => setStartKind(kind)}
                    className={`h-10 md:h-7 rounded-md px-4 md:px-3 text-[13px] touch-manipulation transition-colors ${on ? 'bg-surface-2 text-fg' : 'text-fg-3 hover:text-fg-2'}`}
                  >
                    {kind === 'project' ? 'Project' : 'Session'}
                  </button>
                );
              })}
            </div>
          </div>
          {!endpoint && provider !== 'inkling' && (
            <div className="mb-3 flex shrink-0 justify-center empty:hidden">
              <ProviderSignInStatus
                status={signIn}
                provider={provider === 'codex' || provider === 'antigravity' ? provider : 'claude'}
                onOpenProviders={() => openSettings('models')}
              />
            </div>
          )}
          <div
            data-testid="new-session-composer"
            className="order-last shrink-0 pt-2 pb-[max(12px,env(safe-area-inset-bottom))] md:order-none md:p-0"
          >
          {origin && <SessionOriginStrip origin={origin} onClear={clearOrigin} disabled={isCreating} />}
          <div className="rounded-[10px] shadow-[0_16px_60px_rgba(0,0,0,0.35)]">
            {composer}
          </div>
          </div>
          <StartStrip kind={coordinator ? 'project' : 'session'} />
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain md:flex-none md:overflow-visible">
            <PausedList kind={coordinator ? 'project' : 'session'} />
          </div>
        </div>
      </div>
      </div>
    </TooltipProvider>
  );
}
