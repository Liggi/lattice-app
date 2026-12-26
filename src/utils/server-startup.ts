import { execFile } from 'node:child_process';
import { Logger } from '../services/infrastructure/logger.js';
import type { TailscaleServeAdvice } from './tailscale-serve.js';

export interface ServerStartupOptions {
  host: string;
  port: number;
  tailscaleIp?: string | null;
  tailscaleServe?: TailscaleServeAdvice | null;
  logger: Logger;
  /** Nothing has been started here yet, so this is somebody's first look. */
  firstRun?: boolean;
}

/** True for a bind address only this machine can reach. */
export function isLoopbackHost(host: string | undefined): boolean {
  return !host || host === 'localhost' || host === '::1' || host.startsWith('127.');
}

/** Whether a browser opened from here would appear in front of the person who typed the command. */
function hasScreen(): boolean {
  if (process.env.SSH_CONNECTION) return false;
  return process.platform === 'darwin' || Boolean(process.env.DISPLAY || process.env.WAYLAND_DISPLAY);
}

/** Says why Lattice did not start, where the log that would have said it is not on screen. */
export function sayWhy(reason: string): void {
  if (process.env.LATTICE_CONSOLE === 'quiet') process.stderr.write(`\n  ${reason.replaceAll('\n', '\n  ')}\n\n`);
}

/** What a terminal shows in place of the log (cli.ts): the address, opened for them the first time. */
function greet(host: string, port: number, firstRun: boolean): void {
  const url = `http://${isLoopbackHost(host) ? 'localhost' : host}:${port}`;
  process.stdout.write(`\n  Lattice is running at ${url}\n  Press Ctrl+C to stop it\n\n`);
  // The address is already on screen if the browser can't be opened.
  if (firstRun && hasScreen()) execFile(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], () => {});
}

/**
 * Display server startup information
 */
export function displayServerStartup(options: ServerStartupOptions): void {
  const { host, port, tailscaleIp, tailscaleServe, logger } = options;
  const serverUrl = `http://${host}:${port}`;
  if (process.env.LATTICE_CONSOLE === 'quiet') greet(host, port, options.firstRun === true);
  logger.info(`🚀 Server listening on ${serverUrl}`);
  if (!tailscaleIp) return;
  if (isLoopbackHost(host) && tailscaleServe) {
    const then = tailscaleServe.url ? `, then open ${tailscaleServe.url}` : '';
    logger.info(tailscaleServe.command
      ? `📱 Phone access over Tailscale: run \`${tailscaleServe.command}\`${then} (this server only listens on this machine)`
      : `📱 Phone access over Tailscale: ${tailscaleServe.url ?? 'already served by tailscale serve'}`);
  } else if (!isLoopbackHost(host)) {
    logger.info(`📱 Remote access: http://${tailscaleIp}:${port}`);
  }
}
