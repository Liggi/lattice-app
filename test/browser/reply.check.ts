/** Answering one sentence of a letter: what is quoted, where the draft and the reader's place are kept, and what is sent. */
import { mkdirSync } from 'node:fs';
import type { Locator, Page, TestInfo } from '@playwright/test';
import { test, expect, worlds, type Lattice } from './lattice';

const FERRY = 'The last ferry leaves at 4:20 pm.', CAFE = 'The café has just confirmed it opens at nine.';
const LONG = [
  '**Start at the lighthouse and walk back to town.** The light will be behind you.',
  'The footbridge by the mill is still closed, even though the sign by the bakery says otherwise.',
  'Go round the orchard and through the white gate. The lane comes out just before the old lifeboat shed.',
  FERRY,
  'If you miss it, the bus from the quay goes the long way round. It stops outside the library, two streets from the station.',
  'The blue line on the map is the short way across the beach. At high tide the water comes all the way up to the sea wall.',
  'The walk itself is five miles. It takes longer on wet stone, so the afternoon is free.',
  'A copy of the map and both timetables fit on the same sheet.',
].join('\n\n');
const DRAFT = 'Print two copies of the map.', ANSWER = 'Let’s take the earlier one.';

interface Letter {
  id: string;
  talk: Locator;
  list: Locator;
  box: Locator;
  send: Locator;
  quote: Locator;
  /** What this page has sent. */
  posted: string[];
  say: (text: string) => Promise<void>;
  open: () => Promise<void>;
  putAway: () => Promise<void>;
  /** A click, or on a phone a tap. */
  press: (it: Locator) => Promise<void>;
  button: (name: string) => Locator;
  /** Presses Reply, and then these words in the letter. */
  replyTo: (words: string) => Promise<void>;
  /** Scrolls as a finger does, until this paragraph is a third of the way down. */
  readTo: (words: string) => Promise<void>;
  top: () => Promise<number>;
}

/** A project seen before, whose first reply has been read, with its words put away. The session is archived from the start. */
async function begin(lattice: Lattice, page: Page, world: string, info: TestInfo): Promise<Letter> {
  mkdirSync(info.outputDir, { recursive: true });
  const { conversationId: id } = await lattice.call<{ conversationId: string }>('/api/conv/create', {
    archived: true, coordinator: true, provider: 'claude', workingDirectory: info.outputDir, message: 'Which way should we go on Sunday?',
  });
  const say = async (text: string): Promise<void> => {
    await lattice.call(`/api/test/act/${id}`, { say: text, end: true });
    // What has been read is kept as a time, so no two share one.
    await new Promise((after) => { setTimeout(after, 50); });
  };
  await say('I’ll check the Sunday timetable.');
  const { character } = await lattice.call<{ character: { startedAt: number } }>(`/api/conv/${id}/character`, undefined, 'GET');
  await page.addInitScript(([conversation, scene, now, startedAt]) => {
    localStorage.setItem(`lattice.began.${conversation}`, startedAt);
    localStorage[`lattice.scene.${conversation}`] ??= JSON.stringify(scene);
    for (const key of ['seen', 'heard']) localStorage[`lattice.since.${key}.${conversation}`] ??= now;
  }, [id, world, String(Date.now()), String(character.startedAt)] as const);
  const posted: string[] = [];
  page.on('request', (request) => { if (request.method() === 'POST' && request.url().endsWith(`/api/harness/${id}/send`)) posted.push((request.postDataJSON() as { input: string }).input); });
  await page.goto(`/c/${id}`);
  const host = page.locator('.scene-spot[data-who="0"][data-place]'), talk = page.getByTestId('talk'), list = page.locator('.talk-list'), phone = info.project.name.includes('phone');
  const button = (name: string): Locator => page.getByRole('button', { name, exact: true });
  const press = (it: Locator): Promise<void> => (phone ? it.tap() : it.click());
  return {
    field: talk.getByRole('textbox', { name: /^Reply to / }),
    id, talk, list, posted, say, button, press,
    box: page.locator('[data-composer-box] [role=textbox]'), send: page.getByTestId('send-button'), quote: page.locator('.reply-quote > span'),
    open: async () => {
      await expect(host).toHaveCount(1);
      await expect(page.locator('.scene-spot[data-who="0"][data-walking]')).toHaveCount(0);
      const { width } = (await host.boundingBox())!;
      await host.click({ position: { x: width / 2, y: 12 } });
      await expect(talk).toBeVisible();
      // Past the moment it takes to unfold and for the picture to make room.
      await page.waitForTimeout(600);
    },
    putAway: async () => { await talk.getByRole('button', { name: 'Put away' }).click(); await expect(talk).toHaveCount(0); },
    replyTo: async (words) => {
      await press(talk.getByRole('textbox', { name: /^Reply to / }));
      await press(talk.getByRole('button', { name: 'Quote a sentence' }));
      await expect(talk.getByRole('status')).toContainText('sentence to quote');
      const at = await list.evaluate((it, text) => {
        const walker = document.createTreeWalker(it, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          const node = walker.currentNode as Text, start = node.data.indexOf(text);
          if (start < 0) continue;
          const range = document.createRange();
          range.setStart(node, start);
          range.setEnd(node, start + text.length);
          const { left, top, width, height } = range.getClientRects()[0];
          return { x: left + width / 2, y: top + height / 2 };
        }
        throw new Error(`“${text}” is not in the letter`);
      }, words);
      await (phone ? page.touchscreen.tap(at.x, at.y) : page.mouse.click(at.x, at.y));
    },
    readTo: async (words) => {
      await list.evaluate((it, text) => {
        const paragraph = [...it.querySelectorAll('p')].find((each) => each.textContent.includes(text))!;
        it.dispatchEvent(new Event('touchmove', { bubbles: true }));
        it.scrollTop += paragraph.getBoundingClientRect().top - it.getBoundingClientRect().top - it.clientHeight / 3;
      }, words);
      await page.waitForTimeout(150);
    },
    top: () => list.evaluate((it) => it.scrollTop),
  };
}

