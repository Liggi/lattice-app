import { readCodexLevels } from '@/services/infrastructure/codex-levels.js';
import { Router, Request } from 'express';
import fs from 'fs';
import { ConfigService } from '@/services/infrastructure/config-service.js';
import type { LatticeConfig } from '@/types/config.js';
import { asyncHandler } from '@/middleware/error-handler.js';
import { requireTrustedOrigin } from '@/middleware/trusted-origin.js';
import { AMBIENT_LATEST_PATH } from '@/routes/ambient.routes.js';
import { chatgptPlanAuth } from '../../services/infrastructure/chatgpt-plan-auth.js';
import { shutdownAllCodexAppServerClients } from '../../services/process/codex-app-server-client.js';
import { typeSafeKeySource } from '../../services/infrastructure/typesafe-client.js';

/** Keys the browser may set but never read back. */
const SECRET_FIELDS = [
  ['anthropic', 'apiKey'],
  ['gemini', 'apiKey'],
  ['openai', 'apiKey'],
  ['typesafe', 'apiKey'],
  ['slack', 'apiKey'],
] as const;

/**
 * Field names that hold a credential anywhere in the config. Matched by name
 * rather than listed by path, so a secret a later feature adds to config.json
 * is withheld from the page without anyone remembering to list it here.
 */
const SECRET_NAME = /^(key|token|password|secret|.*(api_?key|secret|password|private_?key|bearer_?token|access_?token|refresh_?token|auth_?token|user_?tokens))$/i;

/** Every credential replaced by `<name>Configured`, at any depth, arrays included. */
function redactSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactSecrets);
  if (!value || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const [name, field] of Object.entries(value as Record<string, unknown>)) {
    if (SECRET_NAME.test(name)) {
      out[`${name}Configured`] = typeof field === 'string' ? field.trim().length > 0 : field != null;
    } else {
      out[name] = redactSecrets(field);
    }
  }
  return out;
}

/**
 * What the browser gets: the config with every secret replaced by whether it
 * is set. The settings screen shows "Key saved" and offers Replace or Remove;
 * the value itself stays on this machine. The bearer token is dropped outright.
 */
export function publicConfig(config: LatticeConfig): Record<string, unknown> {
  const { authToken: _token, ...server } = (config.server ?? {}) as unknown as Record<string, unknown>;
  const shown = redactSecrets({ ...config, server }) as Record<string, Record<string, unknown> | undefined>;
  // A known key section always says whether its key is set, even when it never was.
  for (const [section, field] of SECRET_FIELDS) {
    const current = shown[section];
    if (current && typeof current === 'object' && !(`${field}Configured` in current)) current[`${field}Configured`] = false;
  }
  return shown as Record<string, unknown>;
}

/**
 * A secret in an update means: a string replaces it, `null` removes it, and
 * leaving it out keeps what is saved. The old form re-submitted the value it
 * had read back; now that nothing is read back, an omitted key must not clear
 * the one on disk.
 */
export function normalizeSecretUpdates(updates: Partial<LatticeConfig>, current: LatticeConfig): Partial<LatticeConfig> {
  const next: Record<string, unknown> = { ...updates };
  for (const [section, field] of SECRET_FIELDS) {
    const submitted = next[section];
    if (!submitted || typeof submitted !== 'object') continue;
    const sectionUpdate = { ...(submitted as Record<string, unknown>) };
    delete sectionUpdate[`${field}Configured`];
    const value = sectionUpdate[field];
    if (value === null) {
      sectionUpdate[field] = undefined;
    } else if (typeof value === 'string') {
      const trimmed = value.trim();
      sectionUpdate[field] = trimmed.length > 0 ? trimmed : undefined;
    } else {
      const saved = (current as unknown as Record<string, Record<string, unknown> | undefined>)[section]?.[field];
      if (saved !== undefined) sectionUpdate[field] = saved;
      else delete sectionUpdate[field];
    }
    next[section] = sectionUpdate;
  }
  if (Array.isArray(next.claudeEndpoints)) {
    // The same rule per endpoint, matched to the saved one by id.
    const saved = new Map((current.claudeEndpoints ?? []).map((endpoint) => [endpoint.id, endpoint.apiKey]));
    next.claudeEndpoints = (next.claudeEndpoints as Array<Record<string, unknown>>).map(({ apiKey, apiKeyConfigured: _shown, ...rest }) => {
      const key = apiKey === null ? undefined
        : typeof apiKey === 'string' ? (apiKey.trim() || undefined)
        : saved.get(rest.id as string);
      return key ? { ...rest, apiKey: key } : rest;
    });
  }
  if (next.server && typeof next.server === 'object') {
    // The bearer token is set in the config file by hand, never from the page.
    const { authToken: _ignored, codexLevels: _levels, ...server } = next.server as Record<string, unknown>;
    next.server = server;
  }
  return next as Partial<LatticeConfig>;
}

/**
 * The config plus what this machine has right now. `ambientScan` says whether
 * an ambient watcher has written a scan, so the UI does not poll for a file a
 * fresh install never has.  `typesafe.keySource` says where Jev's key comes
 * from, since it can also be set outside Settings (environment or key file).
 */
async function configResponse(service: ConfigService): Promise<Record<string, unknown>> {
  const config = publicConfig(service.getConfig());
  return {
    ...config,
    server: { ...(config.server as Record<string, unknown>), codexLevels: await readCodexLevels(), ambientScan: fs.existsSync(AMBIENT_LATEST_PATH) },
    typesafe: { ...(config.typesafe as Record<string, unknown> | undefined), keySource: typeSafeKeySource() },
  };
}

export function createConfigRoutes(service: ConfigService): Router {
  const router = Router();

  // Carries the user's paths, endpoints and projects, so only the Lattice page itself may read it.
  router.get('/', requireTrustedOrigin, asyncHandler(async (req, res) => {
    res.json(await configResponse(service));
  }));

  // Writes keys, so only the Lattice page itself may call it.
  router.put('/', requireTrustedOrigin, asyncHandler(async (req: Request<Record<string, never>, unknown, Partial<LatticeConfig>>, res) => {
    // Every route on the plan runs the one model tested in its card.
    const background = req.body.backgroundInference;
    if (background && [background, ...Object.values(background.jobs ?? {})].some((route) => route?.provider === 'chatgpt-plan')) {
      await chatgptPlanAuth.requireVerifiedModel(background.model ?? service.getConfig().backgroundInference?.model ?? '');
    }
    const previousOpenAIKey = service.getConfig().openai?.apiKey?.trim() ?? '';
    await service.updateConfig(normalizeSecretUpdates(req.body ?? {}, service.getConfig()));
    const nextOpenAIKey = service.getConfig().openai?.apiKey?.trim() ?? '';
    if (previousOpenAIKey !== nextOpenAIKey) {
      shutdownAllCodexAppServerClients();
    }
    res.json(await configResponse(service));
  }));

  // Tailscale can start after the server does, so the Access tab asks again.
  router.get('/tailscale', asyncHandler(async (req, res) => {
    res.json(await service.detectTailscale());
  }));

  return router;
}
