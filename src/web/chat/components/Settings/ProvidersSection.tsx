/* oxlint-disable react-doctor/no-cascading-set-state, react-doctor/no-giant-component, react-doctor/prefer-useReducer, react-doctor/no-render-in-render, react-doctor/no-effect-event-handler */
import React, { type JSX, lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, ExternalLink, Loader2, LogIn } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { parseJson } from '../../../../utils/json.js';
import { INSTALL_DOCS, PROVIDER_SIGN_IN_QUERY_KEY, type ProviderSignIn } from '../../hooks/useProviderSignIn';
import { useCodexLogin } from '../../hooks/useCodexLogin';
import { api } from '../../services/api';
import type { LoginAttemptState } from './ClaudeLoginTerminal';
import { SecretKeyRow } from './SecretKeyRow';
import { useInklingStatus } from '../../hooks/useInklingStatus';
import { ModelMark } from '../Composer/ModelMark';
import { BTN, ErrorText, INPUT, MoreMenu, Segmented, SettingsGroup, SettingsRow, StatusLine, type StatusTone } from './settings-ui';

/** Fetched when sign-in opens: it brings a terminal emulator with it. */
const ClaudeLoginTerminal = lazy(() => import('./ClaudeLoginTerminal').then((module) => ({ default: module.ClaudeLoginTerminal })));

/** What `GET /api/provider-auth/antigravity/status` answers. */
interface GoogleStatus {
  signIn: ProviderSignIn;
  installed: boolean;
  billing: 'plan' | 'cloud';
  googleCloudProject: string | null;
  plan: { state: 'ok'; limits: Array<{ group: string; window: string; percentUsed: number }> } | { state: 'unavailable'; reason: string } | null;
}

type ClaudeStatusResponse =
  | { available: false; installed: boolean; error: string }
  | { available: true; installed: true; exitCode: number | null; signal: string | null; status: unknown };

type CodexPlanInfo =
  | { state: 'ok'; email: string | null; planType: string | null; limits: Array<{ window: 'week' | '5h' | 'other'; percentUsed: number }> }
  | { state: 'unavailable'; reason: string };

type CodexStatusResponse = { available: boolean; installed: boolean; loggedIn: boolean; detail: string; plan?: CodexPlanInfo | null };

/**
 * In place of Connect when the CLI is not on the server's PATH: there is
 * nothing to sign in to until it is installed, and "spawn codex ENOENT" told
 * a newcomer none of that.
 */
function InstallActions({ provider, onCheckAgain }: { provider: keyof typeof INSTALL_DOCS; onCheckAgain: () => void }): JSX.Element {
  return (
    <>
      <a
        href={INSTALL_DOCS[provider]}
        target="_blank"
        rel="noreferrer"
        data-testid={`provider-install-${provider}`}
        className={`${BTN} !no-underline`}
      >
        <ExternalLink size={14} />
        <span>How to install</span>
      </a>
      <button
        type="button"
        onClick={onCheckAgain}
        className={BTN}
      >
        Check again
      </button>
    </>
  );
}

function safeJsonParse(text: string): unknown | null {
  try {
    return parseJson(text) as unknown;
  } catch {
    return null;
  }
}

async function fetchJson<T>(url: string, options?: RequestInit): Promise<T> {
  const headers = new Headers(options?.headers);
  if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');

  const response = await fetch(url, {
    ...options,
    headers,
  });

  const text = await response.text();
  const data = text ? safeJsonParse(text) : null;

  if (!response.ok) {
    const message = (data && typeof data === 'object' && data !== null && 'error' in data && typeof (data as { error?: unknown }).error === 'string')
      ? (data as { error: string }).error
      : `HTTP ${response.status}`;
    throw new Error(message);
  }

  return data as T;
}

