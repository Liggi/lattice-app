/** Where the coordinator's words open over a scene, what is marked as new there, and what counts as read. */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { test, expect, worlds, type Lattice } from './lattice';
import type { Locator, Page, TestInfo } from '@playwright/test';

const LONG = Array.from({ length: 12 }, (_, i) => `Marker ${i + 1} is checked, and the path there is dry at every tide of the day.`).join('\n\n');
const TIDES = 'High water on Sunday is at 13:20.', KEY = 'The new key fits on the same page.', COVERS = 'Both covers are ready to compare.';

interface Talking {
  id: string;
  say: (text: string) => Promise<void>;
  /** Taps the coordinator where the balloon over them is. */
  tap: () => Promise<void>;
  putAway: () => Promise<void>;
  talk: Locator;
  list: Locator;
  fresh: Locator;
  line: (text: string) => Locator;
  /** Moves the list as a finger does. */
  drag: (by: number) => Promise<void>;
  top: () => Promise<number>;
  atEnd: () => Promise<boolean>;
  /** Whether the balloon is up, which makes the coordinator a taller thing to press. */
  balloon: () => Promise<boolean>;
}

/** A project seen before, whose first reply has been read, with its words put away. The session is archived from the start. */
async function open(lattice: Lattice, page: Page, world: string, folder: string): Promise<Talking> {
  mkdirSync(folder, { recursive: true });
  const { conversationId: id } = await lattice.call<{ conversationId: string }>('/api/conv/create', {
    archived: true, coordinator: true, provider: 'claude', workingDirectory: folder, message: 'Could you check the Sunday walk again?',
  });
  const say = async (text: string): Promise<void> => {
    await lattice.call(`/api/test/act/${id}`, { say: text, end: true });
    // What has been read is kept as a time, so no two share one.
    await new Promise((after) => { setTimeout(after, 50); });
  };
  await say('I’ll check the crossing.');
  const { character } = await lattice.call<{ character: { startedAt: number } }>(`/api/conv/${id}/character`, undefined, 'GET');
  await page.addInitScript(([conversation, scene, now, startedAt]) => {
    localStorage.setItem(`lattice.began.${conversation}`, startedAt);
    localStorage.setItem(`lattice.scene.${conversation}`, JSON.stringify(scene));
    for (const key of ['seen', 'heard']) localStorage[`lattice.since.${key}.${conversation}`] ??= now;
  }, [id, world, String(Date.now()), String(character.startedAt)] as const);
  await page.goto(`/c/${id}`);
  const host = page.locator('.scene-spot[data-who="0"][data-place]'), talk = page.getByTestId('talk'), list = page.locator('.talk-list');
  await expect(host).toHaveCount(1);
  const balloon = async (): Promise<boolean> => { const { width, height } = (await host.boundingBox())!; return height > width * 1.8; };
  return {
    id, say, talk, list, balloon, fresh: page.locator('.talk-fresh'), line: (text) => page.locator('.talk-line').filter({ hasText: text }),
    tap: async () => {
      await expect(page.locator('.scene-spot[data-who="0"][data-walking]')).toHaveCount(0);
      const { width } = (await host.boundingBox())!;
      await host.click({ position: { x: width / 2, y: 12 } });
      await expect(talk).toBeVisible();
    },
    putAway: async () => { await talk.getByRole('button', { name: 'Put away' }).click(); await expect(talk).toHaveCount(0); },
    drag: (by) => list.evaluate((it, down) => { it.dispatchEvent(new Event('touchmove', { bubbles: true })); it.scrollTop += down; }, by),
    top: () => list.evaluate((it) => it.scrollTop),
    atEnd: () => list.evaluate((it) => it.scrollTop + it.clientHeight >= it.scrollHeight - 10),
  };
}

/** Sends as the user does: with the key, or on a phone the button. */
async function write(page: Page, info: TestInfo, text: string): Promise<void> {
  const box = page.getByRole('textbox').last();
  await box.fill(text);
  if (info.project.name.includes('phone')) await page.getByRole('button', { name: /send/i }).last().click();
  else await box.press('Enter');
}

