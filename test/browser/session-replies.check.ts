/** Quick replies in a session's transcript: when they are there, what is sent and to which message, and that going ahead takes two different presses. */
import { mkdirSync } from 'node:fs';
import { test, expect } from './lattice';

const LONG = `I moved the booking page over and ran it against last month's bookings. It works, with two things worth knowing first.

1. **Three bookings have no phone number.** They came in through the old form, which let you skip it. I kept them as they are and the page shows "No phone number" beside the name.
2. **The confirmation email still has the old address.** That text is in \`templates/confirm.html\`, which the shop's own site uses as well, so changing it changes both.

| Page | Before | After |
| --- | --- | --- |
| Bookings | 4.1 s | 0.9 s |
| Calendar | 2.8 s | 0.7 s |

I can change the address in the email and put the new page live. Anyone part-way through a booking when it switches over would have to start again, and going back is one command.`;

test('answer the last message, and go once there is something newer', async ({ lattice, page }, info) => {
  mkdirSync(info.outputDir, { recursive: true });
  const { conversationId: id } = await lattice.call<{ conversationId: string }>('/api/conv/create', {
    archived: true, provider: 'claude', workingDirectory: info.outputDir, message: 'Can you move the booking page to the new site? Check it with real bookings before anything goes live.',
  });
  const act = (step: object): Promise<unknown> => lattice.call(`/api/test/act/${id}`, step);
  const posted: Array<{ input: string; quickReplyTo?: string }> = [];
  page.on('request', (request) => { if (request.method() === 'POST' && request.url().endsWith(`/api/harness/${id}/send`)) posted.push(request.postDataJSON() as typeof posted[number]); });
  const row = page.getByTestId('quick-reply-row'), list = page.getByTestId('message-list');
  const button = (name: string) => row.getByRole('button', { name, exact: true });

  await page.goto(`/c/${id}`);
  await act({ say: LONG });
  await expect(list).toContainText('going back is one command');
  await expect(row).toHaveCount(0);
  await act({ end: true });
  await expect(row).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await list.evaluate((it) => { it.scrollTop = it.scrollHeight; });
  await page.screenshot({ path: info.outputPath('replies.png') });

  // The same place pressed again takes it back.
  const size = await row.boundingBox(), go = (await button('Go ahead').boundingBox())!;
  const middle = [go.x + go.width / 2, go.y + go.height / 2] as const;
  await page.mouse.click(...middle);
  await expect(button('Send “Go ahead”')).toBeVisible();
  expect(await row.boundingBox()).toEqual(size);
  await page.mouse.move(2, 2);
  await page.screenshot({ path: info.outputPath('confirming.png') });
  await page.mouse.click(...middle);
  await expect(button('What’s next?')).toBeVisible();
  expect(posted).toEqual([]);

  await button('Go ahead').click();
  await button('Send “Go ahead”').click();
  await expect(row).toHaveCount(0);
  await expect.poll(() => posted.length).toBe(1);
  expect(posted[0]).toMatchObject({ input: 'Go ahead', quickReplyTo: expect.stringMatching(/^h-/) });
  const { events } = await lattice.call<{ events: Array<{ type: string; data: { text?: string } }> }>(`/api/harness/${id}/history?before=9007199254740991&limit=200`, undefined, 'GET');
  expect(events.filter(({ type }) => type === 'input:sent').at(-1)!.data.text).toContain('confirmed it as permission');

  await act({ say: 'It is live.', end: true });
  await expect(row).toBeVisible();
  await button('Show me').click();
  await expect.poll(() => posted.map(({ input }) => input)).toEqual(['Go ahead', 'Show me']);
});
