/** Signing in to one agent, on the first screen: the same three ways Settings has. */
import { type JSX, lazy, type ReactNode, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useCodexLogin } from '../../hooks/useCodexLogin';
import { PROVIDER_SIGN_IN_QUERY_KEY, type ProviderSignInStatus, type SignInProvider } from '../../hooks/useProviderSignIn';
import { copyText } from '../../utils/copy-text';
import { ModelMark } from '../Composer/ModelMark';
import { ASIDE, BIG, Heading, PANEL } from './first-run-ui';

const ClaudeLoginTerminal = lazy(() => import('../Settings/ClaudeLoginTerminal').then((module) => ({ default: module.ClaudeLoginTerminal })));

interface StepProps { onSignedIn: () => void; onBack: () => void }

function Step({ title, about, children, error, onBack }: { title: string; about: string; children: ReactNode; error?: string | null; onBack: () => void }): JSX.Element {
  return (
    <>
      <Heading title={title} about={about} />
      <div className="mx-auto flex w-full max-w-[400px] flex-col items-center gap-4">
        {children}
        {error && <p role="alert" className={`${PANEL} break-words px-4 py-3 text-center text-[14px] leading-5 text-rose-300`}>{error}</p>}
        <button type="button" className={ASIDE} onClick={onBack}>Use a different agent</button>
      </div>
    </>
  );
}

function ClaudeStep({ onSignedIn, onBack }: StepProps): JSX.Element {
  const [error, setError] = useState<string | null>(null);
  if (error) {
    return (
      <Step title="Couldn't sign in to Claude" about={error} onBack={onBack}>
        <button type="button" className={BIG} onClick={() => setError(null)}>Try again</button>
      </Step>
    );
  }
  return (
    <>
      <Heading title="Sign in to Claude" about="Sign in on Claude's page, then paste the code here" />
      <Suspense fallback={null}>
        <ClaudeLoginTerminal simple onCancelled={onBack} onFinished={(state) => { if (state.phase === 'succeeded') onSignedIn(); else if (state.phase === 'failed') setError(state.reason); else onBack(); }} />
      </Suspense>
    </>
  );
}

function CodexStep({ onSignedIn, onBack }: StepProps): JSX.Element {
  const [opened, setOpened] = useState(false);
  const settled = useCallback((signedIn: boolean) => { if (signedIn) onSignedIn(); }, [onSignedIn]);
  const { login, error, start, cancel } = useCodexLogin(settled);
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    void start();
  }, [start]);
  const copyAndOpen = (): void => {
    if (!login) return;
    copyText(login.userCode);
    setOpened(true);
    window.open(login.verificationUrl, '_blank', 'noopener');
  };
  return (
    <Step
      title="Enter this code at ChatGPT" error={error} onBack={() => { cancel(); onBack(); }}
      about={opened ? 'Waiting for you to sign in. Lattice carries on by itself' : 'Lattice carries on by itself once you have signed in'}
    >
      {!error && <div data-testid="first-codex-code" aria-live="polite" className={`${PANEL} flex h-[102px] select-all items-center justify-center font-mono text-[28px] tracking-[0.16em] text-fg sm:text-[34px]`}>{login?.userCode ?? <span className="select-none font-sans text-[14px] tracking-normal text-fg-3">Getting a code</span>}</div>}
      {error
        ? <button type="button" className={BIG} onClick={() => { setOpened(false); void start(); }}>Get a new code</button>
        : <button type="button" className={BIG} disabled={!login} onClick={copyAndOpen}><ModelMark kind="openai" size={20} />{opened ? 'Open ChatGPT again' : 'Copy and open ChatGPT'}</button>}
    </Step>
  );
}

/** agy has no sign-in Lattice can run, so it is done in a terminal and checked here. */
function AntigravityStep({ onSignedIn, onBack }: StepProps): JSX.Element {
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const check = async (): Promise<void> => {
    setChecking(true);
    setError(null);
    try {
      const response = await fetch('/api/provider-auth/antigravity/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const { signIn, error: reason } = await response.json() as { signIn?: ProviderSignInStatus['antigravity']; error?: string };
      if (signIn === 'signed-in') { onSignedIn(); return; }
      setError(reason ?? "Antigravity still isn't signed in");
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not check Antigravity');
    } finally {
      setChecking(false);
    }
  };
  return (
    <Step title="Sign in to Antigravity" about="Run this in a terminal and follow what it says, then come back" error={error} onBack={onBack}>
      <div className={`${PANEL} flex h-[102px] select-all items-center justify-center font-mono text-[34px] text-fg`}>agy</div>
      <button type="button" className={BIG} disabled={checking} onClick={() => void check()}>{checking ? 'Checking' : "I've signed in"}</button>
    </Step>
  );
}

export function FirstRunSignIn({ provider, onSignedIn, onBack }: { provider: SignInProvider; onSignedIn: (provider: SignInProvider) => void; onBack: () => void }): JSX.Element {
  const queryClient = useQueryClient();
  // The message box needs the new sign-in known before it comes back, or it asks again.
  const done = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: PROVIDER_SIGN_IN_QUERY_KEY }).then(() => onSignedIn(provider));
  }, [queryClient, onSignedIn, provider]);
  if (provider === 'claude') return <ClaudeStep onSignedIn={done} onBack={onBack} />;
  if (provider === 'codex') return <CodexStep onSignedIn={done} onBack={onBack} />;
  return <AntigravityStep onSignedIn={done} onBack={onBack} />;
}