for (const world of worlds) test.describe(world, () => {
  test('opens at the start of a long new reply, and at the end once it has been read', async ({ lattice, page }, info) => {
    const { say, tap, putAway, fresh, line, drag, atEnd, balloon } = await open(lattice, page, world, info.outputDir);
    await say(LONG);
    await expect.poll(balloon).toBe(true);
    await tap();
    await expect(fresh).toHaveText('New reply');
    await expect(fresh).toBeInViewport({ ratio: 0.9 });
    await expect(page.locator('.talk-line p').filter({ hasText: 'Marker 1 is checked' })).toBeInViewport({ ratio: 0.9 });
    // Closed before its end, it is still new.
    await putAway();
    await expect.poll(balloon).toBe(true);
    await tap();
    await expect(fresh).toBeInViewport({ ratio: 0.9 });
    await drag(5000);
    await expect(fresh).toHaveText('New reply');
    await page.waitForTimeout(100);
    await putAway();
    await expect.poll(balloon).toBe(false);
    await tap();
    await expect(fresh).toHaveCount(0);
    expect(await atEnd()).toBe(true);
  });

  test('closed part way through a new reply, it opens again at the same place, and the reply is new until its end', async ({ lattice, page }, info) => {
    const { say, tap, putAway, fresh, drag, top, balloon } = await open(lattice, page, world, info.outputDir);
    await say(LONG);
    await expect.poll(balloon).toBe(true);
    await tap();
    await expect(fresh).toBeInViewport({ ratio: 0.9 });
    await drag(150);
    const place = await top();
    await page.waitForTimeout(100);
    await putAway();
    await expect.poll(balloon).toBe(true);
    await tap();
    expect(Math.abs(await top() - place)).toBeLessThanOrEqual(2);
    await expect(fresh).toHaveText('New reply');
    await expect(fresh).not.toBeInViewport();
    await drag(5000);
    await page.waitForTimeout(100);
    await putAway();
    await expect.poll(balloon).toBe(false);
  });

  test('marks several from the first, and only those that were in sight are read', async ({ lattice, page }, info) => {
    const { say, tap, putAway, fresh, line, balloon, drag } = await open(lattice, page, world, info.outputDir);
    for (const text of [TIDES, LONG, KEY, COVERS]) await say(text);
    await expect.poll(balloon).toBe(true);
    await tap();
    await expect(fresh).toHaveText('New replies');
    await expect(fresh).toBeInViewport({ ratio: 0.9 });
    await expect(page.locator('.talk-fresh + .talk-line')).toContainText(TIDES);
    await expect(line(COVERS)).not.toBeInViewport();
    await page.waitForTimeout(100);
    await putAway();
    await expect.poll(balloon).toBe(true);
    await tap();
    await expect(page.locator('.talk-fresh + .talk-line')).toContainText('Marker 1 ');
    await expect(fresh).toBeInViewport({ ratio: 0.9 });
    await drag(5000);
    await page.waitForTimeout(100);
    await putAway();
    await expect.poll(balloon).toBe(false);
  });

  test('goes back to where the reader left it while nothing is newer, and to what is new when something is', async ({ lattice, page }, info) => {
    const { say, tap, putAway, fresh, drag, top, balloon } = await open(lattice, page, world, info.outputDir);
    await say(LONG);
    await expect.poll(balloon).toBe(true);
    await tap();
    await drag(5000);
    await page.waitForTimeout(100);
    await drag(-200);
    const place = await top();
    await putAway();
    await tap();
    await expect(fresh).toHaveCount(0);
    // The line over the reply is gone, and the words are where they were.
    expect(Math.abs(await top() - (place - 39))).toBeLessThanOrEqual(2);
    await putAway();
    await say(LONG);
    await expect.poll(balloon).toBe(true);
    await tap();
    await expect(fresh).toBeInViewport({ ratio: 0.9 });
  });

  test('something said below what is being read moves nothing and is still new after', async ({ lattice, page }, info) => {
    const { say, tap, putAway, fresh, top, line, balloon } = await open(lattice, page, world, info.outputDir);
    await say(LONG);
    await expect.poll(balloon).toBe(true);
    await tap();
    const place = await top();
    await say(COVERS);
    await expect(line(COVERS)).toHaveCount(1);
    expect(await top()).toBe(place);
    await expect(fresh).toHaveText('New reply');
    await page.waitForTimeout(100);
    await putAway();
    await expect.poll(balloon).toBe(true);
  });

  test('a waiting question opens as it did, and answers for what came before it', async ({ lattice, page }, info) => {
    const { id, say, tap, putAway, talk, fresh, atEnd, balloon } = await open(lattice, page, world, info.outputDir);
    await say(LONG);
    await say(KEY);
    await lattice.call(`/api/test/ask/${id}`, { question: 'Which cover should go to the printer?', options: ['Blue', 'Green'] });
    await expect(page.locator('.scene-spot[data-bearing=asking]')).toHaveCount(1);
    await tap();
    await expect(fresh).toHaveCount(0);
    await expect(talk.getByRole('button', { name: 'Blue', exact: true })).toBeInViewport({ ratio: 0.9 });
    expect(await atEnd()).toBe(true);
    await talk.getByRole('button', { name: 'Blue', exact: true }).click();
    await expect(page.locator('.scene-spot[data-bearing=asking]')).toHaveCount(0);
    await putAway();
    await expect.poll(balloon).toBe(false);
  });

  test('writing without opening them first starts from what was written', async ({ lattice, page }, info) => {
    const { say, putAway, fresh, line, balloon } = await open(lattice, page, world, info.outputDir);
    await say(LONG);
    await expect.poll(balloon).toBe(true);
    await write(page, info, 'Print the blue one.');
    await expect(line('Print the blue one.')).toBeInViewport({ ratio: 0.9 });
    await expect(fresh).toHaveCount(0);
    await say(COVERS);
    await expect(line(COVERS)).toBeInViewport({ ratio: 0.9 });
    await expect(fresh).toHaveCount(0);
    await page.waitForTimeout(100);
    await putAway();
    await expect.poll(balloon).toBe(false);
  });

  test('a message waits faded over the reply box with no label, and joins the conversation at full strength', async ({ lattice, page }, info) => {
    const { id, line, talk } = await open(lattice, page, world, info.outputDir);
    const waiting = page.locator('.talk-unread .talk-line'), strength = (text: string): Promise<number> => line(text).locator('.talk-yours').evaluate((it) => Number(getComputedStyle(it).opacity));
    await write(page, info, 'Start on the tide table.');
    await expect(line('Start on the tide table.')).toHaveCount(1);
    await expect(waiting).toHaveCount(0);
    // Slow to reach Lattice, it already stands where it will wait.
    let through = (): void => {};
    const held = new Promise<void>((done) => { through = done; });
    await page.route('**/send', async (route) => { await held; await route.continue(); });
    const long = Array.from({ length: 30 }, (_, i) => `Point ${i + 1} goes beside the crossing it belongs to.`).join('\n');
    await write(page, info, long);
    await expect(waiting).toHaveCount(1);
    expect(await strength('Point 30')).toBeLessThan(1);
    const accepted = page.waitForResponse('**/send');
    through();
    await accepted;
    await expect(page.locator('.talk-unread [data-line^="h-"]')).toHaveCount(1);
    expect(await strength('Point 30')).toBeLessThan(1);
    await expect(line('Point 30')).toHaveCount(1);
    expect(await page.locator('.talk-unread').evaluate((it) => Math.abs(it.scrollTop))).toBeLessThanOrEqual(1);
    await expect(talk).not.toContainText(/not read|sending|queued/i);
    await lattice.call(`/api/test/act/${id}`, { read: true });
    await expect(waiting).toHaveCount(0);
    await expect(line('Point 30')).toHaveCount(1);
    await expect.poll(() => strength('Point 30')).toBe(1);
  });

  test('a message Lattice refused leaves the conversation and goes back to the reply box', async ({ lattice, page }, info) => {
    const { line } = await open(lattice, page, world, info.outputDir);
    await write(page, info, 'Start on the tide table.');
    await expect(line('Start on the tide table.')).toHaveCount(1);
    await write(page, info, 'Print a spare too.');
    await expect(page.locator('.talk-unread [data-line^="h-"]')).toHaveCount(1);
    await expect(page.getByTestId('talk-waits')).toHaveCount(0);
    await page.route('**/send', (route) => route.fulfill({ status: 500, json: { error: 'The disk is full' } }));
    await write(page, info, 'And a third.');
    await expect(page.getByRole('alert').filter({ hasText: 'The disk is full' })).toBeVisible();
    await expect(line('And a third.')).toHaveCount(0);
    await expect(page.getByRole('textbox').last()).toHaveText('And a third.');
  });

  test('a message whose delivery failed keeps its warning', async ({ lattice, page }, info) => {
    const { id, line } = await open(lattice, page, world, info.outputDir);
    await write(page, info, 'Start on the tide table.');
    await expect(line('Start on the tide table.')).toHaveCount(1);
    await lattice.call(`/api/test/act/${id}`, { refuse: 'the session was not accepting input' });
    await write(page, info, 'Print a spare too.');
    await expect(page.locator('.talk-unread [data-line^="h-"]')).toHaveCount(1);
    await lattice.call(`/api/test/act/${id}`, { end: true });
    await expect(page.getByTestId('talk-waits')).toContainText('Not delivered');
    await expect(page.getByTestId('talk-waits')).toBeInViewport({ ratio: 0.9 });
  });

  test('a letter stands over the coordinator’s head, and its words keep still while they walk over', async ({ lattice, page }, info) => {
    const { say, tap, talk, list, balloon } = await open(lattice, page, world, info.outputDir);
    await say(LONG);
    await expect.poll(balloon).toBe(true);
    await tap();
    const host = page.locator('.scene-spot[data-who="0"]');
    await expect(page.locator('.scene-spot[data-who="0"][data-walking]')).toHaveCount(1);
    // Past the moment it takes to unfold and for the picture to make room.
    await page.waitForTimeout(500);
    const at = (): Promise<number> => list.locator('p').first().evaluate((it) => it.getBoundingClientRect().top), before = await at();
    await expect(page.locator('.scene-spot[data-who="0"][data-walking]')).toHaveCount(0, { timeout: 10_000 });
    expect(Math.abs(await at() - before)).toBeLessThanOrEqual(3);
    const letter = (await talk.boundingBox())!, them = (await host.boundingBox())!;
    expect(letter.y + letter.height).toBeLessThan(them.y + them.height);
    const point = (await page.locator('.talk-tail').boundingBox())!;
    expect(Math.abs(point.x + point.width / 2 - them.x - them.width / 2)).toBeLessThanOrEqual(3);
  });

  test('a short question stays by the reply box while its answer is read', async ({ lattice, page }, info) => {
    const { say, talk, list } = await open(lattice, page, world, info.outputDir);
    await write(page, info, 'Is the lane dry?');
    await expect(talk).toHaveAttribute('data-phase', 'sent');
    await say(TIDES);
    await expect(talk).toHaveAttribute('data-phase', 'voice');
    await expect(page.locator('.talk-asked')).toHaveText('Is the lane dry?');
    expect((await page.locator('.talk-asked').boundingBox())!.y).toBeGreaterThan((await talk.boundingBox())!.y + (await talk.boundingBox())!.height);
    await expect(list.getByText(TIDES)).toBeInViewport({ ratio: 0.9 });
    await expect(list.getByText('Is the lane dry?')).not.toBeInViewport();
  });

  test('once a question is answered only the answer is over the reply box, with nothing of what was said before behind it', async ({ lattice, page }, info) => {
    const { id, say, tap, talk, list } = await open(lattice, page, world, info.outputDir);
    await lattice.call(`/api/test/ask/${id}`, { question: 'Which cover should go to the printer?', options: ['Blue', 'Green'] });
    await say(COVERS);
    await tap();
    await talk.getByRole('button', { name: 'Blue', exact: true }).click();
    await expect(talk).toHaveAttribute('data-phase', 'sent');
    const inSight = (): Promise<string[]> => list.evaluate((it) => {
      const view = it.getBoundingClientRect();
      return [...it.querySelectorAll<HTMLElement>('.talk-line')].filter((line) => { const { top, bottom } = line.getBoundingClientRect(); return bottom > view.top + 1 && top < view.bottom - 1; }).map((line) => line.innerText.trim());
    });
    await expect.poll(inSight).toEqual(['Blue']);
  });

  test('what was just sent stands whole and still, with nothing to scroll, until its answer comes', async ({ lattice, page, isMobile }, info) => {
    const { id, say, talk, list } = await open(lattice, page, world, info.outputDir);
    await say(LONG);
    const sent = page.locator('.talk-line[data-first]'), waiting = page.locator('.talk-unread');
    /** How much of each is out of sight, and where the message is. */
    const hidden = (it: Locator): Promise<number> => it.evaluate((node) => node.scrollHeight - node.clientHeight);
    const at = async (): Promise<number> => (await sent.boundingBox())!.y;
    // Seven lines on a phone, and three on a desktop.
    await write(page, info, 'There’s still some jank sometimes. When you send a message and you get that clipped bubble at the bottom you can kind of half scroll it, and the messages before it come through one at a time.');
    await expect(talk).toHaveAttribute('data-phase', 'sent');
    await page.waitForTimeout(400);
    expect(await hidden(list)).toBe(0);
    const before = await at();
    await list.evaluate((it) => { it.scrollTop -= 45; });
    if (!isMobile) {
      await sent.hover();
      await page.mouse.wheel(0, -45);
      await page.waitForTimeout(200);
    }
    expect(await at()).toBe(before);
    // Another under it leaves both whole.
    await write(page, info, 'And the new key?');
    await expect(waiting.locator('[data-line^="h-"]')).toHaveCount(1);
    expect(await hidden(list)).toBe(0);
    expect(await hidden(waiting)).toBe(0);
    await lattice.call(`/api/test/act/${id}`, { read: true });
    await expect(waiting).toHaveCount(0);
    await say(TIDES);
    await expect(talk).toHaveAttribute('data-phase', 'voice');
    await expect(list.getByText(TIDES)).toBeInViewport({ ratio: 0.9 });
  });

  test('one too long to show whole scrolls through itself alone, and an answer to several comes into sight', async ({ lattice, page }, info) => {
    const { id, say, talk, list, drag } = await open(lattice, page, world, info.outputDir);
    await say(COVERS);
    const long = Array.from({ length: 40 }, (_, i) => `Point ${i + 1} goes beside its crossing.`).join('\n');
    await write(page, info, long);
    await expect(talk).toHaveAttribute('data-phase', 'sent');
    await expect.poll(() => list.evaluate((it) => it.scrollHeight - it.clientHeight - it.scrollTop)).toBeLessThanOrEqual(1);
    await drag(-5000);
    await expect(list.locator('.talk-line')).toHaveCount(1);
    await expect(list).not.toContainText(COVERS);
    await write(page, info, 'Then print both covers.');
    await lattice.call(`/api/test/act/${id}`, { read: true });
    await expect(page.locator('.talk-unread')).toHaveCount(0);
    await say(TIDES);
    await expect(talk).toHaveAttribute('data-phase', 'voice');
    await expect(list.getByText(TIDES)).toBeInViewport({ ratio: 0.9 });
  });

  test('what was said before is a tap away while an answer is awaited, and the answer leaves it where it is', async ({ lattice, page }, info) => {
    const { say, talk, list, line, drag, top, putAway, tap, balloon } = await open(lattice, page, world, info.outputDir);
    await say(LONG);
    const earlier = talk.getByRole('button', { name: 'Earlier messages' });
    await write(page, info, 'Is the lane dry?');
    await expect(talk).toHaveAttribute('data-phase', 'sent');
    await earlier.click();
    await expect(talk).toHaveAttribute('data-phase', 'voice');
    await expect(list.getByText('Marker 12 is checked')).toBeInViewport({ ratio: 0.9 });
    await drag(-150);
    const place = await top();
    // Put away and opened again, it is where it was left.
    await page.waitForTimeout(100);
    await putAway();
    await tap();
    await expect(talk).toHaveAttribute('data-phase', 'voice');
    expect(Math.abs(await top() - place)).toBeLessThanOrEqual(2);
    await say(COVERS);
    await expect(line(COVERS)).toHaveCount(1);
    expect(Math.abs(await top() - place)).toBeLessThanOrEqual(2);
    await page.waitForTimeout(100);
    await putAway();
    await expect.poll(balloon).toBe(true);
    // Sending goes on from there.
    await write(page, info, 'Print a spare too.');
    await expect(talk).toHaveAttribute('data-phase', 'sent');
    await expect(list.locator('.talk-line')).toHaveCount(1);
  });

  test('what was just sent and what is being done about it are whole over a phone’s keyboard, with a job under them', async ({ lattice, page, isMobile }, info) => {
    test.skip(!isMobile, 'a phone’s keyboard');
    const { id, say, tap, drag, talk, list } = await open(lattice, page, world, info.outputDir), box = page.getByRole('textbox').last();
    // As on an iPhone, where it covers the page without making it any shorter.
    const keyboard = (tall: number): Promise<void> => page.evaluate((by) => {
      const seen = window.visualViewport!;
      Object.defineProperty(seen, 'height', { configurable: true, get: () => window.innerHeight - by });
      seen.dispatchEvent(new Event('resize'));
    }, tall);
    await page.setViewportSize({ width: 430, height: 780 });
    await lattice.call(`/api/conv/${id}/jobs`, { label: 'Checking both covers before printing', managed: true });
    await say(LONG);
    await tap();
    await drag(5000);
    /** By how much the message is cut at the top, and the words under it at the foot. */
    const cut = (): Promise<number[]> => list.evaluate((it) => {
      const view = it.getBoundingClientRect(), top = it.querySelector('[data-first]')!.getBoundingClientRect().top, foot = it.querySelector('.talk-status')!.getBoundingClientRect().bottom;
      return [view.top - top, foot - view.bottom, it.closest('.scene')!.getBoundingClientRect().top - view.top].map((by) => Math.max(0, Math.round(by - 0.5)));
    });
    for (const text of ['Yes, print it.', 'Yes, print the blue one on the heavier paper, and keep the green one for the winter walks we talked about last week.']) {
      await box.focus();
      await keyboard(336);
      await write(page, info, text);
      await expect(talk).toHaveAttribute('data-phase', 'sent');
      for (let i = 0; i < 4; i++) await lattice.call(`/api/test/act/${id}`, { tool: 'Read', input: { file_path: `/atlas/notes/${i}.md` } });
      await expect(page.getByTestId('talk-status')).toHaveText('Researching');
      for (const tall of [336, 300, 380, 0]) {
        await keyboard(tall);
        await expect.poll(cut, `over ${tall} of keyboard`).toEqual([0, 0, 0]);
      }
      await say(COVERS);
    }
  });

  test('made taller, it is as tall again where the reader left off', async ({ lattice, page }, info) => {
    const { say, tap, putAway, talk, list, drag, top, balloon } = await open(lattice, page, world, info.outputDir);
    await say(LONG);
    await expect.poll(balloon).toBe(true);
    await tap();
    const height = (): Promise<number> => list.evaluate((it) => it.clientHeight), short = await height();
    await talk.getByRole('button', { name: 'Taller' }).click();
    await expect.poll(height).toBeGreaterThan(short + 90);
    await page.waitForTimeout(400);
    await drag(60);
    const place = await top();
    await page.waitForTimeout(100);
    await putAway();
    await tap();
    await expect(talk.getByRole('button', { name: 'Smaller' })).toBeVisible();
    expect(Math.abs(await top() - place)).toBeLessThanOrEqual(2);
  });

  test('phone screenshots go in pairs, a picture that comes in late moves nothing, and closing one goes back to the same place', async ({ lattice, page }, info) => {
    const { say, tap, drag, talk, list, balloon } = await open(lattice, page, world, info.outputDir);
    const file = async (name: string, width: number, height: number): Promise<string> => {
      const at = path.join(info.outputDir, name);
      await sharp({ create: { width, height, channels: 3, background: '#2f6f7a' } }).png().toFile(at);
      return at;
    };
    const wide = await file('wide.png', 900, 500), phones = await Promise.all([1, 2, 3].map((n) => file(`phone-${n}.png`, 390, 844)));
    let through = (): void => {};
    const held = new Promise<void>((done) => { through = done; });
    await page.route(/\/api\/images/, async (route) => { await held; await route.continue(); });
    const gallery = (images: object[]): string => `\`\`\`lattice-gallery\n${JSON.stringify({ images })}\n\`\`\``;
    await say(`![The map](${wide})\n\nThe paragraph under the map.\n\n${LONG}\n\n${gallery(phones.map((each, i) => ({ path: each, size: [390, 844], caption: `Phone ${i + 1}` })))}\n\n${gallery([{ path: wide, size: [900, 500], caption: 'Wide' }, { path: phones[0], size: [390, 844], caption: 'Tall' }])}`);
    await expect.poll(balloon).toBe(true);
    await tap();
    await page.waitForTimeout(500);
    const under = list.getByText('The paragraph under the map.'), from = (it: Locator): Promise<number> => it.evaluate((node) => node.getBoundingClientRect().top - node.closest('.talk-list')!.getBoundingClientRect().top);
    await drag(await from(under) - 40);
    const before = await from(under);
    through();
    await expect.poll(() => list.locator('img').first().evaluate((it: HTMLImageElement) => it.naturalWidth)).toBeGreaterThan(0);
    await page.waitForTimeout(200);
    expect(Math.abs(await from(under) - before)).toBeLessThanOrEqual(2);
    const boxes = (n: number) => talk.locator('[data-gallery-block]').nth(n).locator('figure').evaluateAll((all) => all.map((each) => each.getBoundingClientRect()).map(({ left, top }) => ({ left, top })));
    const [a, b, c] = await boxes(0);
    expect(b.top).toBe(a.top);
    expect(b.left).toBeGreaterThan(a.left);
    expect(c.top).toBeGreaterThan(a.top);
    // With one that isn't a phone's they are one under another, as wide as the letter.
    const [d, e] = await boxes(1);
    expect(e.left).toBe(d.left);
    const second = talk.locator('[data-gallery-block]').first().locator('figure img').nth(1);
    await drag(await from(second) - 20);
    await page.waitForTimeout(200);
    const place = await from(second);
    // Where it is, because `click` first scrolls a picture that doesn't fit.
    const spot = (await second.boundingBox())!;
    await page.mouse.click(spot.x + spot.width / 2, spot.y + 40);
    await expect(page.locator('[data-image-viewer]')).toBeVisible();
    await page.locator('[data-image-viewer-close]').click();
    await expect(page.locator('[data-image-viewer]')).toHaveCount(0);
    expect(Math.abs(await from(second) - place)).toBeLessThanOrEqual(1);
  });

  test('nothing flies or unfolds for somebody who asked for less motion', async ({ lattice, page }, info) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const { say, talk, line } = await open(lattice, page, world, info.outputDir);
    await page.evaluate(() => {
      new MutationObserver(() => { if (document.querySelector('.talk-post')) document.body.dataset.flew = ''; }).observe(document.body, { childList: true, subtree: true });
    });
    await write(page, info, 'Is the lane dry?');
    await expect(line('Is the lane dry?')).toHaveCount(1);
    await say(TIDES);
    await expect(talk).toHaveAttribute('data-phase', 'voice');
    expect(await talk.evaluate((it) => getComputedStyle(it).animationName)).toBe('none');
    expect(await page.evaluate(() => 'flew' in document.body.dataset)).toBe(false);
  });
});
