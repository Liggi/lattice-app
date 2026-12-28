import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { Turns } from '../browser/turns';
import { checksTakingTurns, labelOf, readRunning, under } from '../../src/services/infrastructure/usage-record.js';

const running = readRunning(`
    1     0   0   5:02.50  10240 /sbin/launchd
   10     1   0   1:00.00 204800 node server.ts
   20     1   0   0:30.25 102400 node --import loader.mjs /src/process-daemon/index.ts
   30    20   0   0:10.00 102400 claude -p --resume abc
   31    30   5 1-02:03:04 51200 /bin/zsh -c node game.mjs
   40    10   0   0:01.00  51200 /opt/bin/codex app-server
`);

describe('what is using this computer', () => {
  it('reads the time ps gives on a Mac and on Linux', () => {
    expect(running.map(({ pid, cpuSeconds }) => [pid, cpuSeconds])).toEqual([[1, 302.5], [10, 60], [20, 30.25], [30, 10], [31, 93784], [40, 1]]);
  });

  it('has only agents and what they run give way, and never the server or what runs the agents', () => {
    expect([...under(new Set([30, 40]), running, new Set([10, 20]))].sort()).toEqual([30, 31, 40]);
  });

  it('names a program and its script, and none of what it was given', () => {
    expect(labelOf('/usr/local/bin/node --import /x/loader.mjs /src/tools/land.mjs --token=secret')).toBe('node land.mjs');
    expect(labelOf('/usr/bin/curl -H Authorization:secret')).toBe('curl');
    expect(labelOf('/Library/ms-playwright/chromium/chrome --type=renderer')).toBe('test browser');
    expect(labelOf('/Library/ms-playwright/chromium/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing --type=renderer')).toBe('test browser');
    expect(labelOf('bash /Library/ms-playwright/webkit/pw_run.sh --headless')).toBe('test browser');
    expect(labelOf('/bin/zsh -c grep "Chrome for Testing" /Library/ms-playwright/log')).toBe('zsh');
    expect(labelOf('claude -p why is chrome-headless-shell slow')).toBe('claude');
  });

  it('knows which browser checks have a turn', async () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'turns-'));
    try {
      expect([...checksTakingTurns(folder)]).toEqual([]);
      const turns = new Turns(folder);
      turns.startRun({ id: 'run', checkout: '/x', what: 'one check', broad: false });
      const giveBack = await turns.take({ id: 'run', broad: false });
      expect([...checksTakingTurns(folder)]).toEqual([process.pid]);
      giveBack();
      expect([...checksTakingTurns(folder)]).toEqual([]);
    } finally {
      fs.rmSync(folder, { recursive: true, force: true });
    }
  });
});
