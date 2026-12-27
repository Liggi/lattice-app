import { afterEach, expect, it, vi } from 'vitest';
import { runAskCommand } from '../../src/cli/ask-command.js';

vi.mock('../../src/cli/session-commands.js', () => ({ readServerAddress: () => ({ host: 'localhost', port: 1234 }) }));
vi.mock('../../src/cli/server-auth.js', () => ({ serverAuthHeaders: () => ({}) }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each([
  ['Spend up to an estimated /bin/zsh.25?'],
  ['Run it?', '--context', 'Estimated cost (~bash.50).'],
  ['Run it?', '--metric', 'Cost=/opt/homebrew/bin/bash.01'],
])('blocks a shell-expanded amount before posting %s', async (...args) => {
  const post = vi.fn();
  vi.stubGlobal('fetch', post);
  const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  vi.spyOn(process, 'exit').mockImplementation(() => { throw new Error('exit'); });
  await expect(runAskCommand([...args, '--session', 'test'])).rejects.toThrow('exit');
  expect(stderr).toHaveBeenCalledWith(expect.stringContaining('single quotes'));
  expect(post).not.toHaveBeenCalled();
});

it('passes literal prices and shell names through unchanged', async () => {
  const post = vi.fn().mockResolvedValue(Response.json({}));
  vi.stubGlobal('fetch', post);
  vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  const question = 'Spend $0.25 to test /bin/zsh and check zsh.1?';
  await runAskCommand([question, '--session', 'test', '--option', 'Run', '--because', 'Start', '--option', 'Skip', '--because', 'Stop']);
  expect(JSON.parse(post.mock.calls[0][1].body).question).toBe(question);
});

it('directs an access request without choices to chat before posting', async () => {
  const post = vi.fn();
  vi.stubGlobal('fetch', post);
  const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  vi.spyOn(process, 'exit').mockImplementation(() => { throw new Error('exit'); });
  await expect(runAskCommand(['Can you sign in?', '--session', 'test', '--kind', 'access'])).rejects.toThrow('exit');
  expect(stderr).toHaveBeenCalledWith(expect.stringContaining('directly in your chat reply'));
  expect(post).not.toHaveBeenCalled();
});

it('passes on what the server says about a card that went up', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ id: 'a', replaced: null, notes: ['This card names no project thread.'] })));
  const stdout = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  await runAskCommand(['Run it?', '--session', 'test', '--option', 'Run', '--because', 'Start', '--option', 'Skip', '--because', 'Stop']);
  expect(stdout).toHaveBeenCalledWith(expect.stringContaining('\nThis card names no project thread.\n'));
});
