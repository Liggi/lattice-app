/**
 * API keys go into the config through the settings page and never come back
 * out of it. GET says whether a key is set; PUT keeps a key the page did not
 * mention, replaces one it did, and removes one sent as null.
 */

import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createConfigRoutes, normalizeSecretUpdates, publicConfig } from '../../src/routes/system/config.routes.js';
import type { ConfigService } from '../../src/services/infrastructure/config-service.js';
import type { LatticeConfig } from '../../src/types/config.js';

const SAVED_KEY = 'sk-ant-MARKER-saved-key';

const current = {
  server: { host: '127.0.0.1', port: 3001, authToken: 'MARKER-bearer', claudeAuthMode: 'cli' },
  interface: { colorScheme: 'dark', language: 'en' },
  anthropic: { apiKey: SAVED_KEY, models: { generation: 'claude-sonnet-5' } },
  gemini: { apiKey: 'MARKER-gemini' },
  typesafe: { apiKey: 'MARKER-typesafe', apiKeyFile: '/keys/typesafe' },
  slack: { apiKey: 'xoxp-MARKER-slack' },
  claudeEndpoints: [{ id: 'ep-a', baseUrl: 'http://127.0.0.1:8080', model: 'qwen3-coder', apiKey: 'MARKER-endpoint' }],
} as unknown as LatticeConfig;

describe('config secrets', () => {
  it('reads back whether a key is set, never the key or the bearer token', () => {
    const shown = JSON.stringify(publicConfig(current));
    expect(shown).not.toContain('MARKER');
    const parsed = JSON.parse(shown) as { anthropic: Record<string, unknown>; gemini: Record<string, unknown>; server: Record<string, unknown> };
    expect(parsed.anthropic).toEqual({ apiKeyConfigured: true, models: { generation: 'claude-sonnet-5' } });
    expect(parsed.gemini).toEqual({ apiKeyConfigured: true });
    expect((parsed as unknown as { typesafe: unknown }).typesafe).toEqual({ apiKeyConfigured: true, apiKeyFile: '/keys/typesafe' });
    expect((parsed as unknown as { slack: unknown }).slack).toEqual({ apiKeyConfigured: true });
    expect(parsed.server.claudeAuthMode).toBe('cli');
    expect('authToken' in parsed.server).toBe(false);
    expect(publicConfig({ ...current, anthropic: {} } as LatticeConfig).anthropic).toEqual({ apiKeyConfigured: false });
  });

  it('keeps a saved key the page did not mention, replaces one it did, removes one sent as null', () => {
    expect(normalizeSecretUpdates({ anthropic: { models: { generation: 'x' } } } as Partial<LatticeConfig>, current).anthropic)
      .toEqual({ apiKey: SAVED_KEY, models: { generation: 'x' } });
    expect(normalizeSecretUpdates({ anthropic: { apiKey: '  sk-ant-new  ' } }, current).anthropic)
      .toEqual({ apiKey: 'sk-ant-new' });
    expect(normalizeSecretUpdates({ anthropic: { apiKey: null } } as unknown as Partial<LatticeConfig>, current).anthropic)
      .toEqual({ apiKey: undefined });
    expect(normalizeSecretUpdates({ anthropic: { apiKey: '' } }, current).anthropic)
      .toEqual({ apiKey: undefined });
    // The readback flag is not a setting; sending it back must not persist it.
    expect(normalizeSecretUpdates({ anthropic: { apiKeyConfigured: true } } as unknown as Partial<LatticeConfig>, current).anthropic)
      .toEqual({ apiKey: SAVED_KEY });
    expect(normalizeSecretUpdates({ typesafe: { apiKey: null } } as unknown as Partial<LatticeConfig>, current).typesafe)
      .toEqual({ apiKey: undefined });
  });

  it('never lets the page set the bearer token', () => {
    const next = normalizeSecretUpdates({ server: { authToken: 'MARKER-new', claudeAuthMode: 'api-key' } } as Partial<LatticeConfig>, current);
    expect(next.server).toEqual({ claudeAuthMode: 'api-key' });
  });

  it('treats each endpoint key the same way, matched to the saved endpoint by id', () => {
    expect(publicConfig(current).claudeEndpoints).toEqual([
      { id: 'ep-a', baseUrl: 'http://127.0.0.1:8080', model: 'qwen3-coder', apiKeyConfigured: true },
    ]);
    const edit = (endpoint: Record<string, unknown>) =>
      normalizeSecretUpdates({ claudeEndpoints: [endpoint] } as unknown as Partial<LatticeConfig>, current).claudeEndpoints;
    const base = { id: 'ep-a', baseUrl: 'http://127.0.0.1:9090', model: 'qwen3-coder' };
    expect(edit({ ...base, apiKeyConfigured: true })).toEqual([{ ...base, apiKey: 'MARKER-endpoint' }]);
    expect(edit({ ...base, apiKey: ' new-key ' })).toEqual([{ ...base, apiKey: 'new-key' }]);
    expect(edit({ ...base, apiKey: null })).toEqual([base]);
    expect(edit({ ...base, id: 'ep-b' })).toEqual([{ ...base, id: 'ep-b' }]);
  });
});