for (const world of worlds) test.describe(world, () => {
  test('a sentence of a long letter is quoted in the reply box, and the draft, the reply and the reader’s place come back', async ({ lattice, page, isMobile }, info) => {
    const { say, open, box, press, button, replyTo, readTo, quote, posted, send, top, list } = await begin(lattice, page, world, info);
    await say(LONG);
    await open();
    await box.fill(DRAFT);
    await readTo(FERRY);
    const place = await top(), back = async (): Promise<void> => { await expect.poll(async () => Math.abs(await top() - place)).toBeLessThanOrEqual(3); };
    await replyTo(FERRY);
    await expect(quote).toHaveText(`“${FERRY}”`);
    await expect(box).toBeFocused();
    await expect(box).toHaveText('');
    await box.fill(ANSWER);
    if (isMobile) {
      // Over the keyboard, the words being answered can still be read.
      await page.setViewportSize({ width: 390, height: 487 });
      await expect(list.getByText(FERRY)).toBeInViewport({ ratio: 0.9 });
      await page.setViewportSize({ width: 390, height: 844 });
    }
    await press(button('Back to draft'));
    await expect(box).toHaveText(DRAFT);
    await back();
    expect(posted).toEqual([]);

    await page.reload();
    await expect(box).toHaveText(DRAFT);
    await open();
    await readTo(FERRY);
    await press(button('Resume reply'));
    await expect(quote).toHaveText(`“${FERRY}”`);
    await expect(box).toHaveText(ANSWER);
    await press(send);
    await expect(box).toHaveText(DRAFT);
    await expect(quote).toHaveCount(0);
    await expect(button('Resume reply')).toHaveCount(0);
    expect(posted).toEqual([`“${FERRY}”\n${ANSWER}`]);
  });

  test('somebody who has read to the end is still there once a reply has been left', async ({ lattice, page }, info) => {
    const { field, say, open, button, press, replyTo, list } = await begin(lattice, page, world, info);
    await say(LONG);
    await open();
    await list.evaluate((it) => { it.dispatchEvent(new Event('touchmove', { bubbles: true })); it.scrollTop = it.scrollHeight; });
    await page.waitForTimeout(150);
    await replyTo('both timetables');
    await press(button('Cancel reply'));
    // Its own row is back at the foot, which takes some of the room.
    await expect(field).toBeVisible();
    await page.waitForTimeout(150);
    expect(await list.evaluate((it) => it.scrollHeight - it.scrollTop - it.clientHeight)).toBeLessThanOrEqual(2);
  });

  test('sent part way through, the letter stays where it was and what is below is new until it is reached', async ({ lattice, page }, info) => {
    const { say, open, putAway, box, press, button, replyTo, readTo, send, top, list, talk } = await begin(lattice, page, world, info);
    await say(LONG);
    await say(CAFE);
    await open();
    await readTo(FERRY);
    const place = await top(), fresh = page.locator('.talk-fresh');
    const stays = async (): Promise<void> => {
      await page.waitForTimeout(400);
      expect(Math.abs(await top() - place)).toBeLessThanOrEqual(3);
      await expect(fresh).toHaveText('New replies');
      await expect(list.getByText(CAFE)).not.toBeInViewport();
    };
    await replyTo(FERRY);
    await box.fill(ANSWER);
    await press(send);
    await expect(talk.getByText('Sent', { exact: true })).toBeVisible();
    await expect(list.locator('.talk-line').filter({ hasText: ANSWER })).toHaveCount(1);
    await stays();
    await say('I’ll look at the 3:10 pm sailing.');
    await stays();
    await putAway();
    await open();
    await stays();
    for (const next = button('Further down'); await next.isVisible();) { await press(next); await page.waitForTimeout(700); }
    await expect(list.getByText('I’ll look at the 3:10 pm sailing.')).toBeInViewport();
    await putAway();
    await open();
    await expect(fresh).toHaveCount(0);
  });

  test('one short message is quoted at once, and a second tap on Send does not send the draft that came back', async ({ lattice, page, isMobile }, info) => {
    const { field, open, box, press, button, quote, posted, send } = await begin(lattice, page, world, info);
    await open();
    await box.fill(DRAFT);
    await press(field);
    await press(button('Quote a sentence'));
    await expect(quote).toHaveText('“I’ll check the Sunday timetable.”');
    await box.fill(ANSWER);
    const { x, y, width, height } = (await send.boundingBox())!, at = [x + width / 2, y + height / 2] as const;
    const tap = (): Promise<void> => (isMobile ? page.touchscreen.tap(...at) : page.mouse.click(...at));
    await tap();
    await expect(box).toHaveText(DRAFT);
    await tap();
    await page.waitForTimeout(300);
    expect(posted).toEqual([`“I’ll check the Sunday timetable.”\n${ANSWER}`]);
    await expect(box).toHaveText(DRAFT);
  });

  test('a refused reply keeps its words and its quote, whatever is said meanwhile', async ({ lattice, page }, info) => {
    const { say, open, box, press, replyTo, quote, posted, send, list } = await begin(lattice, page, world, info);
    await say(`${FERRY} The next one runs on Monday.`);
    await open();
    await box.fill(DRAFT);
    await replyTo('The next one');
    await box.fill(ANSWER);
    await say(CAFE);
    await page.route('**/send', (route) => route.fulfill({ status: 500, json: { error: 'The disk is full' } }));
    await press(send);
    await expect(page.getByRole('alert').filter({ hasText: 'The disk is full' })).toBeVisible();
    await expect(box).toHaveText(ANSWER);
    await expect(quote).toHaveText('“The next one runs on Monday.”');
    await page.unroute('**/send');
    await page.waitForTimeout(600);
    await press(send);
    await expect(box).toHaveText(DRAFT);
    expect(posted).toEqual(Array(2).fill(`“The next one runs on Monday.”\n${ANSWER}`));
    await expect(list.locator('.talk-yours').filter({ hasText: ANSWER })).toHaveCount(1);
  });

  test('a question takes over from a half-written reply, and Chat has only the draft and its file', async ({ lattice, page }, info) => {
    const { field, id, say, open, box, press, button, quote, posted, talk } = await begin(lattice, page, world, info);
    await open();
    await box.fill(DRAFT);
    const file = button('Remove map.txt');
    await page.locator('[data-composer-box] input[type=file]').setInputFiles({ name: 'map.txt', mimeType: 'text/plain', buffer: Buffer.from('A map') });
    await expect(file).toBeVisible();
    await press(field);
    await press(button('Quote a sentence'));
    await expect(file).toHaveCount(0);
    await box.fill(ANSWER);
    await lattice.call(`/api/test/ask/${id}`, { question: 'Which map should I print?', options: ['Blue', 'Green'] });
    await expect(talk.getByRole('button', { name: 'Blue', exact: true })).toBeVisible();
    await expect(quote).toHaveCount(0);
    await expect(field).toHaveCount(0);
    await expect(box).toHaveText(DRAFT);
    await press(talk.getByRole('button', { name: 'Blue', exact: true }));
    await say('The blue map is ready.');
    await press(button('Resume reply'));
    await expect(box).toHaveText(ANSWER);
    // Past the time in which it is taken for a second press of Resume reply, which was near there.
    await page.waitForTimeout(550);
    await press(talk.getByRole('button', { name: 'Open in Chat' }));
    await expect(page.getByTestId('scene')).toHaveCount(0);
    await expect(quote).toHaveCount(0);
    await expect(box).toHaveText(DRAFT);
    await expect(file).toBeVisible();
    expect(posted).toEqual([]);
  });
});
