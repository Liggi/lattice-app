#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import { shutdownAllCodexAppServerClients } from './services/process/codex-app-server-client.js';
import { LatticeServer } from './lattice-server.js';
import { createLogger } from './services/infrastructure/logger.js';
import type { Logger } from './services/infrastructure/logger.js';
import { parseArgs } from './cli-parser.js';
import { rotateOversizedLogs } from './services/infrastructure/structured-log-files.js';
import { getEventJournal } from './services/infrastructure/event-journal.js';
import { getUpdateService } from './services/updates/update-service.js';
import { sayWhy } from './utils/server-startup.js';
import { startupStep } from './server/startup-timing.js';

let globalServer: LatticeServer | null = null;
let logger: Logger | null = null;

export async function main(): Promise<void> {
  startupStep('loadCode');
  rotateOversizedLogs();
  const serverLogger = createLogger('Server');
  logger = serverLogger;
  const cliConfig = parseArgs(process.argv);
  globalServer = new LatticeServer(cliConfig);
  getEventJournal().record({
    event: 'system.startup',
    component: 'Server',
    fields: {
      nodeVersion: process.version,
      processRole: 'server',
      logLevel: process.env.LOG_LEVEL || 'info',
      port: cliConfig.port,
      host: cliConfig.host,
      pid: process.pid,
    },
  });
  
  // Retire Codex synchronously at process exit, after the last opportunity to
  // record a child exit as a turn failure. Boot recovery resumes unfinished turns.
  // execve replaces this process without running its exit listeners.
  process.once('exit', shutdownAllCodexAppServerClients);

  // Handle graceful shutdown
  const shutdown = async (signal: string) => {
    serverLogger.info(`Received ${signal}, shutting down...`);
    if (globalServer) {
      await globalServer.stop();
    }
    process.exit(0);
  };
  
  // Set up signal handlers before starting server
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
  
  // An installed update restarts into the new code in this same process, so
  // whatever launched Lattice (a terminal, tmux, a service manager) keeps it.
  const updates = getUpdateService();
  updates.setRestartHandler(async () => {
    serverLogger.info('Restarting into the updated Lattice');
    updates.stop();
    if (globalServer) await globalServer.stop();
    try {
      shutdownAllCodexAppServerClients();
      process.execve!(process.execPath, [process.execPath, ...process.execArgv, ...process.argv.slice(1)], process.env);
    } catch (error) {
      serverLogger.error('Could not restart into the updated Lattice; start it again by hand', error);
      process.exit(1);
    }
  });

  try {
    await globalServer.start();
  } catch (error) {
    serverLogger.error('Failed to start server:', error);
    sayWhy(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
  updates.start();
}

// Start the server only when this file is the entry point (e.g. node dist/server.js).
// When imported by src/cli.ts (`lattice serve`), main() is called explicitly there.
const isMainModule = process.argv[1] !== undefined &&
  process.argv[1] === fileURLToPath(import.meta.url);
if (isMainModule) {
  main().catch((error) => {
    if (logger) {
      logger.error('Unhandled error during server bootstrap', error);
    } else {
      console.error('Unhandled error:', error);
    }
    process.exit(1);
  });
}