describe('secrets anywhere in the config', () => {
  // Shapes a real config.json carries outside the typed surface: plugins and integrations add their own.
  const sprawling = {
    ...current,
    openai: { apiKey: 'sk-MARKER-openai', model: 'gpt-x' },
    openaiLive: { apiKey: 'sk-MARKER-live' },
    license: { key: 'MARKER-license' },
    x: { bearerToken: 'MARKER-x-bearer', clientId: 'public-client', clientSecret: 'MARKER-x-secret', userTokens: { accessToken: 'MARKER-a', refreshToken: 'MARKER-r', expiresAt: 1 } },
    interface: { colorScheme: 'dark', language: 'en', notifications: { webPush: { vapidPublicKey: 'public-vapid', vapidPrivateKey: 'MARKER-vapid' } } },
    claudeEndpoints: [{ id: 'ep-a', baseUrl: 'http://127.0.0.1:8080', model: 'qwen3-coder', apiKey: 'MARKER-endpoint', contextWindow: 200000 }],
  } as unknown as LatticeConfig;

  it('withholds every credential, wherever it sits, and keeps what is public', () => {
    const shown = publicConfig(sprawling) as Record<string, Record<string, unknown>>;
    expect(JSON.stringify(shown)).not.toContain('MARKER');
    expect(shown.openai).toEqual({ apiKeyConfigured: true, model: 'gpt-x' });
    expect(shown.license).toEqual({ keyConfigured: true });
    expect(shown.x).toEqual({ bearerTokenConfigured: true, clientId: 'public-client', clientSecretConfigured: true, userTokensConfigured: true });
    expect((shown.interface.notifications as { webPush: unknown }).webPush).toEqual({ vapidPublicKey: 'public-vapid', vapidPrivateKeyConfigured: true });
    expect((shown.claudeEndpoints as unknown as Array<Record<string, unknown>>)[0]).toMatchObject({ contextWindow: 200000, apiKeyConfigured: true });
  });

  it('keeps a saved OpenAI key the page did not mention', () => {
    expect(normalizeSecretUpdates({ openai: { model: 'gpt-y' } } as Partial<LatticeConfig>, sprawling).openai)
      .toEqual({ apiKey: 'sk-MARKER-openai', model: 'gpt-y' });
  });

  it('serves the config only to the Lattice page or a non-browser caller', async () => {
    const service = { getConfig: () => sprawling } as unknown as ConfigService;
    const app = express().use('/api/config', createConfigRoutes(service));
    const crossSite = await request(app).get('/api/config').set('Sec-Fetch-Site', 'cross-site');
    expect(crossSite.status).toBe(403);
    expect(JSON.stringify(crossSite.body)).not.toContain('qwen3');
    const page = await request(app).get('/api/config').set('Sec-Fetch-Site', 'same-origin');
    expect(page.status).toBe(200);
    expect(JSON.stringify(page.body)).not.toContain('MARKER');
  });
});