/** Settings → Models: Claude, OpenAI, Google and Local, each with how it signs in and bills. */
export function ProvidersSection(): JSX.Element {
  const [claudeStatus, setClaudeStatus] = useState<ClaudeStatusResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Claude sign-in runs in a terminal the daemon owns; this only says whether
  // that panel is open and what the last attempt came to.
  const [claudeSignInOpen, setClaudeSignInOpen] = useState(false);
  const [claudeLoginSuccess, setClaudeLoginSuccess] = useState(false);
  const [claudeError, setClaudeError] = useState<string | null>(null);

  // How Claude conversations are billed, and whether a key is saved for it.
  const [claudeAuthMode, setClaudeAuthMode] = useState<'cli' | 'api-key'>('cli');
  const [anthropicKeyConfigured, setAnthropicKeyConfigured] = useState(false);
  const [billingError, setBillingError] = useState<string | null>(null);
  const [claudeKeyOpen, setClaudeKeyOpen] = useState(false);
  const [openaiKeyConfigured, setOpenaiKeyConfigured] = useState(false);
  const [openaiKeyOpen, setOpenaiKeyOpen] = useState(false);
  const [geminiKeyConfigured, setGeminiKeyConfigured] = useState(false);
  const [geminiKeyOpen, setGeminiKeyOpen] = useState(false);
  const [google, setGoogle] = useState<GoogleStatus | null>(null);
  const [googleBilling, setGoogleBilling] = useState<'plan' | 'cloud'>('plan');
  const [googleProject, setGoogleProject] = useState('');
  const [googleChecking, setGoogleChecking] = useState(false);
  const [googleError, setGoogleError] = useState<string | null>(null);
  const { data: inkling, refetch: refetchInkling } = useInklingStatus();

  const [codexStatus, setCodexStatus] = useState<CodexStatusResponse | null>(null);
  const [codexLoginSuccess, setCodexLoginSuccess] = useState(false);

  const queryClient = useQueryClient();
  const refreshStatuses = useCallback(async () => {
    setError(null);
    void queryClient.invalidateQueries({ queryKey: PROVIDER_SIGN_IN_QUERY_KEY });
    const [claudeResult, codexResult, googleResult] = await Promise.allSettled([
      fetchJson<ClaudeStatusResponse>('/api/provider-auth/claude/status'),
      fetchJson<CodexStatusResponse>('/api/provider-auth/codex/status'),
      fetchJson<GoogleStatus>('/api/provider-auth/antigravity/status'),
    ]);
    if (claudeResult.status === 'fulfilled') setClaudeStatus(claudeResult.value);
    if (codexResult.status === 'fulfilled') setCodexStatus(codexResult.value);
    if (googleResult.status === 'fulfilled') {
      setGoogle(googleResult.value);
      setGoogleBilling(googleResult.value.billing);
      setGoogleProject(googleResult.value.googleCloudProject ?? '');
    }
    const failure = [claudeResult, codexResult].find((r): r is PromiseRejectedResult => r.status === 'rejected');
    if (failure) {
      setError(failure.reason instanceof Error ? failure.reason.message : 'Failed to load auth status');
    }
  }, [queryClient]);

  useEffect(() => {
    void refreshStatuses();
  }, [refreshStatuses]);

  const claudeLoggedIn = useMemo(() => {
    if (!claudeStatus || !claudeStatus.available) return false;
    if (!claudeStatus.status || typeof claudeStatus.status !== 'object') return false;
    const status = claudeStatus.status as { loggedIn?: unknown };
    return status.loggedIn === true;
  }, [claudeStatus]);

  const claudeAuthMethod = useMemo(() => {
    if (!claudeStatus || !claudeStatus.available) return null;
    if (!claudeStatus.status || typeof claudeStatus.status !== 'object') return null;
    const status = claudeStatus.status as { authMethod?: unknown };
    return typeof status.authMethod === 'string' ? status.authMethod : null;
  }, [claudeStatus]);

  const claudeSubscription = useMemo(() => {
    if (!claudeStatus || !claudeStatus.available) return null;
    if (!claudeStatus.status || typeof claudeStatus.status !== 'object') return null;
    const status = claudeStatus.status as { subscriptionType?: unknown };
    return typeof status.subscriptionType === 'string' && status.subscriptionType ? status.subscriptionType : null;
  }, [claudeStatus]);

  useEffect(() => {
    api.getConfig().then((config) => {
      setClaudeAuthMode(config.server?.claudeAuthMode === 'api-key' ? 'api-key' : 'cli');
      setAnthropicKeyConfigured(config.anthropic?.apiKeyConfigured === true);
      setOpenaiKeyConfigured(config.openai?.apiKeyConfigured === true);
      setGeminiKeyConfigured(config.gemini?.apiKeyConfigured === true);
    }).catch((err) => {
      setBillingError(err instanceof Error ? err.message : 'Could not read the billing setting');
    });
  }, []);

  const openClaudeSignIn = useCallback(() => {
    setClaudeError(null);
    setClaudeLoginSuccess(false);
    setClaudeSignInOpen(true);
  }, []);

  const onClaudeSignInFinished = useCallback((state: Exclude<LoginAttemptState, { phase: 'running' }>) => {
    setClaudeSignInOpen(false);
    if (state.phase === 'succeeded') {
      setClaudeLoginSuccess(true);
    } else if (state.phase === 'failed') {
      setClaudeError(state.reason);
    }
    void refreshStatuses();
  }, [refreshStatuses]);

  const onClaudeSignInCancelled = useCallback(() => {
    setClaudeSignInOpen(false);
    void refreshStatuses();
  }, [refreshStatuses]);

  const saveClaudeBilling = useCallback(async (update: { mode?: 'cli' | 'api-key'; apiKey?: string | null }) => {
    setBillingError(null);
    // The radio moves at once; the response confirms it or an error puts it back.
    const previousMode = claudeAuthMode;
    if (update.mode) setClaudeAuthMode(update.mode);
    try {
      const config = await api.updateConfig({
        ...(update.mode ? { server: { claudeAuthMode: update.mode } } : {}),
        ...(update.apiKey !== undefined ? { anthropic: { apiKey: update.apiKey } } : {}),
      });
      setClaudeAuthMode(config.server?.claudeAuthMode === 'api-key' ? 'api-key' : 'cli');
      setAnthropicKeyConfigured(config.anthropic?.apiKeyConfigured === true);
    } catch (err) {
      if (update.mode) setClaudeAuthMode(previousMode);
      setBillingError(err instanceof Error ? err.message : 'Could not save the billing setting');
      throw err;
    }
  }, [claudeAuthMode]);

  const saveOpenAIKey = useCallback(async (apiKey: string | null) => {
    const config = await api.updateConfig({ openai: { apiKey } });
    setOpenaiKeyConfigured(config.openai?.apiKeyConfigured === true);
  }, []);

  const saveGeminiKey = useCallback(async (apiKey: string | null) => {
    const config = await api.updateConfig({ gemini: { apiKey } });
    setGeminiKeyConfigured(config.gemini?.apiKeyConfigured === true);
  }, []);

  // A Google Cloud project bills agy per token; clearing it goes back to agy's own plan sign-in.
  const saveGoogleProject = useCallback(async (project: string) => {
    setGoogleError(null);
    try {
      await api.updateConfig({ antigravity: { googleCloudProject: project.trim() } });
      setGoogle(await fetchJson<GoogleStatus>('/api/provider-auth/antigravity/status'));
    } catch (err) {
      setGoogleError(err instanceof Error ? err.message : 'Could not save the Google Cloud project');
    }
  }, []);

  // Lattice can't sign agy in, and keeps its last answer for ten minutes, so this asks agy again.
  const checkGoogle = useCallback(async () => {
    setGoogleError(null);
    setGoogleChecking(true);
    try {
      setGoogle(await fetchJson<GoogleStatus>('/api/provider-auth/antigravity/check', { method: 'POST', body: JSON.stringify({}) }));
      void queryClient.invalidateQueries({ queryKey: PROVIDER_SIGN_IN_QUERY_KEY });
    } catch (err) {
      setGoogleError(err instanceof Error ? err.message : 'Could not check Antigravity');
    } finally {
      setGoogleChecking(false);
    }
  }, [queryClient]);

  const claudeLogout = useCallback(async () => {
    setClaudeError(null);
    try {
      await fetchJson('/api/provider-auth/claude/logout', { method: 'POST', body: JSON.stringify({}) });
      void refreshStatuses();
    } catch (err) {
      setClaudeError(err instanceof Error ? err.message : 'Failed to logout');
    }
  }, [refreshStatuses]);

  const onCodexSettled = useCallback((signedIn: boolean) => {
    setCodexLoginSuccess(signedIn);
    void refreshStatuses();
  }, [refreshStatuses]);
  const { login: codexLogin, starting: codexStarting, error: codexLoginError, start: beginCodexLogin, cancel: cancelCodexLogin } = useCodexLogin(onCodexSettled);
  const startCodexLogin = useCallback(async () => {
    setCodexLoginSuccess(false);
    await beginCodexLogin();
  }, [beginCodexLogin]);

  const codexLogout = useCallback(async () => {
    setError(null);
    try {
      await fetchJson('/api/provider-auth/codex/logout', { method: 'POST', body: JSON.stringify({}) });
      setCodexLoginSuccess(false);
      void refreshStatuses();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to logout');
    }
  }, [refreshStatuses]);

  const codexConnecting = !!codexLogin;

  const claudeLine: Status = !claudeStatus
    ? { tone: 'checking', text: 'Checking…' }
    : claudeStatus.available === false
      ? { tone: 'warn', text: claudeStatus.installed ? `Unavailable: ${claudeStatus.error}` : 'Claude Code not installed' }
      : claudeLoggedIn
        ? { tone: 'ok', text: claudeAuthMode === 'api-key' && anthropicKeyConfigured ? 'API key' : claudeSignedInText(claudeAuthMethod, claudeSubscription) }
        : { tone: 'off', text: 'Not signed in' };

  const codexLine: Status = !codexStatus
    ? { tone: 'checking', text: 'Checking…' }
    : codexStatus.available === false
      ? { tone: 'warn', text: codexStatus.installed ? `Unavailable: ${codexStatus.detail}` : 'Codex not installed' }
      : codexStatus.loggedIn
        ? { tone: 'ok', text: codexSignedInText(codexStatus.detail, codexStatus.plan) }
        : { tone: 'off', text: 'Not signed in' };

  const claudeActions = claudeSignInOpen ? null : claudeStatus?.available === false && !claudeStatus.installed ? (
    <InstallActions provider="claude" onCheckAgain={() => void refreshStatuses()} />
  ) : claudeLoggedIn ? (
    <MoreMenu
      label="More Claude actions"
      testId="claude-more"
      items={[
        { label: 'Sign in again', onSelect: openClaudeSignIn, testId: 'claude-sign-in-again' },
        { label: anthropicKeyConfigured ? 'Change API key' : 'Add API key', onSelect: () => setClaudeKeyOpen(true), testId: 'claude-api-key' },
        ...(anthropicKeyConfigured ? [{ label: 'Remove API key', destructive: true, onSelect: () => void saveClaudeBilling({ apiKey: null }).catch(() => {}) }] : []),
        { label: 'Sign out', destructive: true, onSelect: () => void claudeLogout() },
      ]}
    />
  ) : (
    <button onClick={openClaudeSignIn} disabled={!claudeStatus} className={BTN} data-testid="claude-connect">
      <LogIn size={14} />
      <span>Sign in</span>
    </button>
  );

  const codexActions = (
    <>
      {codexStatus?.available === false && !codexStatus.installed ? (
        <InstallActions provider="codex" onCheckAgain={() => void refreshStatuses()} />
      ) : codexStatus?.loggedIn ? (
        <MoreMenu label="More OpenAI actions" testId="codex-more" items={[
          { label: 'Sign in again', disabled: codexConnecting || codexStarting, onSelect: () => void startCodexLogin() },
          { label: openaiKeyConfigured ? 'Change API key' : 'Add API key', onSelect: () => setOpenaiKeyOpen(true), testId: 'openai-api-key' },
          ...(openaiKeyConfigured ? [{ label: 'Remove API key', destructive: true, onSelect: () => void saveOpenAIKey(null).catch((err: unknown) => setError(err instanceof Error ? err.message : String(err))) }] : []),
          { label: 'Sign out', destructive: true, disabled: codexConnecting, onSelect: () => void codexLogout() },
        ]} />
      ) : (
        <button onClick={() => void startCodexLogin()} disabled={codexConnecting || codexStarting} className={BTN}>
          {codexStarting || codexConnecting ? <Loader2 size={14} className="animate-spin" /> : <LogIn size={14} />}
          <span>{codexConnecting ? 'Waiting…' : 'Sign in'}</span>
        </button>
      )}
      {codexConnecting && <button onClick={cancelCodexLogin} className={BTN}>Cancel</button>}
    </>
  );

  const googleLine: Status = !google
    ? { tone: 'checking', text: 'Checking…' }
    : !google.installed
      ? { tone: 'warn', text: 'Antigravity CLI not installed' }
      : google.billing === 'cloud'
        ? { tone: 'ok', text: `Cloud project ${google.googleCloudProject}` }
        : google.plan === null
          ? { tone: 'checking', text: 'Checking the Gemini plan' }
          : google.plan.state === 'ok'
            ? { tone: 'ok', text: geminiPlanText(google.plan.limits) }
            : google.signIn === 'signed-out'
              ? { tone: 'off', text: 'Not signed in. Run agy in a terminal to sign in, then check again' }
              : { tone: 'warn', text: `Couldn't read the Gemini plan: ${google.plan.reason}` };

  const localLine: Status = !inkling
    ? { tone: 'checking', text: 'Checking…' }
    : !inkling.installed
      ? { tone: 'off', text: 'Inkling not installed' }
      : inkling.serverReachable
        ? { tone: 'ok', text: `Running on ${inkling.baseUrl.replace(/^https?:\/\//, '')}` }
        : { tone: 'warn', text: `Server offline at ${inkling.baseUrl.replace(/^https?:\/\//, '')}` };

  const showClaudeKey = !claudeSignInOpen && (claudeAuthMode === 'api-key' || claudeKeyOpen);

  return (
    <>
      <SettingsGroup title="Providers" testId="settings-providers">
        <SettingsRow
          label="Claude"
          icon={<ModelMark kind="claude" size={16} />}
          description={<StatusLine {...claudeLine} testId="claude-status" />}
          stackOnPhone={!claudeLoggedIn || claudeSignInOpen}
          control={claudeActions}
          testId="provider-claude"
        >
          {!claudeSignInOpen && claudeStatus?.available !== false && (
            <SubRow label="Billing">
              <Segmented
                label="How Claude sessions are billed"
                value={claudeAuthMode}
                options={[['cli', 'Claude plan'], ['api-key', 'API key']] as const}
                onChange={(mode) => void saveClaudeBilling({ mode }).catch(() => {})}
              />
            </SubRow>
          )}
          {showClaudeKey && (
            <SecretKeyRow
              key={claudeKeyOpen ? 'editing' : 'shown'}
              id="claude-anthropic-key"
              variant="inline"
              label="Anthropic API"
              placeholder="sk-ant-..."
              configured={anthropicKeyConfigured}
              hideControls={claudeLoggedIn && anthropicKeyConfigured}
              startEditing={claudeKeyOpen}
              onClose={() => setClaudeKeyOpen(false)}
              onSave={async (value) => { await saveClaudeBilling({ apiKey: value }); setClaudeKeyOpen(false); }}
            />
          )}
          {claudeAuthMode === 'api-key' && !anthropicKeyConfigured && !claudeSignInOpen && (
            <StatusLine tone="warn" text="No key saved yet, so sessions still use the Claude plan" />
          )}
          {billingError && <ErrorText>{billingError}</ErrorText>}
          {claudeError && <p className="text-[12.5px] text-rose-300" data-testid="claude-error">{claudeError}</p>}
          {claudeLoginSuccess && (
            <p className="flex items-center gap-1.5 text-[12.5px] text-emerald-400" data-testid="claude-signed-in">
              <CheckCircle2 size={13} />
              Signed in
            </p>
          )}
          {claudeSignInOpen && (
            <Suspense fallback={null}>
              <ClaudeLoginTerminal onFinished={onClaudeSignInFinished} onCancelled={onClaudeSignInCancelled} />
            </Suspense>
          )}
        </SettingsRow>

        <SettingsRow
          label="OpenAI"
          icon={<ModelMark kind="openai" size={16} />}
          stackOnPhone={!codexStatus?.loggedIn || codexConnecting}
          description={<StatusLine {...codexLine} testId="openai-status" />}
          control={codexActions}
          testId="provider-codex"
        >
          {(openaiKeyOpen || openaiKeyConfigured) && (
            <SecretKeyRow
              key={openaiKeyOpen ? 'editing' : 'shown'}
              id="openai-key"
              variant="inline"
              label="OpenAI API"
              placeholder="sk-..."
              configured={openaiKeyConfigured}
              hideControls={codexStatus?.loggedIn === true}
              startEditing={openaiKeyOpen}
              onClose={() => setOpenaiKeyOpen(false)}
              onSave={async (value) => { await saveOpenAIKey(value); setOpenaiKeyOpen(false); }}
            />
          )}
          {codexLoginError && <ErrorText>{codexLoginError}</ErrorText>}
          {codexLoginSuccess && (
            <p className="flex items-center gap-1.5 text-[12.5px] text-emerald-400">
              <CheckCircle2 size={13} />
              Signed in
            </p>
          )}
          {codexLogin && (
            <div className="space-y-3 rounded-lg border border-line bg-bg/40 px-4 py-3.5">
              <div className="space-y-1.5">
                <p className="text-[12.5px] text-fg-2">1. Open the sign-in page and log in to ChatGPT</p>
                <a
                  href={codexLogin.verificationUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-[13px] text-accent hover:underline break-all"
                >
                  <ExternalLink size={12} className="shrink-0" />
                  <span>{codexLogin.verificationUrl}</span>
                </a>
              </div>
              <div className="space-y-1.5">
                <p className="text-[12.5px] text-fg-2">2. Enter this one-time code when asked. It expires in 15 minutes</p>
                <div className="flex flex-wrap items-center gap-3">
                  <code className="select-all rounded-md border border-line-2 bg-bg px-3 py-1.5 font-mono text-lg tracking-[0.2em] text-fg">
                    {codexLogin.userCode}
                  </code>
                  <span className="flex items-center gap-1.5 text-[12.5px] text-fg-3">
                    <Loader2 size={12} className="animate-spin" />
                    Waiting for sign-in
                  </span>
                </div>
              </div>
            </div>
          )}
        </SettingsRow>

        <SettingsRow
          label="Google"
          icon={<ModelMark kind="antigravity" size={16} />}
          description={<StatusLine {...googleLine} testId="google-status" />}
          stackOnPhone={!!google && !google.installed}
          control={(
            <>
              {google && !google.installed && <InstallActions provider="antigravity" onCheckAgain={() => void refreshStatuses()} />}
              {google?.installed && google.plan?.state === 'unavailable' && (
                <button type="button" onClick={() => void checkGoogle()} disabled={googleChecking} className={BTN}>{googleChecking ? 'Checking…' : 'Check again'}</button>
              )}
              <MoreMenu label="More Google actions" testId="google-more" items={[
                { label: geminiKeyConfigured ? 'Change API key' : 'Add API key', onSelect: () => setGeminiKeyOpen(true), testId: 'gemini-api-key' },
                ...(geminiKeyConfigured ? [{ label: 'Remove API key', destructive: true, onSelect: () => void saveGeminiKey(null).catch((err: unknown) => setGoogleError(err instanceof Error ? err.message : String(err))) }] : []),
              ]} />
            </>
          )}
          testId="provider-google"
        >
          {google?.installed && (
            <SubRow label="Billing">
              <Segmented
                label="How Google sessions are billed"
                value={googleBilling}
                options={[['plan', 'Gemini plan'], ['cloud', 'Cloud project']] as const}
                onChange={(mode) => {
                  setGoogleBilling(mode);
                  if (mode === 'plan' && google.googleCloudProject) void saveGoogleProject('');
                }}
              />
            </SubRow>
          )}
          {google?.installed && googleBilling === 'cloud' && (
            <SubRow label="Google Cloud project" htmlFor="settings-google-project">
              <input
                id="settings-google-project"
                data-testid="settings-google-project"
                value={googleProject}
                onChange={(e) => setGoogleProject(e.target.value)}
                onBlur={() => { if (googleProject.trim() !== (google.googleCloudProject ?? '')) void saveGoogleProject(googleProject); }}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLInputElement).blur(); } }}
                placeholder="my-project-id"
                spellCheck={false}
                autoCapitalize="off"
                className={`${INPUT} w-[220px] max-sm:w-full`}
              />
            </SubRow>
          )}
          {(geminiKeyOpen || geminiKeyConfigured) && (
            <SecretKeyRow
              key={geminiKeyOpen ? 'editing' : 'shown'}
              id="gemini-key"
              variant="inline"
              label="Gemini API"
              placeholder="Google AI key"
              configured={geminiKeyConfigured}
              hideControls
              startEditing={geminiKeyOpen}
              onClose={() => setGeminiKeyOpen(false)}
              onSave={async (value) => { await saveGeminiKey(value); setGeminiKeyOpen(false); }}
            />
          )}
          {googleError && <ErrorText>{googleError}</ErrorText>}
        </SettingsRow>

        <SettingsRow
          label="Local"
          icon={<ModelMark kind="inkling" size={16} />}
          description={<StatusLine {...localLine} testId="local-status" />}
          control={inkling && !inkling.serverReachable ? (
            <button type="button" onClick={() => void refetchInkling()} className={BTN}>Check again</button>
          ) : undefined}
          testId="provider-local"
        />
      </SettingsGroup>

      {error && <div className="pt-4"><ErrorText>{error}</ErrorText></div>}
    </>
  );
}

