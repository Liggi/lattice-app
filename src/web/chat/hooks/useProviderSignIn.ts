import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { parseJson } from '../../../utils/json.js';

import type { ProviderSignIn } from '@/constants/coordinator-defaults.js';

export type { ProviderSignIn };

export type SignInProvider = 'claude' | 'codex' | 'antigravity';

export const INSTALL_DOCS: Record<SignInProvider, string> = {
  claude: 'https://code.claude.com/docs/en/setup',
  codex: 'https://learn.chatgpt.com/docs/codex/cli',
  antigravity: 'https://antigravity.google/docs/cli/install',
};

export type ProviderSignInStatus = Record<SignInProvider, ProviderSignIn>;

export const PROVIDER_SIGN_IN_QUERY_KEY = ['provider-sign-in'] as const;

async function readJson(url: string): Promise<unknown> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return parseJson(await response.text()) as unknown;
}

function claudeSignIn(body: unknown): ProviderSignIn {
  const status = body as { available?: boolean; installed?: boolean; status?: { loggedIn?: unknown } };
  if (!status.available) return status.installed ? 'unavailable' : 'not-installed';
  return status.status?.loggedIn === true ? 'signed-in' : 'signed-out';
}

function codexSignIn(body: unknown): ProviderSignIn {
  const status = body as { available?: boolean; installed?: boolean; loggedIn?: boolean };
  if (!status.available) return status.installed ? 'unavailable' : 'not-installed';
  return status.loggedIn ? 'signed-in' : 'signed-out';
}

/** `live` looks again when they come back to the window, as after installing one or signing in from a terminal. */
export function useProviderSignIn({ live = false }: { live?: boolean } = {}): UseQueryResult<ProviderSignInStatus> {
  return useQuery({
    queryKey: PROVIDER_SIGN_IN_QUERY_KEY,
    queryFn: async (): Promise<ProviderSignInStatus> => {
      const [claude, codex, antigravity] = await Promise.all([
        readJson('/api/provider-auth/claude/status').then(claudeSignIn),
        readJson('/api/provider-auth/codex/status').then(codexSignIn),
        readJson('/api/provider-auth/antigravity/status').then((body) => (body as { signIn: ProviderSignIn }).signIn),
      ]);
      return { claude, codex, antigravity };
    },
    staleTime: 30_000,
    // agy's first answer takes a few seconds, and is the only one that arrives later.
    refetchInterval: ({ state }) => (state.data?.antigravity === 'checking' ? 2_000 : false),
    ...(live ? { refetchOnWindowFocus: 'always' as const, refetchOnMount: 'always' as const } : {}),
    retry: false,
  });
}
