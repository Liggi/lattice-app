import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';

// A terminal sends Ctrl-C to the foreground process group. Run a private group
// with a stand-in for the Codex stdio server. A child exit during the grace
// period would be recorded as a failed turn and suppress boot recovery.
it.skipIf(process.platform === 'win32')('keeps Codex alive through SIGINT until the server exits', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lattice-codex-restart-'));
  try {
    writeFileSync(join(dir, 'codex'), `#!${process.execPath}
      require('node:readline').createInterface({input:process.stdin}).on('line', line => {
        const {id} = JSON.parse(line);
        if (id != null) console.log(JSON.stringify({id, result:{}}));
      });
    `, { mode: 0o700 });
    const script = `
      import { getCodexAppServerClient, shutdownAllCodexAppServerClients } from './src/services/process/codex-app-server-client.ts';
      import { ConfigService } from './src/services/infrastructure/config-service.ts';
      await ConfigService.getInstance().initialize();
      const client = getCodexAppServerClient('test', process.cwd(), { coordinator: true });
      process.once('exit', shutdownAllCodexAppServerClients);
      client.once('exit', () => process.exit(2));
      await client.ensureStarted();
      const interrupted = new Promise(resolve => process.once('SIGINT', resolve));
      process.kill(-process.pid, 'SIGINT');
      await interrupted;
      await client.listThreads();
      process.exit(0);
    `;
    const result = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', script], {
      detached: true,
      timeout: 6000,
      encoding: 'utf8',
      env: { HOME: dir, PATH: dir, NODE_ENV: 'test' },
    });
    expect(result.status, result.stderr || result.error?.message).toBe(0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 10000);
