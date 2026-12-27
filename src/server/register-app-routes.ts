import type { Express } from 'express';
import path from 'path';
import { createSystemRoutes } from '@/routes/system/system.routes.js';
import { createSkillsRoutes } from '@/routes/system/skills.routes.js';
import { createAttachmentUploadRoutes } from '@/routes/conversation/attachment-uploads.routes.js';
import { createPermissionRoutes } from '@/routes/session/permission.routes.js';
import { createPendingQuestionRoutes } from '@/routes/session/pending-question.routes.js';
import { createFileSystemRoutes } from '@/routes/system/filesystem.routes.js';
import { createImageRoutes } from '@/routes/system/image.routes.js';
import { createAuthRoutes } from '@/routes/system/auth.routes.js';
import { createLogRoutes } from '@/routes/system/log.routes.js';
import { createWorkingDirectoriesRoutes } from '@/routes/system/working-directories.routes.js';
import { createConfigRoutes } from '@/routes/system/config.routes.js';
import { createDebugRoutes } from '@/routes/debug/debug.routes.js';
import { createConversationDiagnosticsRoutes } from '@/routes/diagnostics/conversation-diagnostics.routes.js';
import type { DiagnosticsRuntimeDeps } from '@/diagnostics/collect-conversation-diagnostics.js';
import { createInsightsRoutes } from '@/routes/insights/insights.routes.js';
import { createTeamsRoutes } from '@/routes/teams.routes.js';
import { createInboxRoutes } from '@/routes/inbox.routes.js';
import { createAnnotationRoutes } from '@/routes/annotations.routes.js';
import { createCharacterRoutes } from '@/routes/characters.routes.js';
import { createPracticeRoutes } from '@/routes/session/practice.routes.js';
import { createJobsRoutes } from '@/routes/jobs.routes.js';
import { createNotificationRoutes } from '@/routes/system/notifications.routes.js';
import { createFeedbackRoutes } from '@/routes/system/feedback.routes.js';
import { createPluginsRoutes } from '@/routes/system/plugins.routes.js';
import { createUpdateRoutes } from '@/routes/system/update.routes.js';
import timelineRouter from '@/routes/debug/timeline.routes.js';
import { createContextTransfersRoutes } from '@/routes/session/context-transfers.routes.js';
import { createUnifiedConversationRoutes } from '@/routes/conversation/unified-conversation.routes.js';
import { createNotesRoutes } from '@/routes/session/notes.routes.js';
import { createSideQuestionRoutes } from '@/routes/conversation/side-questions.routes.js';
import { createProviderAuthRoutes } from '@/routes/integrations/provider-auth.routes.js';
import { createChatGPTPlanRoutes } from '@/routes/integrations/chatgpt-plan.routes.js';
import { createJournalRoutes } from '@/routes/journal.routes.js';
import { createPlanUsageRoutes } from '@/routes/integrations/plan-usage.routes.js';
import { createBackgroundRoutes } from '@/routes/system/background.routes.js';
import { createSessionTransferRoutes } from '@/routes/session/session-transfer.routes.js';
import { createSessionStatusRoutes } from '@/routes/session/session-status.routes.js';
import { createSessionHistoryRoutes } from '@/routes/session/session-history.routes.js';
import { createSearchRoutes } from '@/routes/search.routes.js';
import { createAmbientRoutes } from '@/routes/ambient.routes.js';
import { createKnowledgeMapRoutes } from '@/routes/km.routes.js';
import { errorHandler } from '@/middleware/error-handler.js';
import type { ClaudeHistoryReader } from '@/services/sessions/claude-history-reader.js';
import type { ActiveConversationRegistry } from '@/services/process/active-conversation-registry.js';
import type { ProcessManagerClient } from '@/process-daemon/process-manager-client.js';
import type { PermissionTracker } from '@/services/permission-tracker.js';
import type { PendingQuestionService } from '@/services/pending-question-service.js';
import type { FileSystemService } from '@/services/infrastructure/file-system-service.js';
import type { ConfigService } from '@/services/infrastructure/config-service.js';
import type { SessionInfoService } from '@/services/sessions/session-info-service.js';
import type { ConversationService } from '@/services/sessions/conversation-service.js';
import type { WorkingDirectoriesService } from '@/services/working-directories-service.js';
import type { Logger } from '@/services/infrastructure/logger.js';
import type { CodexRequestCoordinator } from '@/services/process/codex-request-coordinator.js';
import type { ClaudeQuestionCoordinator } from '@/services/process/claude-question-coordinator.js';
import { servesViteDevClient } from './vite-dev-client.js';

export interface RegisterAppRoutesDeps {
  app: Express;
  logger: Logger;
  frontendDir: string;
  historyReader: ClaudeHistoryReader;
  activeConversationRegistry: ActiveConversationRegistry;
  processManagerClient?: ProcessManagerClient;
  conversationService?: ConversationService;
  permissionTracker: PermissionTracker;
  pendingQuestionService: PendingQuestionService;
  codexRequestCoordinator?: CodexRequestCoordinator;
  claudeQuestionCoordinator?: ClaudeQuestionCoordinator;
  fileSystemService: FileSystemService;
  configService: ConfigService;
  sessionInfoService: SessionInfoService;
  workingDirectoriesService: WorkingDirectoriesService;
  harnessSessionManager?: DiagnosticsRuntimeDeps['harnessSessionManager'] & {
    getStatus(sessionId: string): string;
  };
}

