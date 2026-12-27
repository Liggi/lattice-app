import { createLogger } from './services/infrastructure/logger.js';
import { sayWhy } from './utils/server-startup.js';

export interface CLIConfig {
  port?: number;
  host?: string;
  /** Working directory where lattice was invoked from */
  cwd?: string;
  /** The data folder was moved here from another disk or machine (ConversationService.claimMovedData). */
  dataMoved?: boolean;
}

/**
 * Parse command line arguments
 */
export function parseArgs(argv: string[]): CLIConfig {
  const logger = createLogger('CLIParser');
  const fail = (reason: string): void => {
    logger.error(reason);
    sayWhy(reason);
  };
  const args = argv.slice(2);
  // Capture the working directory where lattice was invoked
  const config: CLIConfig = {
    cwd: process.cwd()
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];

    switch (arg) {
      case '--port':
        if (i + 1 < args.length) {
          const portValue = parseInt(args[++i], 10);
          if (!isNaN(portValue) && portValue > 0 && portValue <= 65535) {
            config.port = portValue;
          } else {
            fail(`Invalid port value: ${args[i]}`);
            process.exit(1);
          }
        } else {
          fail('--port requires a value');
          process.exit(1);
        }
        break;

      case '--host':
        if (i + 1 < args.length) {
          config.host = args[++i];
        } else {
          fail('--host requires a value');
          process.exit(1);
        }
        break;

      case '--data-moved':
        config.dataMoved = true;
        break;

      default:
        fail(`Unknown argument: ${arg}`);
        logger.info('Usage: lattice [--port <number>] [--host <string>] [--data-moved]');
        process.exit(1);
    }
  }

  return config;
}