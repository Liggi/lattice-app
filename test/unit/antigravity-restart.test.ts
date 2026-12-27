import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';

// A terminal sends Ctrl-C to the foreground process group. The stand-in does
// what agy 1.6.4 does: a signal makes it answer the open prompt `end_turn` and
// exit 0, which would be recorded as a finished turn and never carried on.
it.skipIf(process.platform === 'win32')('leaves an Antigravity turn open through Ctrl-C, and agy goes with the server', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lattice-agy-restart-'));
  const log = join(dir, 'agy.log');
  try {
    writeFileSync(join(dir, 'agy'), `#!${process.execPath}
      const note = (text) => require('node:fs').appendFileSync(${JSON.stringify(log)}, text + '\\n');
      const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\\n');
      let prompt;
      process.on('SIGINT', () => { note('signal'); send({ id: prompt, result: { stopReason: 'end_turn' } }); process.exit(0); });
      process.stdin.on('end', () => { note('stdin closed'); process.exit(0); });
      require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
        const { id, method } = JSON.parse(line);
        if (method !== 'session/prompt') return send({ id, result: { sessionId: 's1' } });
        prompt = id;
        send({ method: 'session/update', params: { update: { sessionUpdate: 'tool_call', toolCallId: 't1', name: 'run_command', args: { CommandLine: 'sleep 50' } } } });
      });
    `, { mode: 0o700 });
    const script = `
      import { AntigravityProcessAdapter } from './src/harness/antigravity-process-adapter.ts';
      const handle = await new AntigravityProcessAdapter().spawn({ prompt: 'work', cwd: ${JSON.stringify(dir)} });
      const interrupted = new Promise((resolve) => process.once('SIGINT', resolve));
      for await (const raw of handle.stdout) {
        const line = JSON.parse(raw);
        if (line.type === 'result') process.exit(2);
        if (line.type !== 'assistant') continue;
        process.kill(-process.pid, 'SIGINT');
        await interrupted;
        // As long as the server's own shutdown usually takes: agy answers a signal within milliseconds.
        setTimeout(() => process.exit(handle.alive ? 0 : 3), 300);
      }
    `;
    const result = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', script], {
      detached: true,
      timeout: 10000,
      encoding: 'utf8',
      env: { HOME: dir, PATH: dir, NODE_ENV: 'test', LATTICE_AGY_BIN: join(dir, 'agy') },
    });
    expect(result.status, result.stderr || result.error?.message).toBe(0);
    // agy notices a moment after the server has gone.
    await vi.waitFor(() => expect(readFileSync(log, 'utf8')).toBe('stdin closed\n'), 5000);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 15000);
