/** Notes on what the coordinator said, from Chat, from its words over a scene and from All messages: one note, whichever of them it is seen in. */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect, worlds, type Lattice } from './lattice';

const REPLY = 'On Sunday high water is at 13:20, so start by ten.\n\nThe stepping stones stay dry until noon.\n\nOn Monday high water is at 14:05, which leaves an hour more.';
const QUOTE = 'high water is at';
type Where = 'chat' | 'talk' | 'since';
const BOX: Record<Where, string> = { chat: '[data-testid="message-list"]', talk: '.talk-list', since: '.since-read' };

interface Noting {
  id: string;
  say: (text: string) => Promise<void>;
  /** Goes to one of the places the reply can be read, from any other. */
  show: (where: Where) => Promise<void>;
  /** Selects the last `text` there: with the mouse on a computer. A long press can't be made here, so on a phone the selection is set. */
  select: (where: Where, text: string) => Promise<void>;
  /** Presses the last `text` there. */
  press: (where: Where, text: string) => Promise<void>;
  /** Each marked passage: its words, which of the places it is in, and the paragraph it is in. */
  marks: () => Promise<{ text: string; where: string; paragraph: string }[]>;
  /** The notes waiting to be sent. */
  notes: () => Promise<{ messageId: string; quote: string; note: string }[]>;
}

async function open(lattice: Lattice, page: Page, world: string, folder: string, isMobile: boolean, reply = REPLY): Promise<Noting> {
  mkdirSync(folder, { recursive: true });
  const { conversationId: id } = await lattice.call<{ conversationId: string }>('/api/conv/create', {
    archived: true, coordinator: true, provider: 'claude', workingDirectory: folder, message: 'When should we start each day?',
  });
  const say = async (text: string): Promise<void> => {
    await lattice.call(`/api/test/act/${id}`, { say: text, end: true });
    await new Promise((after) => { setTimeout(after, 50); });
  };
  await say(reply);
  await page.addInitScript(([conversation, scene, now]) => {
    localStorage[`lattice.scene.${conversation}`] ??= JSON.stringify(scene);
    for (const key of ['seen', 'heard']) localStorage[`lattice.since.${key}.${conversation}`] ??= now;
  }, [id, world, String(Date.now())] as const);
  await page.goto(`/c/${id}`);
  const host = page.locator('.scene-spot[data-who="0"][data-place]'), talk = page.getByTestId('talk'), since = page.locator('.since-read');
  await expect(host).toHaveCount(1);
  /** Whether the words over the scene were open on going to Chat, and will be on coming back. */
  let leftOpen = false;
  const look = async (name: string): Promise<void> => {
    if (isMobile) await page.getByTestId('look-switch-phone').click();
    else await page.getByTestId('look-switch').getByRole('button', { name }).click();
  };
  /** The letter has unfolded, and the picture has made room for it. */
  const settled = async (): Promise<void> => {
    let last = '';
    await expect.poll(async () => { const was = last; last = JSON.stringify(await talk.boundingBox()); return last === was; }, { intervals: [100] }).toBe(true);
  };
  const rectOf = (where: Where, text: string): Promise<{ x: number; y: number; to: number }> => page.locator(BOX[where]).evaluate((box, words) => {
    const nodes: Text[] = [], walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) if ((walker.currentNode as Text).data.includes(words)) nodes.push(walker.currentNode as Text);
    const node = nodes.at(-1)!, range = document.createRange(), at = node.data.lastIndexOf(words);
    node.parentElement!.scrollIntoView({ block: 'nearest' });
    range.setStart(node, at);
    range.setEnd(node, at + words.length);
    const { left, right, top, height } = range.getClientRects()[0];
    return { x: left, y: top + height / 2, to: right };
  }, text);
  return {
    id, say,
    show: async (where) => {
      if (await since.count()) await page.locator('.since').getByRole('button', { name: 'Back to the scene' }).click();
      if (await talk.count()) {
        if (where === 'talk') return;
        leftOpen = where === 'chat';
        await talk.getByRole('button', { name: where === 'chat' ? 'Open in Chat' : 'Put away' }).click();
      }
      if (where === 'chat') {
        if (await host.count()) await look('Chat');
        await expect(page.locator('[data-testid=scene]')).toHaveCount(0);
        return;
      }
      if (!await host.count()) {
        await look(world === 'moon' ? 'Moon' : 'Harbour');
        await expect(host).toHaveCount(1);
        if (leftOpen) {
          await expect(talk).toBeVisible();
          await settled();
          if (where === 'talk') return;
          await talk.getByRole('button', { name: 'Put away' }).click();
        }
      }
      if (where === 'talk') {
        await expect(page.locator('.scene-spot[data-who="0"][data-walking]')).toHaveCount(0);
        const { width } = (await host.boundingBox())!;
        await host.click({ position: { x: width / 2, y: 12 } });
        await expect(talk).toBeVisible();
        await settled();
      } else {
        await page.locator('.since-open').click();
        // It opens where it was, which is All messages once that has been open.
        const all = page.getByRole('button', { name: 'All messages' });
        await expect(all.or(since)).toBeVisible();
        if (await all.count()) await all.click();
        await expect(since).toBeVisible();
      }
    },
    select: async (where, text) => {
      const { x, y, to } = await rectOf(where, text);
      if (!isMobile) {
        await page.mouse.move(x + 0.5, y);
        await page.mouse.down();
        await page.mouse.move((x + to) / 2, y, { steps: 4 });
        await page.mouse.move(to, y, { steps: 4 });
        await page.mouse.up();
      } else await page.locator(BOX[where]).evaluate((box, words) => {
        const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
        let node: Text | null = null;
        while (walker.nextNode()) if ((walker.currentNode as Text).data.includes(words)) node = walker.currentNode as Text;
        const at = node!.data.lastIndexOf(words);
        getSelection()!.setBaseAndExtent(node!, at, node!, at + words.length);
      }, text);
      expect(await page.evaluate(() => getSelection()!.toString())).toBe(text);
    },
    press: async (where, text) => {
      const { x, y, to } = await rectOf(where, text);
      await (isMobile ? page.touchscreen.tap((x + to) / 2, y) : page.mouse.click((x + to) / 2, y));
    },
    marks: () => page.evaluate((boxes) => [...(CSS.highlights.get('lattice-annotation') ?? [])].map((each) => {
      const range = each as Range, at = range.startContainer.parentElement!;
      return { text: range.toString(), where: Object.entries(boxes).find(([, box]) => at.closest(box))?.[0] ?? 'nowhere', paragraph: at.closest('p')?.textContent ?? '' };
    }), BOX),
    notes: () => page.evaluate((conversation) => JSON.parse(localStorage.getItem(`lattice-annotations-${conversation}`) ?? '[]') as { messageId: string; quote: string; note: string }[], id),
  };
}

