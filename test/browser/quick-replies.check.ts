/** Answering a letter: the one box to write in, the quick replies at the letter’s foot, and quoting. What is sent and to which message, how permission is confirmed, and that no repeated tap sends. */
import { mkdirSync } from 'node:fs';
import type { Locator, Page, TestInfo } from '@playwright/test';
import { goToView, test, expect, worlds, type Lattice, NAMES, startQuoting } from './lattice';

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
    // They may be on a walk of their own, begun while the letter was put away.
    await expect(page.locator('.scene-spot[data-who="0"][data-walking]')).toHaveCount(0, { timeout: 20_000 });
    await expect.poll(() => talk.evaluate(async (it) => {
      const from = JSON.stringify(it.getBoundingClientRect());
      await new Promise((after) => { setTimeout(after, 200); });
      return JSON.stringify(it.getBoundingClientRect()) === from;
    })).toBe(true);
  };
  const open = async (): Promise<void> => {
    const host = page.locator('.scene-spot[data-who="0"][data-place]');
    // On a busy computer the picture can be long in coming.
    await expect(host).toHaveCount(1, { timeout: 60_000 });
    await expect(page.locator('.scene-spot[data-who="0"][data-walking]')).toHaveCount(0, { timeout: 20_000 });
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
  /** Under the letter from head to foot, or behind it from head to foot. */
  const whole = async (): Promise<void> => {
    const letter = (await talk.boundingBox())!, who = (await page.locator('.scene-spot[data-who="0"]').boundingBox())!;
    const clear = who.y >= letter.y + letter.height - 1, behind = who.y >= letter.y && who.y + who.height <= letter.y + letter.height && who.x >= letter.x && who.x + who.width <= letter.x + letter.width;
    expect(clear || behind, JSON.stringify({ letter, who })).toBe(true);
  };
  await page.goto(`/c/${id}`);
  await open();
  return { id, talk, whole, say, posted, press, pressAt, button, still, open, received, shoot, quick: world === 'rome' ? talk.locator('.reply-choose') : button('Quick replies'), quote: button(world === 'rome' ? 'Quote a sentence' : 'Quote'), go: page.locator('.quick-go'), to: page.locator('.reply-to'), send: page.getByTestId('send-button'), box: page.locator('[data-composer-box] [role=textbox]').last() };
}

/** How far along and down a button: its middle, and just inside its edges. On the edge itself a phone gives a tap to what is beside it. */
const POINTS = [[0.5, 0.5], [0, 0.5], [1, 0.5], [0.9, 0], [0.9, 1]];
async function pointOn(it: Locator, i: number): Promise<{ x: number; y: number }> {
  const { x, y, width, height } = (await it.boundingBox())!, [along, down] = POINTS[i];
  const inside = (length: number, part: number): number => Math.min(length - 4, Math.max(4, length * part));
  return { x: x + inside(width, along), y: y + inside(height, down) };
}

