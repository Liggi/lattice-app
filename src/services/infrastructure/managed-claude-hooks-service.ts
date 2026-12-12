import fs from 'fs';
import os from 'os';
import path from 'path';
import { CONFIG_DIR } from '../../utils/constants.js';
import { ClaudeSettingsService } from './claude-settings-service.js';
import { getHostIntegration } from './host-integration.js';
import { createLogger, type Logger } from './logger.js';

export interface ManagedClaudeHooksRuntime {
  baseUrl: string;
  authToken?: string;
}

export interface ManagedClaudeHooksSyncResult {
  permissionRequestChanged: boolean;
  preToolUseChanged: boolean;
  preCompactChanged: boolean;
}

/**
 * Per-instance Claude settings file carrying Lattice's `PreToolUse` HTTP hook.
 * Passed via `--settings` only to ASK-mode (`default`) sessions so non-ASK
 * sessions and terminal `claude` runs do not pay an HTTP round-trip on every
 * tool call.
 */
export function askModeClaudeSettingsPath(configDir: string = CONFIG_DIR): string {
  return path.join(configDir, 'ask-mode-claude-settings.json');
}

function writeAskModeClaudeSettings(runtime: ManagedClaudeHooksRuntime, configDir: string = CONFIG_DIR): boolean {
  const filePath = askModeClaudeSettingsPath(configDir);
  const headers: Record<string, string> = { 'X-Lattice-PreToolUse-Hook': 'v1' };
  if (runtime.authToken) headers.Authorization = `Bearer ${runtime.authToken}`;
  const content = JSON.stringify(
    {
      hooks: {
        PreToolUse: [
          {
            matcher: '.*',
            hooks: [
              {
                type: 'http',
                url: `${runtime.baseUrl}/api/permissions/hooks/pre-tool-use`,
                timeout: 600000,
                headers,
              },
            ],
          },
        ],
      },
    },
    null,
    2,
  ) + '\n';

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const existing = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf-8') : null;
  if (existing === content) return false;
  const temp = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(temp, content, { mode: 0o600 });
  fs.renameSync(temp, filePath);
  return true;
}

export class ManagedClaudeHooksService {
  private logger: Logger;

  constructor(
    private settingsService: ClaudeSettingsService = ClaudeSettingsService.getInstance(),
    logger?: Logger
  ) {
    this.logger = logger ?? createLogger('ManagedClaudeHooksService');
  }

  ensureHooks(runtime: ManagedClaudeHooksRuntime): ManagedClaudeHooksSyncResult {
    // Always write the instance-local ASK-mode settings file (isolated inside
    // CONFIG_DIR, never touches shared ~/.claude/settings.json).
    let askFileChanged = false;
    try {
      askFileChanged = writeAskModeClaudeSettings(runtime);
    } catch (err) {
      this.logger.warn('Failed to write ASK-mode Claude settings file', {
        error: err instanceof Error ? err.message : String(err),
      });
    }

    // A server without host-integration authority is a fixture or an ad-hoc
    // dev run. It gets no shared ~/.claude hooks rather than an error:
    // ensureHooks is called on every conversation spawn, so throwing here
    // would make such a server unable to start a conversation at all.
    const authority = getHostIntegration();
    if (!authority.manageClaudeSettings) {
      this.logger.warn(
        'Not managing shared Claude hooks for this instance; ASK-mode permissions will not reach it',
        { baseUrl: runtime.baseUrl, reason: authority.deniedReason, marker: authority.markerPath }
      );
      return {
        permissionRequestChanged: false,
        preToolUseChanged: askFileChanged,
        preCompactChanged: false,
      };
    }

    // Only keep low-frequency global hooks (PermissionRequest, PermissionDenied)
    // in shared ~/.claude/settings.json. Remove legacy global PreToolUse (now
    // scoped to ASK-mode sessions via `--settings`) and the retired no-op
    // PreCompact shell hook in one lock/write cycle.
    const preCompactScriptPath = path.join(os.homedir(), '.claude', 'hooks', 'pre-compact-hook.sh');
    const synced = this.settingsService.syncManagedHooks({
      ensureHttp: [
        {
          eventName: 'PermissionRequest',
          url: `${runtime.baseUrl}/api/permissions/hooks/permission-request`,
          managedHeaderName: 'X-Lattice-Permission-Hook',
          authToken: runtime.authToken,
        },
        {
          eventName: 'PermissionDenied',
          url: `${runtime.baseUrl}/api/permissions/hooks/permission-denied`,
          managedHeaderName: 'X-Lattice-PermissionDenied-Hook',
          authToken: runtime.authToken,
        },
      ],
      removeHttp: [
        {
          eventName: 'PreToolUse',
          managedHeaderName: 'X-Lattice-PreToolUse-Hook',
        },
      ],
      removePreCompactScriptPath: preCompactScriptPath,
    });

    const permissionRequestChanged = synced.ensureResults['PermissionRequest'] ?? false;
    const preToolUseChanged = askFileChanged || (synced.removedHttp['PreToolUse'] ?? false);
    const preCompactChanged = synced.removedPreCompact;

    this.logger.debug('Ensured managed Claude hooks', {
      baseUrl: runtime.baseUrl,
      hasAuthToken: !!runtime.authToken,
      permissionRequestChanged,
      preToolUseChanged,
      preCompactChanged,
    });

    return {
      permissionRequestChanged,
      preToolUseChanged,
      preCompactChanged,
    };
  }
}
