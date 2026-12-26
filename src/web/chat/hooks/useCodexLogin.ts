import { useCallback, useEffect, useRef, useState } from 'react';

export interface CodexDeviceLogin { sessionId: string; verificationUrl: string; userCode: string }

type CodexDeviceLoginState = { state: 'pending' } | { state: 'success' } | { state: 'failed'; error: string };

const URL = '/api/provider-auth/codex/login';
const POLL_MS = 2_000;

async function ask<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...options });
  const body = await response.json().catch(() => null) as { error?: unknown } | null;
  if (!response.ok) throw new Error(typeof body?.error === 'string' ? body.error : `HTTP ${response.status}`);
  return body as T;
}

const said = (err: unknown, otherwise: string): string => (err instanceof Error ? err.message : otherwise);

/**
 * Codex's sign-in with a one-time code: the CLI on the server gets the code and
 * waits for OpenAI, and this waits for the CLI. Starting one drops the login
 * Codex already has, so it only starts when someone asks.
 */
export function useCodexLogin(onSettled: (signedIn: boolean) => void): {
  login: CodexDeviceLogin | null; starting: boolean; error: string | null; start: () => Promise<void>; cancel: () => void;
} {
  const [login, setLogin] = useState<CodexDeviceLogin | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const settled = useRef(onSettled);
  useEffect(() => { settled.current = onSettled; }, [onSettled]);

  const start = useCallback(async () => {
    setError(null);
    setStarting(true);
    try {
      setLogin(await ask<CodexDeviceLogin>(URL, { method: 'POST', body: '{}' }));
    } catch (err) {
      setError(said(err, 'Failed to start Codex login'));
    } finally {
      setStarting(false);
    }
  }, []);

  useEffect(() => {
    if (!login) return;
    let left = false;
    const end = (failure: string | null): void => {
      setLogin(null);
      setError(failure);
      settled.current(failure === null);
    };
    const timer = setInterval(() => {
      void ask<CodexDeviceLoginState>(`${URL}/${login.sessionId}`).then(
        (state) => { if (!left && state.state !== 'pending') end(state.state === 'failed' ? state.error : null); },
        (err: unknown) => { if (!left) end(said(err, 'Codex login stopped responding')); },
      );
    }, POLL_MS);
    return () => { left = true; clearInterval(timer); };
  }, [login]);

  const cancel = useCallback(() => {
    if (login) void fetch(`${URL}/${login.sessionId}`, { method: 'DELETE' });
    setLogin(null);
    setError(null);
  }, [login]);

  return { login, starting, error, start, cancel };
}
