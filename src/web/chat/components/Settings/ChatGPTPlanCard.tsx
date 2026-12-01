import { type JSX, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, ExternalLink, Loader2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@liggi/agent-ui-toolkit';
import { parseJson } from '../../../../utils/json.js';
import { BTN, BTN_PRIMARY, EDIT_BAND, ErrorText, INPUT, type MenuItem, MoreMenu, OpenAIGlyph, SELECT, SettingsGroup, SettingsRow, StatusLine, type StatusTone } from './settings-ui';

interface PlanStatus {
  active: string | null;
  accounts: Array<{ id: string; label: string; connected: boolean; planEnabled: boolean; paused: string | null; verifiedModel: string | null; welcomed: boolean }>;
  routing: { provider: 'anthropic-api' | 'chatgpt-plan'; model?: string };
  usage: { calls: number; inputTokens: number; outputTokens: number };
  pendingLogin: PendingLogin | null;
}
interface PendingLogin { id: string; launchPath: string; expiresAt: number }
interface ModelChoice { slug: string; display_name: string }

const ACTION = BTN_PRIMARY;

const SIGN_IN_ERRORS: Record<string, string> = {
  login_expired: 'This sign-in has expired. Start again with Continue with ChatGPT.',
  invalid_callback_address: 'That is not the sign-in address. Copy the whole address of the page that failed to load, starting with 127.0.0.1.',
  invalid_oauth_state: 'That address is from a different sign-in. Copy it from the most recent attempt.',
  authorization_declined: 'Sign-in was declined on ChatGPT, so nothing was connected.',
  invalid_grant: 'ChatGPT did not accept that sign-in. It may have expired, so start again.',
};
const signInError = (code?: string) => SIGN_IN_ERRORS[code ?? ''] ?? `Sign-in did not complete (${code ?? 'unknown error'}).`;

const withMonoAddress = (text: string) => text.split('127.0.0.1').flatMap((part, index) => index === 0 ? [part] : [<span key={index} className="font-mono">127.0.0.1</span>, part]);

const SIGN_IN_KEY = 'lattice.chatgptPlanSignIn';
const rememberSignIn = (expiresAt?: number) => { try { if (expiresAt) localStorage.setItem(SIGN_IN_KEY, String(expiresAt)); else localStorage.removeItem(SIGN_IN_KEY); } catch { /* storage unavailable */ } };
/** True while a sign-in started from another device may still be waiting for its pasted address, so Settings reopens after the page reloads. */
export function planSignInWaiting(): boolean {
  try { return Number(localStorage.getItem(SIGN_IN_KEY)) > Date.now(); } catch { return false; }
}
const looksLikeCallback = (text: string) => /\/auth\/callback\?/.test(text) && /[?&]state=/.test(text);

async function requestPlan<Value>(endpoint: string, body?: unknown, method = body === undefined ? 'GET' : 'POST'): Promise<Value> {
  const response = await fetch(`/api/chatgpt-plan/${endpoint}`, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
  const result = parseJson(await response.text()) as Value & { error?: string; code?: string };
  if (!response.ok) throw new Error(result.code === 'subscription_sharing_usage_limit_exceeded' ? 'Usage limit reached. Manage usage in ChatGPT, then resume requests here.'
    : endpoint.startsWith('login/') && result.code ? signInError(result.code) : result.error ?? 'Could not complete the ChatGPT plan action.');
  return result;
}

function PlanGroup({ children }: { children: ReactNode }): JSX.Element {
  return <SettingsGroup title="ChatGPT plan" testId="chatgpt-plan">{children}</SettingsGroup>;
}

/** Inside another card: the plan's rows on that card's dividers. */
function EmbeddedRows({ children }: { children: ReactNode }): JSX.Element {
  return <div className="divide-y divide-line" data-testid="chatgpt-plan">{children}</div>;
}

/** Settings → Background: signing in to a ChatGPT plan and choosing the model background calls use on it. */
export function ChatGPTPlanCard({ onChanged, embedded = false }: { onChanged?: () => void; embedded?: boolean }): JSX.Element {
  const [status, setStatus] = useState<PlanStatus | null>(null);
  const [models, setModels] = useState<ModelChoice[]>([]);
  const [model, setModel] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState<PendingLogin | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const [pasted, setPasted] = useState('');
  const localBrowser = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
  const pasting = !!attempt && !localBrowser;
  const active = status?.accounts.find((account) => account.id === status.active);
  const usingPlan = status?.routing.provider === 'chatgpt-plan';

  const refresh = useCallback(async () => {
    const result = await requestPlan<PlanStatus>('status');
    setStatus(result);
    if (!result.pendingLogin) rememberSignIn();
    return result;
  }, []);

  const endAttempt = () => { setAttempt(null); setPasted(''); rememberSignIn(); };
  useEffect(() => {
    void refresh().then((result) => {
      if (!result.pendingLogin) return;
      setAttempt(result.pendingLogin);
      if (!localBrowser) rememberSignIn(result.pendingLogin.expiresAt);
      card.current?.scrollIntoView({ block: 'start' });
    }).catch((failure: Error) => setError(failure.message));
  }, [refresh, localBrowser]);
  useEffect(() => {
    if (!attempt) return;
    let alive = true;
    const timer = window.setInterval(() => {
      void requestPlan<{ phase: string; error?: string }>(`login/${attempt.id}`).then(async (result) => {
        if (!alive || result.phase === 'pending') return;
        endAttempt();
        if (result.phase === 'failed') setError(signInError(result.error));
        await refresh();
        onChanged?.();
      }).catch((failure: Error) => { if (alive) { endAttempt(); setError(failure.message); } });
    }, 1500);
    return () => { alive = false; window.clearInterval(timer); };
  }, [attempt, refresh, onChanged]);

  const act = async (action: () => Promise<void>) => {
    setBusy(true); setError('');
    try { await action(); } catch (failure) { setError(failure instanceof Error ? failure.message : 'Action failed.'); }
    finally { setBusy(false); await refresh().catch((failure: Error) => setError(failure.message)); onChanged?.(); }
  };

  const beginLogin = (accountId?: string, enablePlan = false) => {
    const tab = window.open('about:blank', '_blank');
    if (!tab) { setError('Allow a new tab for ChatGPT sign-in and try again.'); return; }
    void act(async () => {
      try {
        const login = await requestPlan<{ id: string; launchPath: string }>('login', { accountId, enablePlan });
        const expiresAt = Date.now() + 10 * 60 * 1000;
        tab.location.href = login.launchPath; setAttempt({ ...login, expiresAt });
        if (!localBrowser) rememberSignIn(expiresAt);
      } catch (failure) { tab.close(); throw failure; }
    });
  };
  const finishPasted = (url = pasted) => void act(async () => {
    if (!attempt) return;
    try {
      const result = await requestPlan<{ phase: string; error?: string }>(`login/${attempt.id}/callback`, { url });
      endAttempt();
      if (result.phase === 'failed') throw new Error(signInError(result.error));
    } catch (failure) {
      const current = await requestPlan<{ phase: string }>(`login/${attempt.id}`).catch(() => ({ phase: 'failed' }));
      if (current.phase !== 'pending') endAttempt();
      throw failure;
    }
  });
  const signIn = () => beginLogin(active?.id, active?.connected === true && !active.planEnabled);
  const cancelAttempt = () => void act(async () => { if (attempt) await requestPlan(`login/${attempt.id}`, undefined, 'DELETE'); endAttempt(); });
  const acknowledgeWelcome = () => void act(async () => { await requestPlan('welcome', {}); });
  const showWelcome = usingPlan === true && !!active?.verifiedModel && !active.welcomed;
  const planLine: { tone: StatusTone; text: string } = !status
    ? { tone: 'checking', text: 'Checking connection' }
    : !usingPlan
      ? { tone: 'off', text: active?.connected ? 'Signed in, not in use' : 'Not signed in' }
      : !active?.connected ? { tone: 'warn', text: 'Signed out' }
      : active.paused ? { tone: 'warn', text: 'Usage limit reached, new plan requests are paused' }
      : !active.planEnabled || active.verifiedModel !== status.routing.model ? { tone: 'warn', text: 'Selected. Test a model to resume requests' }
      : { tone: 'ok', text: `In use with ${active.verifiedModel}, ${status.usage.calls} call${status.usage.calls === 1 ? '' : 's'} so far` };
  // Primary only while background calls are waiting on this sign-in.
  const blocking = usingPlan && (!active?.connected || !active.planEnabled);
  const continueButton = <button type="button" onClick={signIn} disabled={busy || !!attempt} className={blocking ? BTN_PRIMARY : BTN}>Continue with ChatGPT</button>;
  const useAnthropic = (): void => void act(async () => {
    const response = await fetch('/api/config', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ backgroundInference: { provider: 'anthropic-api' } }) });
    if (!response.ok) throw new Error('Could not select Anthropic API billing.');
  });
  const disconnect = (): void => void act(async () => {
    const result = await requestPlan<{ revoked: boolean }>('disconnect', {}); setModels([]); setModel('');
    if (!result.revoked) setError('Local credentials cleared. Remote revocation was not confirmed, so disconnect Lattice in ChatGPT Settings.');
  });
  const menuItems: MenuItem[] = [
    { label: 'Add another account', onSelect: () => beginLogin(), disabled: busy || !!attempt },
    ...(usingPlan ? [{ label: 'Use Anthropic API instead', onSelect: useAnthropic, disabled: busy }] : []),
    { label: 'Disconnect', destructive: true, onSelect: disconnect, disabled: busy, testId: 'chatgpt-plan-disconnect' },
  ];

  const Wrap = embedded ? EmbeddedRows : PlanGroup;
  return (
    <div ref={card} className="scroll-mt-4">
      <Wrap>
        <SettingsRow
          label={active?.connected ? active.label : 'ChatGPT plan'}
          icon={<OpenAIGlyph />}
          description={<StatusLine {...planLine} testId="chatgpt-plan-status" />}
          control={(
            <>
              {status && !attempt && (!active?.connected || !active.planEnabled) && continueButton}
              {active?.connected && !pasting && (
                <a href="https://chatgpt.com/settings/usage" target="_blank" rel="noreferrer" className={`${BTN} !no-underline`}>Manage usage<ExternalLink size={12} /></a>
              )}
              {active?.connected && !pasting && <MoreMenu label="More ChatGPT plan actions" testId="chatgpt-plan-more" items={menuItems} />}
            </>
          )}
        >
          {active?.connected && !active.planEnabled && <p className="text-[12.5px] text-amber-200/90">Signed in, but permission to use your plan is not enabled. Continue with ChatGPT to grant it</p>}
          {attempt && localBrowser && <div className="flex flex-wrap items-center gap-3 text-[13px] text-fg-2"><Loader2 size={14} className="animate-spin" />Waiting for sign-in in the ChatGPT tab<button type="button" className={BTN} onClick={cancelAttempt}>Cancel</button></div>}
          {pasting && <div className={`${EDIT_BAND} text-[13px] text-fg-2`}>
            <p>Approve Lattice in the ChatGPT tab. It then lands on a page that can’t load, at an address starting <span className="font-mono text-fg">127.0.0.1</span>; copy that whole address and paste it here</p>
            <input type="text" inputMode="url" autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} aria-label="Sign-in address" value={pasted} disabled={busy}
              onChange={(event) => setPasted(event.target.value)}
              onPaste={(event) => {
                const text = event.clipboardData.getData('text');
                if (!looksLikeCallback(text)) return;
                event.preventDefault(); setPasted(text); finishPasted(text);
              }}
              placeholder="Paste the 127.0.0.1 address" className={INPUT} />
            {error && <ErrorText>{withMonoAddress(error)}</ErrorText>}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
              <button type="button" className={ACTION} disabled={busy || !pasted.trim()} onClick={() => finishPasted()}>{busy ? 'Finishing…' : 'Finish sign-in'}</button>
              <button type="button" className={BTN} disabled={busy} onClick={cancelAttempt}>Cancel</button>
              <span className="text-[12.5px] text-fg-3">Open until {new Date(attempt!.expiresAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}, even if this page reloads. <button type="button" onClick={() => window.open(attempt!.launchPath, '_blank', 'noreferrer')} className="text-accent hover:underline cursor-pointer">Reopen the ChatGPT tab</button></span>
            </div>
          </div>}
        </SettingsRow>

        {active?.connected && !pasting && status && status.accounts.filter((account) => account.connected).length > 1 && (
          <SettingsRow
            label="Account"
            control={(
              <div className="relative">
                <select aria-label="ChatGPT account" value={status.active ?? ''} disabled={busy} onChange={(event) => {
                  const accountId = event.target.value; setModels([]); setModel('');
                  void act(async () => { await requestPlan('account', { accountId }); });
                }} className={`${SELECT} w-[220px] max-w-full`}>
                  {status.accounts.filter((account) => account.connected).map((account) => <option key={account.id} value={account.id}>{account.label}</option>)}
                </select>
                <ChevronDown size={14} aria-hidden className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-fg-3" />
              </div>
            )}
          />
        )}

        {active?.connected && active.planEnabled && !active.paused && !pasting && (
          <SettingsRow
            label="Background model"
            description={models.length ? 'Testing sends one call, and the model is used once it answers' : 'Load the models this account can use, then test one'}
            control={models.length === 0 ? (
              <button type="button" disabled={busy} className={BTN} onClick={() => void act(async () => {
                const catalog = await requestPlan<{ models: ModelChoice[] }>('models'); setModels(catalog.models);
                setModel(catalog.models.some((choice) => choice.slug === status?.routing.model) ? status!.routing.model! : '');
              })}>{busy ? <Loader2 size={14} className="animate-spin" /> : null}Load models</button>
            ) : (
              <>
                <div className="relative">
                  <select aria-label="Background model" value={model} onChange={(event) => setModel(event.target.value)} disabled={busy} className={`${SELECT} w-[200px] max-w-full`}>
                    <option value="">Choose a model</option>
                    {models.map((choice) => <option key={choice.slug} value={choice.slug}>{choice.display_name}</option>)}
                  </select>
                  <ChevronDown size={14} aria-hidden className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-fg-3" />
                </div>
                <button type="button" disabled={busy || !model} className={ACTION} onClick={() => void act(async () => { await requestPlan('activate', { model }); })}>{busy ? 'Testing…' : 'Test and use'}</button>
              </>
            )}
          />
        )}

        {active?.connected && active.paused && (
          <SettingsRow
            label="Requests paused"
            description="No paid API stands in unless you choose one under Fallback below"
            control={<button type="button" className={BTN} disabled={busy} onClick={() => void act(async () => { await requestPlan('resume', {}); })}>Resume after reviewing usage</button>}
          />
        )}

      </Wrap>
      {error && !pasting && <div className={embedded ? 'pb-3' : 'pt-3'}><ErrorText>{withMonoAddress(error)}</ErrorText></div>}
      <Dialog open={showWelcome} onOpenChange={(open) => { if (!open && !busy) acknowledgeWelcome(); }}>
        <DialogContent className="max-w-[calc(100vw-2rem)] sm:max-w-md bg-surface border-line p-5">
          <DialogTitle className="pr-6 text-base text-fg">You’re using your ChatGPT plan</DialogTitle>
          <DialogDescription className="text-[13px] text-fg-2">Enabled background features now use your selected ChatGPT model. Manage your plan and app limits in ChatGPT settings. Other feature opt-ins have not changed.</DialogDescription>
          <button type="button" disabled={busy} className={`${ACTION} justify-self-start`} onClick={acknowledgeWelcome}>Got it</button>
        </DialogContent>
      </Dialog>
    </div>
  );
}