const marked = (where: Where) => [{ text: QUOTE, where, paragraph: 'On Monday high water is at 14:05, which leaves an hour more.' }];

for (const world of worlds) test.describe(world, () => {
  for (const where of ['chat', 'talk', 'since'] as const) test(`a note made in ${where} is on the right words in every place, and goes with the next message`, async ({ lattice, page, isMobile }, info) => {
    const { id, show, select, press, marks, notes } = await open(lattice, page, world, info.outputDir, isMobile);
    const add = page.getByTestId('annotation-add-button'), input = page.getByTestId('annotation-note-input'), save = page.getByTestId('annotation-note-save');
    await show(where);
    await select(where, QUOTE);
    await expect(add).toHaveCount(1);
    await page.screenshot({ path: info.outputPath('selected.png') });
    await (isMobile ? add.tap() : add.click());
    await input.fill('Is that the harbour or the open coast?');
    await page.screenshot({ path: info.outputPath('writing.png') });
    await save.click();
    await expect.poll(marks).toEqual(marked(where));
    await page.screenshot({ path: info.outputPath('noted.png') });
    const row = await page.locator('[data-testid="message-list"] [data-message-id]').filter({ hasText: QUOTE }).getAttribute('data-message-id');
    expect(await notes()).toMatchObject([{ messageId: row, quote: QUOTE }]);

    for (const other of (['talk', 'since', 'chat'] as const)) {
      await show(other);
      await expect.poll(marks).toEqual(marked(other));
      await press(other, QUOTE);
      await expect(input).toHaveValue(/^Is that the harbour or the open coast\?/);
      await page.screenshot({ path: info.outputPath(`again-${other}.png`) });
      await input.fill(`Is that the harbour or the open coast? Seen in ${other}.`);
      await save.click();
      await expect(input).toHaveCount(0);
    }
    expect(await notes()).toHaveLength(1);

    const sent = page.waitForRequest((request) => request.method() === 'POST' && request.url().endsWith(`/api/harness/${id}/send`));
    await page.getByRole('textbox').last().fill('And Tuesday?');
    await page.keyboard.press('Enter');
    expect(((await sent).postDataJSON() as { input: string }).input)
      .toBe(`[Notes on your earlier output]\n1. Re: "${QUOTE}"\n   Note: Is that the harbour or the open coast? Seen in chat.\n[/Notes]\n\nAnd Tuesday?`);
    await expect.poll(notes).toEqual([]);
    await expect.poll(marks).toEqual([]);
  });

  test('a note on words that are put away or scrolled out of sight is not under the picture', async ({ lattice, page, isMobile }, info) => {
    const { show, select, marks, say } = await open(lattice, page, world, info.outputDir, isMobile);
    const input = page.getByTestId('annotation-note-input');
    await show('talk');
    await select('talk', QUOTE);
    await (isMobile ? page.getByTestId('annotation-add-button').tap() : page.getByTestId('annotation-add-button').click());
    await input.fill('Which one?');
    await page.getByTestId('annotation-note-save').click();
    await expect.poll(marks).toEqual(marked('talk'));
    await say(Array.from({ length: 14 }, (_, i) => `Marker ${i + 1} is dry at every tide.`).join('\n\n'));
    await page.locator('.talk-list').evaluate((it) => { it.dispatchEvent(new Event('touchmove', { bubbles: true })); it.scrollTop = it.scrollHeight; });
    await page.waitForTimeout(400);
    const spot = await page.evaluate(() => { const { left, top, width, height } = ([...CSS.highlights.get('lattice-annotation')!][0] as Range).getBoundingClientRect(); return { x: left + width / 2, y: top + height / 2 }; });
    expect(spot.y).toBeLessThan((await page.locator('.talk-list').boundingBox())!.y);
    if (spot.y > 80) await page.mouse.click(spot.x, spot.y);
    await page.waitForTimeout(200);
    await expect(input).toHaveCount(0);
    if (await page.getByTestId('talk').count()) await page.getByTestId('talk').getByRole('button', { name: 'Put away' }).click();
    await expect.poll(marks).toEqual([]);
    // It is there again in the scene after a reload.
    await page.reload();
    await expect(page.locator('.scene-spot[data-who="0"][data-place]')).toHaveCount(1);
    await show('talk');
    await expect.poll(marks).toEqual(marked('talk'));
  });

  test('writing a note part way through a new reply leaves the place and what is new as they were', async ({ lattice, page, isMobile }, info) => {
    const { show, select, say } = await open(lattice, page, world, info.outputDir, isMobile);
    await say(Array.from({ length: 14 }, (_, i) => `Marker ${i + 1} is checked, and the path there is dry at every tide of the day.`).join('\n\n'));
    const list = page.locator('.talk-list'), heard = () => page.evaluate(() => Object.entries(localStorage).filter(([key]) => /^lattice\.since\.(seen|heard)/.test(key)).sort().join());
    await show('talk');
    await expect(page.locator('.talk-fresh')).toHaveText('New reply');
    await page.waitForTimeout(200);
    await list.evaluate((it) => { it.dispatchEvent(new Event('touchmove', { bubbles: true })); it.scrollTop += 60; });
    await select('talk', 'Marker 3 is checked');
    const before = [await list.evaluate((it) => it.scrollTop), await heard()];
    await (isMobile ? page.getByTestId('annotation-add-button').tap() : page.getByTestId('annotation-add-button').click());
    await page.getByTestId('annotation-note-input').fill('Including Sunday?');
    await page.getByTestId('annotation-note-save').click();
    await page.waitForTimeout(300);
    expect([await list.evaluate((it) => it.scrollTop), await heard()]).toEqual(before);
    await page.getByTestId('talk').getByRole('button', { name: 'Put away' }).click();
    await show('talk');
    await expect(page.locator('.talk-fresh')).toHaveText('New reply');
    expect(await list.evaluate((it) => it.scrollTop)).toBe(before[0]);
  });

  test('a passage is asked about from the scene without moving the chat under it', async ({ lattice, page, isMobile }, info) => {
    const { show, select } = await open(lattice, page, world, info.outputDir, isMobile, `${Array.from({ length: 30 }, (_, i) => `Marker ${i + 1} is dry.`).join('\n\n')}\n\n${REPLY}`);
    const chat = page.locator(BOX.chat);
    await show('talk');
    await chat.evaluate((it) => { it.dispatchEvent(new WheelEvent('wheel', { deltaY: -300, bubbles: true })); it.scrollTop -= 300; });
    await page.waitForTimeout(300);
    const before = await chat.evaluate((it) => it.scrollTop);
    await select('talk', QUOTE);
    const ask = page.getByTestId('annotation-ask-button');
    await (isMobile ? ask.tap() : ask.click());
    await expect(page.getByTestId(isMobile ? 'side-question-sheet' : 'side-question-popover')).toBeVisible();
    await page.waitForTimeout(200);
    await page.screenshot({ path: info.outputPath('asking.png') });
    expect(await chat.evaluate((it) => [it.scrollTop, (it as HTMLElement).style.paddingBottom])).toEqual([before, '']);
  });

  test('a picture in a reply takes a note over the scene as in Chat', async ({ lattice, page, isMobile }, info) => {
    test.skip(isMobile, 'the box is drawn with the mouse here');
    const { show, say, notes } = await open(lattice, page, world, info.outputDir, isMobile);
    const picture = path.join(info.outputDir, 'tides.png');
    writeFileSync(picture, await page.screenshot());
    await say(`Here is the table.\n\n![Tide table](${picture})`);
    for (const [i, where] of (['chat', 'talk', 'since'] as const).entries()) {
      await show(where);
      await page.locator(BOX[where]).locator('[data-viewable-image]').last().click();
      const shown = page.locator('[role="dialog"] img').last();
      await expect(shown).toBeVisible();
      await page.waitForTimeout(400);
      await page.getByRole('button', { name: 'Add note' }).click();
      const { x, y, width, height } = (await shown.boundingBox())!;
      await page.mouse.move(x + width * 0.3, y + height * (0.2 + i * 0.2));
      await page.mouse.down();
      await page.mouse.move(x + width * 0.5, y + height * (0.3 + i * 0.2), { steps: 5 });
      await page.mouse.up();
      await page.screenshot({ path: info.outputPath(`picture-${where}.png`) });
      await page.locator('[role="dialog"] textarea').fill(`From ${where}`);
      await page.keyboard.press('Enter');
      await expect.poll(async () => (await notes()).length).toBe(i + 1);
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await expect(shown).toHaveCount(0);
    }
    expect(new Set((await notes()).map(({ messageId }) => messageId)).size).toBe(1);
  });

  test('on a phone, Chat offers a reaction again after the reply has been open over the scene', async ({ lattice, page, isMobile }, info) => {
    test.skip(!isMobile, 'only the bar on a phone has it');
    const { show, select } = await open(lattice, page, world, info.outputDir, isMobile);
    await show('talk');
    await select('talk', QUOTE);
    await expect(page.getByTestId('selection-copy-message')).toHaveCount(1);
    await expect(page.getByTestId('selection-react')).toHaveCount(0);
    await show('chat');
    await select('chat', QUOTE);
    await expect(page.getByTestId('selection-react')).toHaveCount(1);
    await expect(page.getByTestId('selection-copy-message')).toHaveCount(1);
  });

  test('a worker’s report in All messages takes no note, which would be sent as one on the coordinator’s words', async ({ lattice, page, isMobile }, info) => {
    const { id, show, select } = await open(lattice, page, world, info.outputDir, isMobile);
    await lattice.call('/api/test/inject-message', { sessionId: id, role: 'worker', content: 'The last ferry back is at six.', extra: { worker: 'conv-ferry-times' } });
    await show('since');
    await select('since', 'last ferry back');
    await page.waitForTimeout(300);
    await expect(page.getByTestId('annotation-add-button')).toHaveCount(0);
  });
});