/** A setting that belongs to the provider above it, on the provider's text rail: its name left, its control right. */
function SubRow({ label, htmlFor, children }: { label: string; htmlFor?: string; children: React.ReactNode }): JSX.Element {
  const Label = htmlFor ? 'label' : 'span';
  return (
    <div className="flex min-h-8 flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <Label htmlFor={htmlFor} className="text-[13px] text-fg-2">{label}</Label>
      {children}
    </div>
  );
}

/** "Gemini plan, 12% of this week used" from agy's weekly Gemini limit, or the plain plan name. */
function geminiPlanText(limits: Array<{ group: string; window: string; percentUsed: number }>): string {
  const weekly = limits.find((limit) => limit.window === 'week' && /gemini/i.test(limit.group)) ?? limits.find((limit) => limit.window === 'week');
  return weekly ? `Gemini plan, ${weekly.percentUsed}% of this week used` : 'Gemini plan';
}

type Status = { tone: StatusTone; text: string };

/** "claude.ai" + "max" → "Claude Max plan". */
function claudeSignedInText(authMethod: string | null, subscription: string | null): string {
  if (authMethod !== 'claude.ai') return authMethod ? `Signed in (${authMethod})` : 'Signed in';
  return subscription ? `Claude ${subscription.charAt(0).toUpperCase()}${subscription.slice(1)} plan` : 'Claude plan';
}

/** Rewords `codex login status` ("Logged in using ChatGPT") to match Claude's line. */
function codexSignedInText(detail: string, plan?: CodexPlanInfo | null): string {
  if (plan?.state === 'ok') {
    const weekly = plan.limits.find((limit) => limit.window === 'week') ?? plan.limits[0];
    const base = plan.email ? `ChatGPT plan (${plan.email})` : 'ChatGPT plan';
    return weekly ? `${base}, ${weekly.percentUsed}% of this week used` : base;
  }
  if (/chatgpt/i.test(detail)) return 'ChatGPT plan';
  if (/api key/i.test(detail)) return 'API key';
  return detail || 'Signed in';
}
