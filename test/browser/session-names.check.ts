/** What a session is called while it starts, in a sidebar that stays open and is never reloaded. */
import { mkdirSync } from 'node:fs';
import { test, expect, type Lattice } from './lattice';
import type { Page } from '@playwright/test';

/** What the model would answer. Tests share a server, so each has words of its own. */
const RULES = [
  { when: 'night ferry', name: 'Label the night ferry on the map' },
  { when: 'caches the tide tables', name: 'Review the tide table cache' },
  { when: 'pull/77', name: 'Review pull request 77', topicUnclear: true },
  { when: 'moves the lighthouse', name: 'Move the lighthouse on the map' },
  { when: 'I meant the colours', name: 'Pick tide table colours' },
  { when: 'slow harbour page', name: 'Speed up the harbour page', afterMs: 2500 },
  { when: 'and its photos', name: 'Shrink the harbour photos' },
  { when: 'old signposts', name: 'Paint the signposts again', afterMs: 2500 },
];

const start = async (lattice: Lattice, folder: string, message: string, more: object = {}): Promise<string> => {
  mkdirSync(folder, { recursive: true });
  return (await lattice.call<{ conversationId: string }>('/api/conv/create', { provider: 'claude', workingDirectory: folder, message, ...more })).conversationId;
};
const card = (page: Page, id: string) => page.getByTestId(`session-mission-${id}`);

test.beforeEach(async ({ lattice, page }, info) => {
  test.skip(page.viewportSize()!.width < 640, 'A phone shows one session at a time, without the sidebar');
  await lattice.call('/api/test/names', { rules: RULES });
  // A session already open, so that the one the test starts reaches a sidebar that is showing.
  const open = await start(lattice, info.outputDir, 'Hello.', { coordinator: true });
  await page.goto(`/c/${open}`);
  await expect(page.getByTestId(`session-${open}`)).toHaveCount(1);
});

test('a clear first message names it while its first turn runs', async ({ lattice, page }, info) => {
  const id = await start(lattice, info.outputDir, 'Label the night ferry on the map.');
  await expect(card(page, id)).toHaveText('Label the night ferry on the map');
});

test('a link is named once the agent has said what it is, and again when the user clarifies', async ({ lattice, page }, info) => {
  const id = await start(lattice, info.outputDir, 'Can you look at this? https://example.com/pull/482');
  await expect(card(page, id)).toHaveText('Pull request #482');
  await lattice.call(`/api/test/act/${id}`, { say: 'This change caches the tide tables.', end: true });
  await expect(card(page, id)).toHaveText('Review the tide table cache');
  await lattice.call(`/api/harness/${id}/send`, { input: 'I meant the colours in it.' });
  // Its turn is still running.
  await expect(card(page, id)).toHaveText('Pick tide table colours');
});

test('a label for a link becomes its topic while the agent works on in silence', async ({ lattice, page }, info) => {
  const id = await start(lattice, info.outputDir, 'Please review https://example.com/pull/77');
  await expect(card(page, id)).toHaveText('Review pull request 77');
  await lattice.call(`/api/test/act/${id}`, { say: 'I’ll open it.' });
  await lattice.call(`/api/test/act/${id}`, { say: 'It moves the lighthouse to the right bay.' });
  await lattice.call(`/api/test/act/${id}`, { tool: 'Bash', input: { command: 'npm test' }, open: true });
  await expect(card(page, id)).toHaveText('Move the lighthouse on the map', { timeout: 14_000 });
});

test('a message sent while the first is being read is read too', async ({ lattice, page }, info) => {
  const id = await start(lattice, info.outputDir, 'The slow harbour page needs work.');
  await lattice.call(`/api/test/act/${id}`, { say: 'Looking.', end: true });
  await lattice.call(`/api/harness/${id}/send`, { input: 'The page and its photos, I think.' });
  await expect(card(page, id)).toHaveText('Shrink the harbour photos');
});

test('a name given by hand while a name is being written stays', async ({ lattice, page }, info) => {
  const id = await start(lattice, info.outputDir, 'Redraw the old signposts.');
  // The words of the request, until the model has answered.
  await expect(card(page, id)).toHaveText('Redraw the old signposts');
  await lattice.call(`/api/conv/${id}/update`, { customName: 'Signs by hand' }, 'PUT');
  const written = async () => (await lattice.call<{ context: { mission: string } | null }>(`/api/conv/${id}/insights?quick=true`, undefined, 'GET')).context?.mission;
  await expect.poll(written).toBe('Paint the signposts again');
  await page.waitForTimeout(1500);
  await expect(card(page, id)).toHaveText('Signs by hand');
});

test('a project takes the name its coordinator gives it during a turn', async ({ lattice, page }, info) => {
  const id = await start(lattice, info.outputDir, 'Label the night ferry, as a project.', { coordinator: true });
  await expect(card(page, id)).toHaveText('Label the night ferry on the map');
  await page.getByTestId(`session-${id}`).click();
  await expect(page.getByTestId('conversation-title')).toHaveText('Label the night ferry on the map');
  await lattice.call(`/api/conv/${id}/project/note`, { kind: 'outcome', text: 'A pocket map of every ferry on the coast.', name: 'Coast ferry map' });
  await expect(card(page, id)).toHaveText('Coast ferry map');
  await expect(page.getByTestId('conversation-title')).toHaveText('Coast ferry map');
  await expect(page).toHaveTitle('Lattice · Coast ferry map');
  // A smaller task later on renames nothing.
  await lattice.call(`/api/test/act/${id}`, { say: 'Done.', end: true });
  await lattice.call(`/api/harness/${id}/send`, { input: 'I meant the colours too.' });
  await page.waitForTimeout(1500);
  await expect(card(page, id)).toHaveText('Coast ferry map');
});
