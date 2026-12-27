/** Answering on the letter: typing in the field at its foot, the quick replies over it, and quoting. What is sent and to which message, how permission is confirmed, and that no repeated tap sends. */
import { mkdirSync } from 'node:fs';
import type { Locator, Page, TestInfo } from '@playwright/test';
import { goToView, test, expect, worlds, type Lattice } from './lattice';

const PROPOSAL = 'The high tide cuts off the beach route after lunch. I can move the walk to the morning and put the café stop at the end.';
const DRAFT = 'Can we still stop at the lighthouse?';

async function begin(lattice: Lattice, page: Page, world: string, info: TestInfo, words = PROPOSAL) {
  mkdirSync(info.outputDir, { recursive: true });
  const { conversationId: id } = await lattice.call<{ conversationId: string }>('/api/conv/create', {
    archived: true, coordinator: true, provider: 'claude', workingDirectory: info.outputDir, message: 'Does the coast walk still work on Sunday?',
  });
  await lattice.call(`/api/test/describe/${id}`, { name: 'Sunday on the coast' });
  const say = async (text: string): Promise<void> => { await lattice.call(`/api/test/act/${id}`, { say: text, end: true }); };
  await say(words);
  const { character } = await lattice.call<{ character: { startedAt: number } }>(`/api/conv/${id}/character`, undefined, 'GET');
  await page.addInitScript(([conversation, scene, startedAt]) => {
    localStorage.setItem(`lattice.began.${conversation}`, startedAt);
    localStorage.setItem(`lattice.scene.${conversation}`, JSON.stringify(scene));
    for (const key of ['seen', 'heard']) localStorage[`lattice.since.${key}.${conversation}`] ??= String(Date.now());
  }, [id, world, String(character.startedAt)] as const);
  const posted: Array<{ input: string; quickReplyTo?: string }> = [];
  page.on('request', (request) => { if (request.method() === 'POST' && request.url().endsWith(`/api/harness/${id}/send`)) posted.push(request.postDataJSON() as typeof posted[number]); });
  const touch = info.project.name.includes('phone'), talk = page.getByTestId('talk');
  const press = (it: Locator): Promise<void> => (touch ? it.tap() : it.click());
  const pressAt = (x: number, y: number): Promise<void> => (touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
  const button = (name: string): Locator => talk.getByRole('button', { name, exact: true });
  const still = async (): Promise<void> => {
    await expect(page.locator('.scene-spot[data-who="0"][data-walking]')).toHaveCount(0);
    await expect.poll(() => talk.evaluate(async (it) => {
      const from = JSON.stringify(it.getBoundingClientRect());
      await new Promise((after) => { setTimeout(after, 200); });
      return JSON.stringify(it.getBoundingClientRect()) === from;
    })).toBe(true);
  };
  const open = async (): Promise<void> => {
    const host = page.locator('.scene-spot[data-who="0"][data-place]');
    await expect(host).toHaveCount(1);
    await expect(page.locator('.scene-spot[data-who="0"][data-walking]')).toHaveCount(0);
    if (!await talk.isVisible()) await press(host);
    await expect(talk).toBeVisible();
    await still();
  };
  /** What the agent has been sent, with what the server put in front. */
  const received = async (): Promise<string[]> => {
    const { events } = await lattice.call<{ events: Array<{ type: string; data: { text?: string } }> }>(`/api/harness/${id}/history?before=9007199254740991&limit=200`, undefined, 'GET');
    return events.filter(({ type }) => type === 'input:sent').map(({ data }) => data.text ?? '').slice(1);
  };
  const shoot = async (name: string): Promise<void> => {
    if (!touch) await page.mouse.move(2, 2);
    await page.evaluate(() => document.fonts.ready);
    await still();
    await page.screenshot({ path: info.outputPath(`${world}-${name}.png`) });
  };
  await page.goto(`/c/${id}`);
  await open();
  return { id, talk, say, posted, press, pressAt, button, still, open, received, shoot, quick: talk.getByRole('textbox', { name: /^Reply to / }), go: page.locator('.quick-go'), box: page.locator('[data-composer-box] [role=textbox]').last() };
}

/** How far along and down a button: its middle, and just inside its edges, clear of the round corners. */
const POINTS = [[0.5, 0.5], [0, 0.5], [1, 0.5], [0.9, 0], [0.9, 1]];
async function pointOn(it: Locator, i: number): Promise<{ x: number; y: number }> {
  const { x, y, width, height } = (await it.boundingBox())!, [along, down] = POINTS[i];
  const inside = (length: number, part: number): number => Math.min(length - 1, Math.max(1, length * part));
  return { x: x + inside(width, along), y: y + inside(height, down) };
}

for (const world of worlds) test.describe(world, () => {
  test('a reply half written and a message half written each stay their own from one view to another', async ({ lattice, page }, info) => {
    const { posted, press, open, say, shoot, quick, box } = await begin(lattice, page, world, info);
    const reply = 'Keep the café stop, but earlier.', home = world === 'moon' ? 'Moon' : 'Harbour';
    await box.fill(DRAFT);
    await box.blur();
    await press(quick);
    await quick.fill(reply);
    await quick.blur();
    for (const view of ['Board', 'Classic', world === 'moon' ? 'Harbour' : 'Moon', 'Board', home] as const) {
      await goToView(page, view);
      await expect(page.getByTestId('project-board')).toHaveCount(view === 'Board' ? 1 : 0);
      await expect(box).toHaveText(DRAFT);
      if (view === 'Board' || view === 'Classic') continue;
      await expect(page.getByTestId('scene')).toHaveAttribute('data-world', view.toLowerCase());
      await open();
      await expect(quick).toHaveValue(reply);
    }
    await shoot('both-drafts');
    await quick.press('Enter');
    await expect.poll(() => posted.map(({ input }) => input)).toEqual([reply]);
    await expect(box).toHaveText(DRAFT);
    await goToView(page, 'Board');
    await expect(box).toHaveText(DRAFT);
    // Its next words have a field of their own under them.
    await say('The café stop is at eleven now.');
    await goToView(page, home);
    await open();
    await expect(quick).toHaveValue('');
  });

  test('a reply goes at once to the message it is under, and the draft stays', async ({ lattice, page }, info) => {
    const { talk, posted, press, button, open, received, shoot, quick, box } = await begin(lattice, page, world, info);
    await box.fill(DRAFT);
    await box.blur();
    const message = await talk.locator('[data-message-id]').last().getAttribute('data-message-id');
    await shoot('rest');
    await press(quick);
    await shoot('choices');
    await press(button('Sounds good'));
    await expect(page.locator('.talk-yours').filter({ hasText: 'Sounds good' })).toBeVisible();
    await expect.poll(received).toHaveLength(1);
    const [sent] = await received();
    expect(sent).toContain('gives no permission');
    expect(sent).toMatch(/\nSounds good$/);
    expect(posted).toEqual([{ input: 'Sounds good', quickReplyTo: message }]);
    await expect(talk).not.toContainText('From the server');
    await expect(button('Sounds good')).toHaveCount(0);
    await expect(box).toHaveText(DRAFT);
    await expect(box).toBeVisible();
    await expect(box).not.toBeFocused();
    await shoot('sent');
    await lattice.call(`/api/test/act/${page.url().split('/c/')[1]}`, { say: 'Good. I’ll hold the change until you say.', end: true });
    await expect(talk).toContainText('hold the change');
    await open();
    await expect(quick).toBeVisible();
  });

  test('going ahead is confirmed, and is for the message it was opened under', async ({ lattice, page }, info) => {
    const { talk, say, posted, press, button, still, received, shoot, quick, go } = await begin(lattice, page, world, info);
    await press(quick);
    await still();
    await press(go);
    await expect(talk.getByText(/^Give .+ permission to proceed\?$/)).toBeVisible();
    await expect(talk.getByText('put the café stop at the end')).toBeInViewport({ ratio: 0.95 });
    await shoot('permission');
    await page.waitForTimeout(550);
    await press(button('Cancel'));
    await page.waitForTimeout(550);
    await still();
    await press(go);
    await say('The café has just said it will close early on Sunday.');
    await expect(talk).toContainText('close early');
    await expect(button('Send “Go ahead”')).toHaveCount(0);
    expect(posted).toEqual([]);
    await still();
    await press(quick);
    await still();
    await press(go);
    await still();
    await press(button('Send “Go ahead”'));
    await expect.poll(received).toHaveLength(1);
    const [sent] = await received();
    expect(sent).toContain('ends:\nThe café has just said it will close early on Sunday.');
    expect(sent).toContain('confirmed it as permission');
    expect(posted).toHaveLength(1);
  });

  test('one that is too late, refused or lost says so, and can be sent again', async ({ lattice, page }, info) => {
    const { id, say, press, button, still, received, shoot, quick, box, posted } = await begin(lattice, page, world, info);
    await box.fill(DRAFT);
    await box.blur();
    const alert = page.locator('.talk-refused'), sends = `**/api/harness/${id}/send`;
    // Something newer is said while it is on its way.
    let next: 'late' | 'lost' | null = 'late';
    // There all along: one that is taken away can leave the page's next request waiting for good.
    await page.route(sends, async (route) => {
      const how = next;
      next = null;
      if (how === 'late') await say('The ferry is off, so the walk can’t start in town.');
      await (how === 'lost' ? route.abort() : route.continue());
    });
    await press(quick);
    await still();
    await press(button('Sounds good'));
    await expect(alert).toHaveText('“Sounds good” wasn’t sent, because there is a newer message than the one it answers.');
    await shoot('too-late');
    expect(await received()).toEqual([]);
    // The newer message is below what was being read, and has to be read first.
    const down = button('Further down');
    const toEnd = async (): Promise<void> => { await expect(async () => { if (await down.isVisible()) await press(down); await expect(down).toHaveCount(0, { timeout: 500 }); }).toPass(); };
    await toEnd();
    next = 'lost';
    await still();
    await press(quick);
    await still();
    await press(button('Show me'));
    // The page asks the server what came of it first, which can take a while on a busy machine.
    await expect(alert).toContainText('may have been sent', { timeout: 15_000 });
    expect(await received()).toEqual([]);
    await still();
    await toEnd();
    await still();
    await press(quick);
    await still();
    await press(button('Show me'));
    await expect.poll(received).toHaveLength(1);
    await expect(alert).toHaveCount(0);
    await expect(box).toHaveText(DRAFT);
    expect(posted).toHaveLength(3);
  });

  for (const width of [320, 390]) test(`pressing the same place again never sends, ${width} wide on a phone`, async ({ lattice, page, isMobile }, info) => {
    test.setTimeout(90_000);
    const { talk, posted, press, pressAt, still, button, quick, go, box, shoot } = await begin(lattice, page, world, info);
    if (!isMobile) test.skip(width === 390, 'The same on a desktop');
    else await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
    /** Past the time in which a second press is taken for the first. */
    const later = async (): Promise<void> => { await page.waitForTimeout(550); await still(); };
    /** With the choices closed already, Escape would put the letter away. */
    const shut = async (): Promise<void> => { const quote = page.getByRole('button', { name: 'Cancel reply' }); if (await quote.isVisible()) await press(quote); if (await talk.getByRole('status').isVisible()) await press(button('Cancel')); if (await page.locator('.quick').isVisible()) await page.keyboard.press('Escape'); await expect(page.locator('.quick')).toHaveCount(0); };
    const typed = 'Could it start from the station?';
    const quoting = page.getByRole('button', { name: 'Cancel reply' });
    await box.fill(DRAFT);
    await box.blur();
    // Empty, and with a reply that was begun and left.
    for (let i = 0; i < POINTS.length * 2; i++) {
      if (i === POINTS.length) { await quick.fill(typed); await shut(); }
      // With something to send, a finger on its right edge is on Send.
      if (i === POINTS.length + 2) continue;
      await later();
      const at = await pointOn(quick, i % POINTS.length);
      await pressAt(at.x, at.y);
      await page.waitForTimeout(30);
      await pressAt(at.x, at.y);
      await later();
      // Two taps in quick succession are one: the field is open, with what was in it, and nothing else was pressed.
      const kept = i < POINTS.length ? '' : typed;
      await expect(quoting).toHaveCount(0);
      await expect(quick).toHaveValue(kept);
      await expect(quick).toBeFocused();
      await expect(button('Sounds good')).toBeVisible();
      await pressAt(at.x, at.y);
      await later();
      expect(posted, `Reply, at ${at.x}, ${at.y}`).toEqual([]);
      // Where there is height enough it is the field that is there still, and the choices over it are as they were.
      // On a very short screen the letter moves, and the row that sends nothing can be there, so that a sentence is quoted.
      if (await page.evaluate(() => document.querySelector('.scene')!.clientHeight >= 400)) await expect(button('Sounds good')).toBeVisible();
      await shut();
      await expect(quick).toHaveValue(kept);
      await expect(box).toHaveText(DRAFT);
    }
    for (let i = 0; i < POINTS.length; i++) {
      await later();
      await press(quick);
      await later();
      if (i === 0) await shoot(`choices-${width}`);
      const at = await pointOn(go, i);
      await pressAt(at.x, at.y);
      await expect(button('Send “Go ahead”')).toBeInViewport({ ratio: 1 });
      await later();
      if (i === 0) await shoot(`permission-${width}`);
      await pressAt(at.x, at.y);
      await later();
      expect(posted, `Go ahead, at ${at.x}, ${at.y}`).toEqual([]);
      await shut();
    }
  });

  test('what is typed on the letter is sent from there, and each of the two boxes keeps its own draft', async ({ lattice, page, isMobile }, info) => {
    const { id, talk, posted, press, button, still, received, shoot, quick, box, open } = await begin(lattice, page, world, info), typed = 'Could it start from the station instead?', send = button('Send reply');
    await expect(page.getByText('Send a message', { exact: true })).toBeVisible();
    await box.fill(DRAFT);
    await box.blur();
    await press(quick);
    await expect(quick).toBeFocused();
    await expect(button('Sounds good')).toBeInViewport({ ratio: 1 });
    await expect(send).toBeDisabled();
    await page.keyboard.type(typed);
    await expect(quick).toHaveValue(typed);
    await expect(button('Sounds good')).toBeVisible();
    await shoot('typing');
    await page.keyboard.press('Escape');
    await expect(button('Sounds good')).toHaveCount(0);
    await expect(talk).toBeVisible();
    // Quoting is still there, in the reply box, and leaves this.
    await page.waitForTimeout(550);
    await press(quick);
    await still();
    await press(button('Quote a sentence'));
    await press(talk.getByText('I can move the walk'));
    await expect(page.locator('.reply-quote')).toBeVisible();
    await expect(box).toBeFocused();
    await press(page.getByRole('button', { name: 'Back to draft' }));
    await expect(quick).toHaveValue(typed);
    expect(posted).toEqual([]);
    // Lost on the way, it is still there.
    await page.waitForTimeout(550);
    await press(quick);
    await still();
    let lose = true;
    await page.route(`**/api/harness/${id}/send`, (route) => {
      const lost = lose;
      lose = false;
      return lost ? route.abort() : route.continue();
    });
    await press(send);
    await expect(page.locator('.talk-refused')).toContainText('may have been sent', { timeout: 15_000 });
    await expect(quick).toHaveValue(typed);
    await page.waitForTimeout(550);
    if (isMobile) await press(send);
    else { await quick.focus(); await page.keyboard.press('Enter'); }
    await expect.poll(received).toEqual([typed]);
    expect(posted.map(({ quickReplyTo }) => quickReplyTo)).toEqual([undefined, undefined]);
    await expect(box).toHaveText(DRAFT);
    await expect(box).toBeVisible();
    await shoot('typed');
    await lattice.call(`/api/test/act/${id}`, { say: 'It can. The station is ten minutes nearer.', end: true });
    await expect(talk).toContainText('ten minutes nearer');
    await expect(quick).toHaveValue('');
    // One that is left is there after a reload, and so is the other.
    await still();
    await quick.fill('Then let’s');
    await page.reload();
    await open();
    await expect(quick).toHaveValue('Then let’s');
    await expect(box).toHaveText(DRAFT);
  });

  test('they are there while the coordinator works, and going ahead is for the words that were there', async ({ lattice, page }, info) => {
    const { id, talk, posted, press, button, still, shoot, quick, go } = await begin(lattice, page, world, info);
    await lattice.call(`/api/test/act/${id}`, { tool: 'Read', input: { file_path: '/atlas/tides.md' } });
    await press(quick);
    await still();
    await expect(button('What’s next?')).toBeVisible();
    await press(go);
    await expect(button('Send “Go ahead”')).toBeVisible();
    await lattice.call(`/api/test/act/${id}`, { say: 'Or I can leave it as it is and drop the café.' });
    await expect(talk).toContainText('drop the café');
    await expect(button('Send “Go ahead”')).toHaveCount(0);
    await shoot('working');
    expect(posted).toEqual([]);
  });

  test('they are there when the user last wrote longer ago than the page has loaded, and stay as more is said', async ({ lattice, page }, info) => {
    test.setTimeout(120_000);
    const { id, talk, say, posted, press, button, open, shoot, still, quick } = await begin(lattice, page, world, info);
    // Agents’ reports and what the coordinator says of them, as in a project left to work by itself.
    for (let i = 1; i <= 260; i++) await lattice.call(`/api/test/act/${id}`, { say: `Stop ${i} of the walk is checked against the tide.`, tool: 'Read', input: { file_path: `/atlas/stop-${i}.md` } });
    await say('Reconnecting... 1/5 — retrying');
    await say('All the stops are checked. I’ll time the last one again.');
    await page.reload();
    await expect(page.getByTestId('scene')).toBeVisible();
    await open();
    await expect(talk).toContainText('time the last one again');
    await expect(page.locator('.talk-yours, .talk-line[data-by="you"]')).toHaveCount(0);
    await expect(talk).not.toContainText('Does the coast walk still work');
    // With the latest message still further down, those that are about its words wait for it, and the others don't.
    const down = button('Further down'), all = ['Sounds good', 'What’s next?', 'Show me', 'Where are we?'];
    const standing = async (): Promise<void> => { for (const name of all) await expect(button(name)).toBeInViewport({ ratio: 1 }); for (const name of ['What’s next?', 'Where are we?']) await expect(button(name)).toBeEnabled(); };
    await expect(page.locator('.quick')).toHaveCount(0);
    await shoot('long-running-rest');
    await press(quick);
    await still();
    await standing();
    for (const name of ['Sounds good', 'Show me']) await expect(button(name)).toBeDisabled();
    await expect(page.locator('.quick-go')).toBeDisabled();
    await shoot('long-running');
    const toEnd = async (): Promise<void> => { await page.locator('.talk-list').evaluate((it) => { it.dispatchEvent(new Event('touchmove', { bubbles: true })); it.scrollTop = it.scrollHeight; }); await expect(down).toHaveCount(0); };
    await toEnd();
    for (const more of ['The last stop is ten minutes from the slipway.', 'So the walk ends before the tide.']) {
      for (const name of all) await expect(button(name)).toBeEnabled();
      await say(more);
      await expect(talk).toContainText(more);
      await still();
      await standing();
      await toEnd();
    }
    await expect(page.locator('.quick-go')).toBeEnabled();
    await shoot('long-running-end');
    await press(button('Sounds good'));
    await expect.poll(() => posted.length).toBe(1);
    const last = async (): Promise<string> => {
      const { events } = await lattice.call<{ events: Array<{ type: string; data: { text?: string } }> }>(`/api/harness/${id}/history?before=9007199254740991&limit=20`, undefined, 'GET');
      return events.filter(({ type }) => type === 'input:sent').at(-1)?.data.text ?? '';
    };
    await expect.poll(last).toContain('ends:\nSo the walk ends before the tide.');
  });

  test('over a phone’s keyboard, the message, the choices and the field are all in sight', async ({ lattice, page, isMobile, browserName }, info) => {
    test.skip(!isMobile, 'a phone’s keyboard');
    const { talk, press, button, still, shoot, quick, go } = await begin(lattice, page, world, info);
    // As on an iPhone, where it covers the page without making it any shorter.
    const keyboard = (tall: number): Promise<void> => page.evaluate((by) => {
      const seen = window.visualViewport!;
      Object.defineProperty(seen, 'height', { configurable: true, get: () => window.innerHeight - by });
      seen.dispatchEvent(new Event('resize'));
    }, tall);
    for (const [width, height, tall] of [[390, 844, 336], [320, 568, 253]]) {
      await page.setViewportSize({ width, height });
      await still();
      await press(quick);
      await keyboard(tall);
      await still();
      await expect(button('Sounds good')).toBeInViewport({ ratio: 1 });
      await shoot(`keyboard-${width}`);
      // The rest are a swipe away, in the one row.
      const row = page.locator('.quick');
      if (browserName === 'chromium') {
        const { x, y, width: wide, height: high } = (await row.boundingBox())!, cdp = await page.context().newCDPSession(page);
        await cdp.send('Input.synthesizeScrollGesture', { x: x + wide - 20, y: y + high / 2, xDistance: -900, gestureSourceType: 'touch' });
      } else await row.evaluate((it) => { it.scrollLeft = it.scrollWidth; });
      await expect(go).toBeInViewport({ ratio: 1 });
      await shoot(`keyboard-swiped-${width}`);
      await expect(page.locator('.quick')).toBeVisible();
      for (const each of ['Show me', 'Where are we?', 'Quote a sentence']) {
        await button(each).evaluate((it) => it.scrollIntoView({ inline: 'center', block: 'nearest' }));
        await expect(button(each)).toBeInViewport({ ratio: 1 });
      }
      await row.evaluate((it) => { it.scrollLeft = 0; });
      await page.keyboard.type('Could it start from the station?');
      await still();
      const top = height - tall;
      for (const it of [quick, button('Send reply'), talk.getByText('put the café stop at the end')]) {
        const box = (await it.boundingBox())!;
        expect(box.y + box.height, `${width} wide`).toBeLessThanOrEqual(top);
      }
      await expect(quick).toBeInViewport({ ratio: 1 });
      await shoot(`keyboard-typed-${width}`);
      await quick.fill('');
      await page.keyboard.press('Escape');
      await keyboard(0);
    }
  });

  test('a press on the picture closes the choices, and another the letter', async ({ lattice, page }, info) => {
    const { talk, posted, press, pressAt, still, quick } = await begin(lattice, page, world, info);
    const clear = (): Promise<{ x: number; y: number }> => page.evaluate(() => {
      const { left, right, top, bottom } = document.querySelector('.scene')!.getBoundingClientRect();
      const free = (x: number, y: number): boolean => { const it = document.elementFromPoint(x, y); return !!it?.closest('.scene-view') && !it.closest('button, .scene-card'); };
      for (let y = top + 15; y < bottom - 10; y += 10) for (let x = left + 15; x < right - 10; x += 10) if (free(x, y) && free(x - 8, y - 8) && free(x + 8, y + 8)) return { x, y };
      throw new Error('Nowhere on the picture is clear');
    });
    await press(quick);
    await still();
    let at = await clear();
    await pressAt(at.x, at.y);
    await expect(page.locator('.quick')).toHaveCount(0);
    await expect(quick).toBeVisible();
    await still();
    at = await clear();
    await pressAt(at.x, at.y);
    await expect(talk).toHaveCount(0);
    expect(posted).toEqual([]);
  });

  test('part-way up a long message there is no going ahead, and all of it gives way to a question', async ({ lattice, page }, info) => {
    const proposal = 'I can move the walk to the morning and book the café for two. If the ferry is late, we’ll take the bus from the other side of town.';
    const { id, talk, posted, press, button, still, shoot, quick, go } = await begin(lattice, page, world, info, [...Array<string>(10).fill('The café on the headland serves lunch until three on Sundays, unless the weather closes the road. We can use the bus route from the other side of town if the ferry is late.'), proposal].join('\n\n'));
    const list = page.locator('.talk-list');
    const scrollTo = (end: boolean): Promise<void> => list.evaluate((it, end) => { it.dispatchEvent(new Event('touchmove', { bubbles: true })); it.scrollTop = end ? it.scrollHeight : 0; }, end);
    await scrollTo(false);
    await press(quick);
    await expect(go).toBeDisabled();
    await expect(button('Quote a sentence')).toBeInViewport({ ratio: 1 });
    await shoot('part-way');
    await page.keyboard.press('Escape');
    await expect(quick).toBeVisible();
    await scrollTo(true);
    await still();
    await press(quick);
    await still();
    await press(go);
    await expect(button('Send “Go ahead”')).toBeInViewport({ ratio: 1 });
    await shoot('long-permission');
    await expect(list.getByText(proposal, { exact: true })).toBeInViewport({ ratio: 0.95 });
    await lattice.call(`/api/test/ask/${id}`, { question: 'Which route?', options: ['The beach', 'The road'] });
    await expect(quick).toHaveCount(0);
    await expect(page.locator('.quick')).toHaveCount(0);
    await expect(talk.locator('[data-ask] .paper')).toHaveCount(1);
    expect(posted).toEqual([]);
  });
});
