/**
 * A question stays in reach while it is open, however much has been written
 * since: the page loads only the newest hundred events, and one asked before
 * those used to show in Inbox and nowhere in its own conversation.
 */
import { test, expect } from '@playwright/test';

const BASE_URL = `http://localhost:${process.env.TEST_PORT ?? '4200'}`;

async function post(path: string, body: unknown = {}) {
  const response = await fetch(`${BASE_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${path} failed: ${await response.text()}`);
  return response.json() as Promise<Record<string, unknown>>;
}

test('an open question from before the loaded events is held over the reply box, and leads to its card', async ({ page }) => {
  await post('/api/test/reset');
  const id = (await post('/api/test/seed-conversation', { provider: 'claude', coordinator: true })).conversationId as string;
  const inject = (role: string, content: string, extra?: object) => post('/api/test/inject-message', { sessionId: id, role, content, extra });
  await inject('question', 'Which cover should the map have?', {
    shownAtOnce: true, requestKind: 'decision', options: [{ label: 'Plain', consequence: 'Keeps it cheap' }, { label: 'Photo', consequence: 'Shows the coast' }],
  });
  for (let i = 0; i < 150; i++) await inject('assistant', `Step ${i} of the map.`);

  await page.goto(`/c/${id}`);
  await expect(page.getByText('Step 149 of the map.')).toBeAttached({ timeout: 15000 });
  await page.getByTestId('open-question-jump').click();
  await expect(page.getByRole('button', { name: /Photo/ })).toBeInViewport();
});