export function registerAppRoutes(deps: RegisterAppRoutesDeps): void {
  const { app } = deps;

  // System
  app.use('/api/auth', createAuthRoutes());
  app.use('/api/system', createSystemRoutes());
  app.use('/api/skills', createSkillsRoutes({ conversationService: deps.conversationService }));
  app.use('/api/permissions', createPermissionRoutes(deps.permissionTracker));
  app.use('/api/filesystem', createFileSystemRoutes(deps.fileSystemService));
  app.use('/api/images', createImageRoutes({
    listWorkingDirectories: async () => {
      const fromHistory = (await deps.workingDirectoriesService.getWorkingDirectories()).directories.map((d) => d.path);
      const fromConversations = deps.conversationService?.listWorkingDirectories() ?? [];
      return [...new Set([...fromHistory, ...fromConversations])];
    },
  }));
  app.use('/api/logs', createLogRoutes());
  app.use('/api/working-directories', createWorkingDirectoriesRoutes(deps.workingDirectoriesService));
  app.use('/api/config', createConfigRoutes(deps.configService));
  app.use('/api/provider-auth', createProviderAuthRoutes({ processManagerClient: deps.processManagerClient }));
  app.use('/api/chatgpt-plan', createChatGPTPlanRoutes());
  app.use('/api/plan-usage', createPlanUsageRoutes());
  app.use('/api/journal', createJournalRoutes());
  app.use('/api/background', createBackgroundRoutes());
  app.use('/api/notifications', createNotificationRoutes());
  app.use('/api/feedback', createFeedbackRoutes(deps.configService));
  app.use('/api/plugins', createPluginsRoutes());
  app.use('/api/attachment-uploads', createAttachmentUploadRoutes());
  app.use('/api/update', createUpdateRoutes());
  app.use('/api/pending-questions', createPendingQuestionRoutes(
    deps.pendingQuestionService,
    deps.historyReader,
    deps.codexRequestCoordinator,
    deps.claudeQuestionCoordinator,
  ));

  // Debug
  app.use('/api/debug', createDebugRoutes(deps.activeConversationRegistry));
  app.use('/api/timeline', timelineRouter);

  // Diagnostics — runtime diagnostics endpoint (additive foundation, Move 1).
  // See docs/runtime-diagnostics-and-authority-collapse.md.
  app.use('/api/diagnostics', createConversationDiagnosticsRoutes({
    activeConversationRegistry: deps.activeConversationRegistry,
    conversationService: deps.conversationService,
    processManagerClient: deps.processManagerClient,
    harnessSessionManager: deps.harnessSessionManager,
  }));

  // Conversations
  app.use('/api/conv', createUnifiedConversationRoutes({
    historyReader: deps.historyReader,
    activeConversationRegistry: deps.activeConversationRegistry,
    sessionInfoService: deps.sessionInfoService,
    permissionTracker: deps.permissionTracker,
  }));

  // Insights
  app.use('/api/insights', createInsightsRoutes());

  // Sessions
  app.use('/api/sessions', createSessionStatusRoutes({
    activeConversationRegistry: deps.activeConversationRegistry,
    sessionInfoService: deps.sessionInfoService,
    harnessSessionManager: deps.harnessSessionManager,
  }));
  app.use('/api/sessions', createSessionTransferRoutes({ historyReader: deps.historyReader }));
  app.use('/api/sessions', createSessionHistoryRoutes());
  app.use('/api/search', createSearchRoutes());

  // Misc
  app.use('/api/context-transfers', createContextTransfersRoutes());
  app.use('/api/notes', createNotesRoutes());
  app.use('/api/side-questions', createSideQuestionRoutes());
  app.use('/api/teams', createTeamsRoutes());
  app.use('/api/inbox', createInboxRoutes());
  app.use('/api/annotations', createAnnotationRoutes());
  app.use('/api/jobs', createJobsRoutes());
  app.use('/api/practice', createPracticeRoutes());
  app.use('/api/characters', createCharacterRoutes());

  // Learning map — agent write path for typed article nodes.
  // See docs/learning-map-api.md.
  app.use('/api/km', createKnowledgeMapRoutes());

  // Ambient portfolio (root-level, not under /api)
  app.use('/', createAmbientRoutes());

  // Unknown API paths stop here. Nothing registered below answers /api or
  // /ambient, so a request still unmatched at this point is an endpoint this
  // server does not have — and it must say so itself. In development the
  // Express app is bound to vite-express, which appends Vite's middleware
  // stack after these routes; that stack includes the proxy from
  // vite.config.mts, which forwards /api and /ambient to LATTICE_API_TARGET
  // (http://localhost:3001 by default). Without this terminator a route
  // deleted from this checkout keeps answering 200 from whichever server is
  // listening there, reading a different database. The proxy itself stays, so
  // running the frontend on its own with `vite` still reaches a real API.
  app.use(['/api', '/ambient'], (req, res) => {
    res.status(404).json({ error: `No such endpoint: ${req.method} ${req.originalUrl}`, code: 'NOT_FOUND' });
  });

  // Frontend SPA fallback + error handler (must be last)
  if (!servesViteDevClient) {
    app.get('*', (req, res) => {
      if (/\.(js|css|map|png|jpg|svg|ico|woff2?|ttf|eot)$/i.test(req.path)) {
        res.status(404).end();
        return;
      }
      res.sendFile(path.join(deps.frontendDir, 'index.html'), { headers: { 'Cache-Control': 'no-cache' } });
    });
  }
  app.use(errorHandler);
}
