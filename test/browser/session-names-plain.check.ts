/** What a session is called on an install where nothing has been set up: no key, and no model that writes names. */
import { mkdirSync } from 'node:fs';
import { test, expect, type Lattice } from './lattice';
import type { Page } from '@playwright/test';

const start = async (lattice: Lattice, folder: string, message: string, more: object = {}): Promise<string> => {
  mkdirSync(folder, { recursive: true });
  return (await lattice.call<{ conversationId: string }>('/api/conv/create', { provider: 'claude', workingDirectory: folder, message, ...more })).conversationId;
};
const card = (page: Page, id: string) => page.getByTestId(`session-mission-${id}`);
const title = (page: Page) => page.getByTestId('conversation-title');

test.beforeEach(({ page }) => {
  test.skip(page.viewportSize()!.width < 640, 'A phone shows one session at a time, without the sidebar');
});

for (const [kind, more] of [['session', {}], ['project', { coordinator: true }]] as const) {
  test(`a ${kind} is named by what was asked while its first turn runs, and after a reload`, async ({ lattice, page }, info) => {
    const id = await start(lattice, info.outputDir, 'Can you write me a small script that sorts holiday photos into folders by month?', more);
    const name = 'Write me a small script that sorts holiday photos';
    await page.goto(`/c/${id}`);
    for (const _ of ['running', 'reloaded']) {
      await expect(card(page, id)).toHaveText(name);
      await expect(title(page)).toHaveText(name);
      await expect(page).toHaveTitle(new RegExp(name));
      await page.screenshot({ path: info.outputPath(`${kind}-${_}.png`) });
      await page.reload();
    }
  });
}

test('an opening that says nothing yet is named by the message that does, and a name given by hand stays', async ({ lattice, page }, info) => {
  const id = await start(lattice, info.outputDir, 'Hi! Can you help me with something?');
  await page.goto(`/c/${id}`);
  await expect(card(page, id)).toHaveText('New session');
  await lattice.call(`/api/test/act/${id}`, { say: 'Of course. What is it?', end: true });
  await lattice.call(`/api/harness/${id}/send`, { input: 'Plan a vegetable garden for a shady balcony.' });
  await expect(card(page, id)).toHaveText('Plan a vegetable garden for a shady balcony');
  await expect(title(page)).toHaveText('Plan a vegetable garden for a shady balcony');
  await lattice.call(`/api/conv/${id}/update`, { customName: 'Balcony' }, 'PUT');
  await lattice.call(`/api/test/act/${id}`, { say: 'Here is a plan.', end: true });
  await lattice.call(`/api/harness/${id}/send`, { input: 'Now list the seeds to buy.' });
  await page.reload();
  await expect(card(page, id)).toHaveText('Balcony');
  await expect(title(page)).toHaveText('Balcony');
});
