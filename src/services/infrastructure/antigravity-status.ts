import fs from 'node:fs';
import path from 'node:path';
import { agyBinary } from '../../harness/antigravity-process-adapter.js';
import { ConfigService } from './config-service.js';
import type { ProviderSignIn } from '../../constants/coordinator-defaults.js';
import { AGY_SIGNED_OUT, geminiPlanUsage, type GeminiPlanUsage } from './gemini-plan-usage.js';

/** What Settings shows for Google: whether agy is installed, how it bills, and in plan mode the plan's state. */
export interface AntigravityStatus {
  installed: boolean;
  /** `cloud` bills the Google Cloud project per token; `plan` uses agy's own sign-in and plan quota. */
  billing: 'plan' | 'cloud';
  googleCloudProject: string | null;
  /** The plan as agy last reported it; null while the first reading is in progress or in cloud mode. */
  plan: GeminiPlanUsage | null;
}

/** Whether the binary exists, by its path or on PATH, without running it. */
function onPath(binary: string): boolean {
  if (binary.includes(path.sep)) return fs.existsSync(binary);
  return (process.env.PATH ?? '').split(path.delimiter).some((dir) => dir && fs.existsSync(path.join(dir, binary)));
}

export function antigravityStatus(
  usage: Pick<typeof geminiPlanUsage, 'peek'> = geminiPlanUsage,
  installed: () => boolean = () => onPath(agyBinary()),
): AntigravityStatus {
  const project = ConfigService.getInstance().getConfig().antigravity?.googleCloudProject?.trim() || null;
  const isInstalled = installed();
  return {
    installed: isInstalled,
    billing: project ? 'cloud' : 'plan',
    googleCloudProject: project,
    plan: isInstalled && !project ? usage.peek() : null,
  };
}

/**
 * Whether agy can start a session. A plan it can't read for any other reason
 * (offline, an account with no limits) still counts: agy says what is wrong itself.
 */
export function antigravitySignIn({ installed, billing, plan }: Pick<AntigravityStatus, 'installed' | 'billing' | 'plan'>): ProviderSignIn {
  if (!installed) return 'not-installed';
  if (billing === 'cloud') return 'signed-in';
  if (!plan) return 'checking';
  return plan.state === 'unavailable' && plan.reason === AGY_SIGNED_OUT ? 'signed-out' : 'signed-in';
}
