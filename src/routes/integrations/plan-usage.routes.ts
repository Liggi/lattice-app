import { Router } from 'express';
import { requireTrustedOrigin } from '../../middleware/trusted-origin.js';
import { asyncHandler } from '../../middleware/error-handler.js';
import { claudePlanUsage, type ClaudePlanUsageService } from '../../services/infrastructure/claude-plan-usage.js';
import { codexPlanUsage, type CodexPlanUsageService } from '../../services/infrastructure/codex-plan-usage.js';
import { geminiPlanUsage, type GeminiPlanUsageService } from '../../services/infrastructure/gemini-plan-usage.js';
import { geminiSpend } from '../../services/infrastructure/gemini-spend.js';
import { openAISpend } from '../../services/infrastructure/openai-spend.js';
import { ConfigService } from '../../services/infrastructure/config-service.js';

export type GeminiMode = 'plan' | 'api';
export type OpenAIMode = 'plan' | 'api';

/** `api` when agy bills a Google Cloud project per token; `plan` when it uses its own sign-in and plan quota. */
function configuredGeminiMode(): GeminiMode {
  return ConfigService.getInstance().getConfig().antigravity?.googleCloudProject?.trim() ? 'api' : 'plan';
}

/** `api` when a saved OpenAI key bills some models per token; `plan` when every model uses Codex's own sign-in. */
function configuredOpenAIMode(): OpenAIMode {
  return ConfigService.getInstance().getConfig().openai?.apiKey?.trim() ? 'api' : 'plan';
}

export function createPlanUsageRoutes(
  claude: ClaudePlanUsageService = claudePlanUsage,
  gemini = geminiSpend,
  geminiPlan: GeminiPlanUsageService = geminiPlanUsage,
  geminiMode: () => GeminiMode = configuredGeminiMode,
  openai = openAISpend,
  codexPlan: CodexPlanUsageService = codexPlanUsage,
  openaiMode: () => OpenAIMode = configuredOpenAIMode,
): Router {
  const router = Router();
  router.get('/', requireTrustedOrigin, asyncHandler(async (_request, response) => {
    response.set('Cache-Control', 'no-store');
    const gMode = geminiMode();
    const oMode = openaiMode();
    const [claudeUsage, geminiPlanUsageNow, apiSpend, openaiPlanUsageNow] = await Promise.all([
      claude.get(),
      gMode === 'plan' ? geminiPlan.get() : undefined,
      openai(),
      oMode === 'plan' ? codexPlan.get() : undefined,
    ]);
    response.json({
      claude: claudeUsage,
      gemini: gemini(),
      geminiMode: gMode,
      geminiPlan: geminiPlanUsageNow,
      openaiMode: oMode,
      // Codex may be missing, signed out or on a key: then there is no plan to show, rather than one that failed.
      openaiPlan: openaiPlanUsageNow?.state === 'ok' ? openaiPlanUsageNow : undefined,
      openai: apiSpend,
    });
  }));
  return router;
}