for (const world of worlds) test.describe(world, () => {
  test('there is one box to write in, with one draft from one view to another, over it who it goes to, and it is sent once', async ({ lattice, page, isMobile }, info) => {
    const { talk, posted, press, open, say, shoot, box, to, send, received, quick, button, still } = await begin(lattice, page, world, info);
    const home = NAMES[world], name = (await talk.locator('.talk-who').innerText()).trim();
    await expect(talk.locator('textarea, input, [role=textbox]')).toHaveCount(0);
    await expect(to).toBeHidden();
    await press(quick);
    await expect(button('Sounds good')).toBeVisible();
    await expect(box).not.toBeFocused();
    // Going to write puts them away.
    await page.waitForTimeout(550);
    await press(box);
    await expect(page.locator('.quick')).toHaveCount(0);
    await page.keyboard.type(DRAFT);
    // Rome's empty box says it instead.
    const said = (view = home): Promise<void> => (view === NAMES.rome ? expect(to).toHaveCount(0) : expect(to).toHaveText(`Replying to ${name}`));
    await said();
    await expect(talk.getByText('put the café stop at the end')).toBeInViewport({ ratio: 0.95 });
    await shoot('writing');
    await box.blur();
    await press(button('Put away'));
    await expect(to).toHaveCount(0);
    await expect(box).toHaveText(DRAFT);
    await open();
    await said();
    for (const view of ['Board', 'Classic', world === 'moon' ? 'Harbour' : 'Moon', 'Board', home] as const) {
      await goToView(page, view);
      await expect(box).toHaveText(DRAFT);
      if (view === 'Board' || view === 'Classic') { await expect(to).toHaveCount(0); continue; }
      await open();
      await said(view);
    }
    await page.reload();
    await open();
    await expect(box).toHaveText(DRAFT);
    await still();
    const { x, y, width, height } = (await send.boundingBox())!;
    for (let i = 0; i < 2; i++) await (isMobile ? page.touchscreen.tap(x + width / 2, y + height / 2) : page.mouse.click(x + width / 2, y + height / 2));
    await expect.poll(received).toEqual([DRAFT]);
    await page.waitForTimeout(600);
    expect(posted).toEqual([{ input: DRAFT }]);
    await expect(box).toHaveText('');
    await say('We can. It is on the way.');
    await expect(talk).toContainText('on the way');
    await expect(to).toBeHidden();
  });

  test('what was left in the letter’s own field, or in a reply to a sentence, is not lost and not sent unseen', async ({ lattice, page }, info) => {
    const { id, posted, press, open, box, button, shoot, send } = await begin(lattice, page, world, info);
    const LEFT = 'Keep the café stop, but earlier.', kept = (): Promise<string[]> => page.evaluate((id) => Object.keys(localStorage).filter((key) => key.startsWith(`composer-draft-${id}.`) && JSON.parse(localStorage[key])), id);
    const leave = (own: string): Promise<void> => page.evaluate(([id, own, left]) => {
      localStorage[`composer-draft-${id}`] = JSON.stringify(own);
      localStorage[`composer-draft-${id}.letter`] = JSON.stringify(left);
    }, [id, own, LEFT] as const);
    // With nothing in the reply box, it is there.
    await leave('');
    await page.reload();
    await expect(box).toHaveText(LEFT);
    expect(await kept()).toEqual([]);
    // With something in it, that is what is there, and the others are the user's to add.
    await leave(DRAFT);
    await page.evaluate((id) => {
      localStorage[`lattice.reply.paused.${id}`] = JSON.stringify([{ id: 'one', quote: 'It opens at nine.', at: 0, begun: 5 }]);
      localStorage[`composer-draft-${id}.reply.one.0.5`] = JSON.stringify('Good.');
    }, id);
    await page.reload();
    await open();
    await expect(box).toHaveText(DRAFT);
    const add = button('Add earlier draft'), written = (): Promise<string> => page.evaluate((id) => JSON.parse(localStorage[`composer-draft-${id}`]) as string, id);
    await shoot('earlier');
    await press(add);
    await expect.poll(written).toBe(`${DRAFT}\n\n${LEFT}`);
    await expect.poll(kept).toHaveLength(1);
    await page.waitForTimeout(550);
    await press(add);
    await expect.poll(written).toBe(`${DRAFT}\n\n${LEFT}\n\n“It opens at nine.”\nGood.`);
    await expect(add).toHaveCount(0);
    expect(await kept()).toEqual([]);
    expect(posted).toEqual([]);
    await press(send);
    await expect.poll(() => posted.length).toBe(1);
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
    // Go ahead is where that was, and takes no second half of a double tap.
    await page.waitForTimeout(550);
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
    // The letter stays where it is under the finger, so on a phone what came in is below, to be read first.
    await talk.locator('.talk-list').evaluate((it) => { it.dispatchEvent(new Event('touchmove', { bubbles: true })); it.scrollTop = it.scrollHeight; });
    await page.waitForTimeout(550);
    await still();
    await press(go);
    await page.waitForTimeout(550);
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

  test('on a phone the words come first: they can be read over a keyboard and on its side, whoever says them is never cut off, and every reply can be reached', async ({ lattice, page, isMobile }, info) => {
    test.skip(!isMobile, 'only a phone has so little height');
    test.skip(world === 'rome', 'Rome keeps a foot and a phone layout of its own.');
    await page.setViewportSize({ width: 390, height: 844 });
    const { talk, press, still, quick, box, to, shoot, say, whole } = await begin(lattice, page, world, info, `${PROPOSAL}\n\nThe guide is free from nine, and the path past the lighthouse is dry until noon. Shall I?`);
    const list = talk.locator('.talk-list');
    const keyboard = async (tall: number): Promise<void> => {
      await page.evaluate((by) => {
        const seen = window.visualViewport!;
        Object.defineProperty(seen, 'height', { configurable: true, get: () => window.innerHeight - by });
        seen.dispatchEvent(new Event('resize'));
      }, tall);
      await page.waitForTimeout(400);
      await still();
    };
    await whole();
    // Also after the picture has been moved by hand.
    await page.locator('.scene-scroller, .scene').first().evaluate((it) => { it.dispatchEvent(new Event('touchmove', { bubbles: true })); });
    await press(box);
    await keyboard(336);
    await page.keyboard.type(DRAFT);
    await expect(to).toBeVisible();
    await still();
    await whole();
    expect((await list.boundingBox())!.height).toBeGreaterThanOrEqual(150);
    await shoot('phone-keyboard');
    await box.blur();
    await keyboard(0);
    await whole();
    await expect(talk.locator('.talk-tail')).toBeVisible();

    await page.setViewportSize({ width: 844, height: 390 });
    await say(Array<string>(4).fill(PROPOSAL).join('\n\n'));
    await still();
    await whole();
    await expect(talk.locator('.talk-who')).toBeInViewport({ ratio: 1 });
    // Four lines, and as many with the replies open.
    const words = (await list.boundingBox())!.height;
    expect(words).toBeGreaterThanOrEqual(96);
    await shoot('side');
    await press(quick);
    await still();
    expect((await list.boundingBox())!.height).toBeGreaterThanOrEqual(words - 2);
    await shoot('side-choices');
  });

  test('on a short screen the quick replies are beside their button, which stays where it was, and each can be reached and sent', async ({ lattice, page, isMobile }, info) => {
    test.skip(!isMobile, 'only a phone has so little height');
    test.setTimeout(90_000);
    const { talk, posted, press, pressAt, still, button, quick, go, box, shoot, whole } = await begin(lattice, page, world, info);
    await box.fill(DRAFT);
    await box.blur();
    const list = talk.locator('.talk-list'), all = ['Go ahead', 'Show me', 'Sounds good', 'What’s next?', 'Where are we?', ...(world === 'rome' ? ['Quote a sentence'] : [])].sort();
    for (const [width, height] of [[844, 390], [568, 320], [375, 553], [320, 568]] as const) {
      await page.setViewportSize({ width, height });
      await still();
      await list.evaluate((it) => { it.dispatchEvent(new Event('touchmove', { bubbles: true })); it.scrollTop = it.scrollHeight; });
      await page.waitForTimeout(550);
      if (!await page.locator('.quick').isVisible()) await press(quick);
      await still();
      await shoot(`strip-${width}`);
      const on = talk.locator('.quick-on'), at = (await on.boundingBox())!, seen = new Set<string>();
      for (let i = 0; i < 6; i++) {
        for (const reply of await page.locator('.quick button').all()) {
          const [it, strip] = [(await reply.boundingBox())!, (await page.locator('.quick').boundingBox())!];
          if (it.x >= strip.x - 1 && it.x + it.width <= strip.x + strip.width + 1) seen.add((await reply.innerText()).trim());
        }
        if (await on.getAttribute('aria-label') === 'Back to the first replies') break;
        await pressAt(at.x + at.width / 2, at.y + at.height / 2);
        // It slides there.
        await page.locator('.quick').evaluate(async (it) => {
          for (let last = NaN, same = 0; same < 4; last = it.scrollLeft) {
            await new Promise((after) => { setTimeout(after, 150); });
            same = it.scrollLeft === last ? same + 1 : 0;
          }
        });
      }
      expect([...seen].sort()).toEqual(all);
      // Where the arrow was is Cancel, and after it Quote.
      await press(go);
      await expect(button('Send “Go ahead”')).toBeInViewport({ ratio: 1 });
      await still();
      await whole();
      await page.waitForTimeout(550);
      await pressAt(at.x + at.width / 2, at.y + at.height / 2);
      await page.waitForTimeout(550);
      expect(posted).toEqual([]);
      await page.keyboard.press('Escape');
      await expect(page.locator('.quick')).toHaveCount(0);
    }
    await page.waitForTimeout(550);
    await press(quick);
    await page.waitForTimeout(550);
    await press(button('Where are we?'));
    await expect.poll(() => posted.map(({ input }) => input)).toEqual(['Where are we?']);
    await expect(box).toHaveText(DRAFT);
  });

  for (const [width, height] of [[320, 568], [360, 620], [360, 640], [375, 667], [390, 844], [844, 390]] as const) test(`pressing the same place again never sends, ${width} by ${height} on a phone`, async ({ lattice, page, isMobile }, info) => {
    test.setTimeout(150_000);
    const { talk, posted, press, pressAt, still, button, quick, go, box, shoot, say } = await begin(lattice, page, world, info);
    if (!isMobile) test.skip(width !== 320, 'The same on a desktop');
    else await page.setViewportSize({ width, height });
    /** Past the time in which a second press is taken for the first. */
    const later = async (): Promise<void> => { await page.waitForTimeout(550); await still(); };
    /** With the choices closed already, Escape would put the letter away. */
    const shut = async (): Promise<void> => { if (await page.locator('.quick').isVisible()) await page.keyboard.press('Escape'); await expect(page.locator('.quick')).toHaveCount(0); };
    // With nothing in the reply box, with a draft there, and with that under a longer message.
    for (let i = 0; i < POINTS.length * 3; i++) {
      if (i === POINTS.length) { await box.fill(DRAFT); await box.blur(); }
      if (i === POINTS.length * 2) await say(Array.from({ length: 9 }, (_, n) => `Stop ${n + 1} is by the sea.`).join('\n\n'));
      await later();
      const at = await pointOn(quick, i % POINTS.length);
      await pressAt(at.x, at.y);
      await page.waitForTimeout(30);
      await pressAt(at.x, at.y);
      await later();
      // Two taps in quick succession are one.
      await expect(button('Sounds good')).toBeVisible();
      for (let more = 0; more < 2; more++) {
        await pressAt(at.x, at.y);
        await later();
        expect(posted, `Quick replies, at ${at.x}, ${at.y}`).toEqual([]);
      }
      await shut();
      await expect(box).toHaveText(i < POINTS.length ? '' : DRAFT);
    }
    await page.locator('.talk-list').evaluate((it) => { it.dispatchEvent(new Event('touchmove', { bubbles: true })); it.scrollTop = it.scrollHeight; });
    for (let i = 0; i < POINTS.length; i++) {
      await later();
      await press(quick);
      await later();
      if (i === 0) await shoot(`choices-${width}`);
      await go.evaluate((it) => { it.scrollIntoView({ block: 'nearest', inline: 'nearest' }); });
      await still();
      const at = await pointOn(go, i);
      await pressAt(at.x, at.y);
      await expect(button('Send “Go ahead”')).toBeInViewport({ ratio: 1 });
      await later();
      if (i === 0) await shoot(`permission-${width}`);
      for (let more = 0; more < 2; more++) {
        await pressAt(at.x, at.y);
        await later();
        expect(posted, `Go ahead, at ${at.x}, ${at.y}`).toEqual([]);
      }
      await shut();
    }
  });

  test('one that is lost on the way is in the box again, with what it quotes, and goes once', async ({ lattice, page }, info) => {
    const { id, talk, posted, press, received, shoot, quote, box, send, to } = await begin(lattice, page, world, info, 'The high tide cuts off the beach route after lunch.\n\nI can move the walk to the morning and put the café stop at the end.'), typed = 'Could it start from the station instead?';
    await press(box);
    await page.keyboard.type(typed);
    // The sentence goes with what is written already.
    await startQuoting(talk, press);
    await page.waitForTimeout(550);
    await press(talk.getByText('I can move the walk'));
    await expect(page.locator('.reply-quote > span')).toHaveText('“I can move the walk to the morning and put the café stop at the end.”');
    await expect(to).toHaveCount(0);
    await expect(box).toHaveText(typed);
    await expect(box).toBeFocused();
    let lose = true;
    await page.route(`**/api/harness/${id}/send`, (route) => {
      const lost = lose;
      lose = false;
      return lost ? route.abort() : route.continue();
    });
    await press(send);
    await expect(page.locator('.talk-refused')).toContainText('may have been sent', { timeout: 15_000 });
    await expect(box).toHaveText(typed);
    await expect(page.locator('.reply-quote')).toBeVisible();
    await shoot('lost');
    await page.waitForTimeout(550);
    await press(send);
    await expect.poll(received).toEqual([`“I can move the walk to the morning and put the café stop at the end.”\n${typed}`]);
    expect(posted.map(({ quickReplyTo }) => quickReplyTo)).toEqual([undefined, undefined]);
    await expect(box).toHaveText('');
    await expect(page.locator('.reply-quote')).toHaveCount(0);
  });

  test('they are there while the coordinator works, and going ahead is for the words that were there', async ({ lattice, page }, info) => {
    const { id, talk, posted, press, button, still, shoot, quick, go } = await begin(lattice, page, world, info);
    await lattice.call(`/api/test/act/${id}`, { tool: 'Read', input: { file_path: '/atlas/tides.md' } });
    await press(quick);
    await page.waitForTimeout(550);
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

  test('over a phone’s keyboard, the message and what is written are in sight, and the choices put the keyboard away', async ({ lattice, page, isMobile }, info) => {
    test.skip(!isMobile, 'a phone’s keyboard');
    test.skip(world === 'rome', 'Over a keyboard Rome has the words alone.');
    const { talk, press, button, still, shoot, quick, quote, box, to } = await begin(lattice, page, world, info);
    // As on an iPhone, where it covers the page without making it any shorter.
    const keyboard = (tall: number): Promise<void> => page.evaluate((by) => {
      const seen = window.visualViewport!;
      Object.defineProperty(seen, 'height', { configurable: true, get: () => window.innerHeight - by });
      seen.dispatchEvent(new Event('resize'));
    }, tall);
    for (const [width, height, tall] of [[390, 844, 336], [320, 568, 253]]) {
      await page.setViewportSize({ width, height });
      await still();
      await press(box);
      await keyboard(tall);
      await still();
      await page.keyboard.type('Could it start from the station?');
      await still();
      // On the shortest, who it goes to gives its line to what is being answered until the keyboard goes.
      if (width === 320) await expect(to).toHaveCount(0);
      for (const it of [box, ...(width === 320 ? [] : [to]), talk.getByText('put the café stop at the end')]) {
        // The shortest has room for the end of it.
        await expect(it).toBeInViewport({ ratio: width === 390 ? 0.95 : 0.4 });
        const { y, height: high } = (await it.boundingBox())!;
        expect(y + high, `${width} wide`).toBeLessThanOrEqual(height - tall);
      }
      const list = (await page.locator('.talk-body').boundingBox())!, dock = (await page.locator('.lattice-dock').boundingBox())!;
      expect(list.y + list.height).toBeLessThanOrEqual(dock.y);
      await shoot(`keyboard-${width}`);
      if (width === 390) {
        // The keyboard stays for a quote.
        await press(quote);
        await expect(box).toBeFocused();
        await page.waitForTimeout(550);
        await press(button('Cancel'));
        await expect(box).toBeFocused();
        await page.waitForTimeout(550);
        await press(quick);
        await expect(box).not.toBeFocused();
      } else await box.blur();
      await keyboard(0);
      await still();
      await expect(to).toBeInViewport({ ratio: 1 });
      if (width === 320) await press(quick);
      for (const name of ['Sounds good', 'What’s next?', 'Show me', 'Where are we?']) {
        await button(name).evaluate((it) => { it.scrollIntoView({ inline: 'center', block: 'nearest' }); });
        await expect(button(name)).toBeInViewport({ ratio: 0.95 });
      }
      await page.keyboard.press('Escape');
      await box.fill('');
      await box.blur();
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
    const { id, talk, posted, press, button, still, shoot, quick, quote, go } = await begin(lattice, page, world, info, [...Array<string>(10).fill('The café on the headland serves lunch until three on Sundays, unless the weather closes the road. We can use the bus route from the other side of town if the ferry is late.'), proposal].join('\n\n'));
    const list = page.locator('.talk-list');
    const scrollTo = (end: boolean): Promise<void> => list.evaluate((it, end) => { it.dispatchEvent(new Event('touchmove', { bubbles: true })); it.scrollTop = end ? it.scrollHeight : 0; }, end);
    await scrollTo(false);
    await press(quick);
    await expect(go).toBeDisabled();
    await expect(quote).toBeInViewport({ ratio: 1 });
    await shoot('part-way');
    await page.keyboard.press('Escape');
    await expect(quick).toBeVisible();
    await scrollTo(true);
    await still();
    await press(quick);
    // The guard against a double tap is counted from when they are drawn.
    await page.evaluate(() => new Promise((after) => { requestAnimationFrame(() => requestAnimationFrame(after)); }));
    await page.waitForTimeout(550);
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
