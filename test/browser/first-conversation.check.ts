/**
 * The first conversation on a new install: one question at the camp, and the answer is the first message.
 * The agents are scripted, and the phone's keyboard is only its effect on the visible part of the page.
 */
import fs from 'node:fs';
import type { Page, TestInfo } from '@playwright/test';
import { goToView, test, expect, type Lattice } from './lattice';

const QUESTION = 'Is there something that you want to happen or need to get done?';
const ANSWER = 'I need to tell my landlord the boiler is broken again';
/** Only what the answer said. The rest is asked for. */
const RESULT = 'Here is a message you can send:\n\n> Hello, the boiler has broken down again. Please could you send somebody to repair it, and let me know when they can come?\n\nWhen did it stop working? I can add that.';
const GUIDE = 'Their first conversation\n';

type SignIn = { claude?: boolean; codex?: boolean };
/** A new install, with these agents signed in on it. Answered in the page, as WebKit's push worker goes round page.route. */
async function newInstall(page: Page, lattice: Lattice, info: TestInfo, signIn: SignIn = { claude: true }): Promise<void> {
  await lattice.call('/api/test/reset', {});
  const folder = info.outputPath('work');
  fs.mkdirSync(folder, { recursive: true });
  await lattice.call('/api/config', { server: { defaultWorkingDirectory: folder } }, 'PUT');
  await page.addInitScript((first) => {
    const signIn = { ...first, ...JSON.parse(sessionStorage.getItem('signed-in') ?? '{}') as object } as typeof first;
    Object.assign(window, { signIn: (who: object) => { Object.assign(signIn, who); sessionStorage.setItem('signed-in', JSON.stringify(who)); } });
    const fetched = window.fetch.bind(window), json = (body: object): Response => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
    window.fetch = async (...asked) => {
      const [what] = asked, url = typeof what === 'string' ? what : what instanceof URL ? what.href : what.url;
      if (url.includes('/provider-auth/claude/status')) return json({ available: true, installed: true, status: { loggedIn: signIn.claude === true } });
      if (url.includes('/provider-auth/codex/status')) return json({ available: true, installed: true, loggedIn: signIn.codex === true });
      if (url.includes('/provider-auth/antigravity/status')) return json({ signIn: 'not-installed' });
      return fetched(...asked);
    };
  }, signIn);
}
const box = (page: Page) => page.locator('.cm-content');
const letter = (page: Page) => page.getByTestId('talk');
const told = (lattice: Lattice, id: string) => lattice.call<{ told: string; heard: string[] }>(`/api/test/told/${id}`, undefined, 'GET');
async function answer(page: Page, text: string): Promise<string> {
  // It takes nothing until the settings are in.
  await expect(box(page)).toHaveAttribute('contenteditable', 'true');
  await box(page).click();
  // A gap no person types faster than. With none at all, the reply box on any page can set off React's guard against endless updates.
  await page.keyboard.type(text, { delay: 10 });
  await expect(box(page)).toContainText(text);
  await page.getByTestId('send-button').click();
  await page.waitForURL(/\/c\/./);
  return new URL(page.url()).pathname.split('/')[2];
}
/** The keyboard comes up over this much of the page, and iOS moves what is left of it `down`. */
const keyboard = (page: Page, by: number, down = 0): Promise<void> => page.evaluate(([by, down]) => {
  const view = window.visualViewport!;
  Object.defineProperty(view, 'height', { configurable: true, get: () => innerHeight - by });
  Object.defineProperty(view, 'offsetTop', { configurable: true, get: () => down });
  view.dispatchEvent(new Event('resize'));
}, [by, down] as const);

test('the answer is the first message of an ordinary session, had in the same camp', async ({ page, lattice }, info) => {
  await newInstall(page, lattice, info);
  await page.goto('/');
  await expect(letter(page)).toContainText(QUESTION);
  await expect(page.locator('.first-opening button:visible').filter({ hasText: /tutorial|example|first task/i })).toHaveCount(0);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: info.outputPath('1-question.png') });
  const id = await answer(page, ANSWER);
  await expect(letter(page)).toContainText(ANSWER);
  await page.screenshot({ path: info.outputPath('2-sent.png') });

  const { told: first } = await told(lattice, id);
  expect(first.split('\n---\n').at(-1)?.trim()).toBe(ANSWER);
  expect(first.split(GUIDE)).toHaveLength(2);
  expect(first).toContain(QUESTION);
  const { character } = await lattice.call<{ character: { role: string } }>(`/api/conv/${id}/character`, undefined, 'GET');
  expect(character.role).toBe('solo');

  await lattice.call(`/api/test/act/${id}`, { say: RESULT, end: true });
  await expect(letter(page)).toContainText('let me know when they can come');
  await page.waitForTimeout(1200);
  await page.screenshot({ path: info.outputPath('3-result.png') });
  // Their card says who they are to the user. Which model it is stays by the reply box.
  await letter(page).getByRole('button', { name: 'Put away' }).click();
  const host = page.locator('.scene-spot[data-who="0"]');
  await expect(host).toHaveAttribute('aria-label', /^[^,]+, Your AI assistant, /);
  if (await page.evaluate(() => matchMedia('(any-hover: hover)').matches)) {
    // Playwright's own hover scrolls the picture when the letter, on its way out, is still over them.
    const at = (await host.boundingBox())!;
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    await expect(page.locator('.person-on > b')).toHaveText('Your AI assistant');
    await page.screenshot({ path: info.outputPath('4-card.png') });
  }

  // What they say next goes on from the result, without the guidance again.
  await box(page).click();
  await page.keyboard.type('Make it firmer');
  await page.getByTestId('send-button').click();
  await expect.poll(async () => (await told(lattice, id)).heard.join('\n')).toContain('Make it firmer');
  expect((await told(lattice, id)).heard.join('\n')).not.toContain(GUIDE);
  await lattice.call(`/api/test/act/${id}`, { say: 'Firmer now: it asks for a date.', end: true });
  await expect(letter(page)).toContainText('it asks for a date');

  // Coming back, it is the same conversation, and Home is Home.
  await page.goto(`/c/${id}`);
  await expect(page.locator('.scene-spot[data-who="0"]')).toBeVisible();
  await page.locator('.scene-spot[data-who="0"]').click();
  await expect(letter(page)).toContainText('it asks for a date');
  await page.goto('/');
  await expect(page.locator('.home-frame')).toBeVisible();
  await expect(page.getByTestId('first-run')).toHaveCount(0);
  const { conversationId } = await lattice.call<{ conversationId: string }>('/api/conv/create', { provider: 'claude', workingDirectory: info.outputPath('work'), message: 'Something else.' });
  expect((await told(lattice, conversationId)).told).not.toContain(GUIDE);
});

test('somebody unsure is helped by a question, and a prompt they can take elsewhere', async ({ page, lattice }, info) => {
  await newInstall(page, lattice, info);
  await page.goto('/');
  const id = await answer(page, 'not sure really');
  const { told: first } = await told(lattice, id);
  // Taken from what it was told, as it would.
  const prompt = first.split('```text\n')[1].split('```')[0].split('\n').map((line) => line.trim()).join('\n').trim();
  expect(prompt.replaceAll('\n', ' ')).toMatch(/^Based only on what I’ve told you, .* confidential details and guesses\.$/);
  await lattice.call(`/api/test/act/${id}`, { say: 'That’s fine, we can find something. What does a normal week look like for you?', end: true });
  await expect(letter(page)).toContainText('normal week');
  await page.waitForTimeout(1200);
  await page.screenshot({ path: info.outputPath('1-unsure.png') });
  await box(page).click();
  await page.keyboard.type('I run a small bakery. I use ChatGPT a bit');
  await page.getByTestId('send-button').click();
  await expect.poll(async () => (await told(lattice, id)).heard.join('\n')).toContain('small bakery');
  // Their own work first. The shortcut is one sentence, and its prompt waits to be wanted.
  await lattice.call(`/api/test/act/${id}`, { say: 'What do you keep putting off at the bakery? Tell me and we can make a start on it.\n\nIf ChatGPT already knows you, I can also give you a prompt that gets it to introduce you.', end: true });
  await expect(letter(page)).toContainText('What do you keep putting off');
  await page.waitForTimeout(1200);
  await page.screenshot({ path: info.outputPath('2-offer.png') });
  await box(page).click();
  await page.keyboard.type('yes');
  await page.getByTestId('send-button').click();
  await expect.poll(async () => (await told(lattice, id)).heard.at(-1)).toContain('yes');
  await lattice.call(`/api/test/act/${id}`, { say: `Paste this into ChatGPT:\n\n\`\`\`text\n${prompt}\n\`\`\`\n\nRead over what it writes, change anything you like, and paste it here.`, end: true });
  await expect(letter(page)).toContainText('paste it here');
  await page.waitForTimeout(1200);
  await page.screenshot({ path: info.outputPath('3-prompt.png') });
  // Copied whole, and pasted back as an ordinary message.
  await page.evaluate(() => { document.addEventListener('copy', () => { Object.assign(window, { copied: (document.activeElement as HTMLTextAreaElement).value }); }); });
  await letter(page).getByRole('button', { name: /^copy(?! response)/i }).first().click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { copied?: string }).copied?.trim())).toBe(prompt);

  // What ChatGPT wrote comes back as a message like any other, line breaks and all, and is worked on.
  const pasted = 'I run a small bakery with two staff.\nI use WhatsApp and a paper diary.\nI would like help with the weekly rota.';
  await box(page).fill(pasted);
  await page.getByTestId('send-button').click();
  await expect.poll(async () => (await told(lattice, id)).heard.join('\n')).toContain(pasted);
  await lattice.call(`/api/test/act/${id}`, { say: 'Let’s take the rota off your plate. Here is a blank week with a row for each of you to start from. Which days are you open?', end: true });
  await expect(letter(page)).toContainText('Which days are you open?');
});

test('a project chosen directly is led the same way', async ({ page, lattice }, info) => {
  await newInstall(page, lattice, info);
  await page.goto('/new?coordinator=1');
  await expect(page.getByTestId('start-project')).toHaveAttribute('aria-checked', 'true');
  const id = await answer(page, 'Plan the village fair');
  const { told: first } = await told(lattice, id);
  expect(first).toContain(GUIDE);
  expect(first).toContain('chose to start a project');
});

test('signed out, it asks which agent first, and then starts on that one', async ({ page, lattice }, info) => {
  await newInstall(page, lattice, info, {});
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Which agent do you use?' })).toBeVisible();
  await expect(page.getByTestId('first-opening')).toHaveCount(0);
  await page.evaluate(() => { (window as unknown as { signIn: (who: object) => void }).signIn({ codex: true }); });
  await page.reload();
  await expect(letter(page)).toContainText(QUESTION);
  const asked = page.waitForRequest((request) => request.url().endsWith('/api/conv/create'));
  await answer(page, ANSWER);
  expect((await asked).postDataJSON()).toMatchObject({ provider: 'codex', message: ANSWER });
});

test('with talk kept out of the scene, it is asked over the landscape and answered in the transcript', async ({ page, lattice }, info) => {
  await newInstall(page, lattice, info);
  await page.addInitScript(() => { localStorage.setItem('lattice.classicConversation', 'true'); });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: QUESTION })).toBeVisible();
  await page.screenshot({ path: info.outputPath('1-classic.png') });
  await answer(page, ANSWER);
  await expect(page.getByTestId('message-list').getByText(ANSWER)).toBeInViewport();
  await expect(page.getByTestId('scene')).toHaveCount(0);
});

test('it is a conversation in the ordinary views, with the same person in each and the transcript under them', async ({ page, lattice }, info) => {
  await newInstall(page, lattice, info);
  await page.goto('/');
  const id = await answer(page, ANSWER);
  await lattice.call(`/api/test/act/${id}`, { say: RESULT, end: true });
  await expect(letter(page)).toContainText('I can add that');
  const who = async (): Promise<string> => (await page.locator('.scene-spot[data-who="0"]').getAttribute('aria-label'))!.split(',')[0];
  const name = await who();
  await page.getByTestId('transcript-switch').click();
  await expect(page.getByTestId('message-list').getByText('I can add that')).toBeInViewport();
  await page.getByTestId('transcript-switch').click();
  await expect(letter(page)).toContainText('I can add that');
  await goToView(page, 'Moon');
  await expect(page.getByTestId('scene')).toHaveAttribute('data-world', 'moon');
  expect(await who()).toBe(name);
  await goToView(page, 'Classic');
  await expect(page.getByTestId('scene')).toHaveCount(0);
  await expect(page.getByTestId('message-list').getByText('I can add that')).toBeInViewport();
  await page.reload();
  await expect(page.getByTestId('message-list').getByText('I can add that')).toBeVisible();
  await expect(page.getByTestId('scene')).toHaveCount(0);
});

for (const [picked, stored, world] of [['Classic', { 'lattice.scene.default': '"classic"' }, null], ['the Moon', { 'lattice.scene.default': '"moon"' }, 'moon'], ['the Moon for Pixel Art only', { 'lattice.scene-last.default': '"moon"' }, 'moon']] as const) {
  test(`with ${picked} picked in Settings already, it is asked and answered there`, async ({ page, lattice }, info) => {
    await newInstall(page, lattice, info);
    await page.addInitScript((kept) => { Object.assign(localStorage, kept); }, stored);
    await page.goto('/');
    if (world) await expect(page.getByTestId('scene')).toHaveAttribute('data-world', world);
    else await expect(page.getByRole('heading', { name: QUESTION })).toBeVisible();
    await answer(page, ANSWER);
    if (world) {
      await expect(page.getByTestId('scene')).toHaveAttribute('data-world', world);
      await expect(letter(page)).toContainText(ANSWER);
    } else {
      await expect(page.getByTestId('message-list').getByText(ANSWER)).toBeInViewport();
      await expect(page.getByTestId('scene')).toHaveCount(0);
    }
  });
}

for (const [size, width, height, keys, down] of [['app', 390, 844, 336, 0], ['safari', 390, 664, 290, 120], ['se', 375, 553, 260, 0]] as const) {
  test(`${size}: with a keyboard up, the question, the answer and Send are all in sight`, async ({ page, lattice }, info) => {
    await page.setViewportSize({ width, height });
    await newInstall(page, lattice, info);
    await page.goto('/');
    await expect(letter(page)).toContainText(QUESTION);
    await page.waitForTimeout(2000);
    await page.screenshot({ path: info.outputPath(`${size}-1-question.png`) });
    await box(page).click();
    await page.keyboard.type('Write to my landlord about the boiler');
    await keyboard(page, keys, down);
    await page.waitForTimeout(2000);
    await page.screenshot({ path: info.outputPath(`${size}-2-keyboard.png`) });
    const within = async (what: ReturnType<typeof letter>): Promise<void> => {
      const { y, height: tall } = (await what.boundingBox())!;
      expect(y).toBeGreaterThanOrEqual(down);
      expect(y + tall).toBeLessThanOrEqual(height - keys + down);
    };
    await within(letter(page).getByText(QUESTION));
    await within(box(page));
    await within(page.getByTestId('send-button'));
    await expect(page.getByRole('button', { name: 'Open sessions sidebar' })).toBeHidden();
    const list = letter(page).locator('.talk-list');
    expect(await list.evaluate((it) => it.scrollHeight - it.clientHeight)).toBeLessThanOrEqual(2);
    await keyboard(page, 0);
    await page.waitForTimeout(600);
    await page.screenshot({ path: info.outputPath(`${size}-3-down.png`) });
    await expect(box(page)).toContainText('Write to my landlord');
    await page.getByRole('button', { name: 'Open sessions sidebar' }).click();
    await expect(page.getByText('No projects yet')).toBeVisible();
  });
}

for (const [size, width, height, keys] of [['app', 390, 844, 336], ['safari', 390, 664, 290], ['se', 375, 553, 260], ['shortest', 320, 568, 253]] as const) {
  test(`${size}: with a keyboard up, the first result can be read while replying to it`, async ({ page, lattice, isMobile }, info) => {
    test.skip(!isMobile, 'only a touch screen holds the reply box over a keyboard');
    await page.setViewportSize({ width, height });
    await newInstall(page, lattice, info);
    await page.goto('/');
    const id = await answer(page, ANSWER);
    await lattice.call(`/api/test/act/${id}`, { say: RESULT, end: true });
    await expect(letter(page)).toContainText('I can add that');
    await page.waitForTimeout(1500);
    const tall = (): Promise<number> => letter(page).locator('.talk-list').evaluate((it) => it.clientHeight), before = await tall();
    await box(page).click();
    await page.keyboard.type('It stopped');
    await keyboard(page, keys);
    await page.waitForTimeout(2000);
    await page.screenshot({ path: info.outputPath(`${size}-reply.png`) });
    const list = (await letter(page).locator('.talk-list').boundingBox())!, send = (await page.getByTestId('send-button').boundingBox())!;
    expect(send.y + send.height).toBeLessThanOrEqual(height - keys);
    // At least four lines of it on an iPhone SE, where it had come down to one.
    expect(list.height).toBeGreaterThanOrEqual(96);
    expect(list.y + list.height).toBeLessThanOrEqual((await page.locator('.lattice-dock').boundingBox())!.y);
    await expect(letter(page).locator('.talk-more:visible, .talk-tools:visible')).toHaveCount(0);
    // With the keyboard away, whoever said it is back, and so are the buttons.
    await keyboard(page, 0);
    await expect(letter(page).getByRole('button', { name: 'Put away' })).toBeVisible();
    await expect(box(page)).toContainText('It stopped');
    await page.waitForTimeout(1500);
    await page.screenshot({ path: info.outputPath(`${size}-reply-after.png`) });
    // As much of it is in sight as there was.
    expect(await tall()).toBeGreaterThanOrEqual(before - 2);
  });
}

for (const [size, width, height, keys] of [['app', 390, 844, 336], ['se', 375, 553, 260], ['shortest', 320, 568, 253]] as const) {
  test(`${size}: a project's reply can be read as well while answering it, and answered on the letter once the keyboard has gone`, async ({ page, lattice, isMobile }, info) => {
    test.skip(!isMobile, 'only a touch screen holds the reply box over a keyboard');
    await page.setViewportSize({ width, height });
    await newInstall(page, lattice, info);
    await page.addInitScript(() => { localStorage.setItem('lattice.scene.default', '"harbour"'); });
    await page.goto('/new?coordinator=1');
    const id = await answer(page, ANSWER);
    await lattice.call(`/api/test/act/${id}`, { say: RESULT, end: true });
    if (!await letter(page).isVisible()) await page.locator('.scene-spot[data-who="0"]').click();
    await expect(letter(page)).toContainText('I can add that');
    const choices = letter(page).getByRole('group', { name: 'Quick replies' }), field = letter(page).getByRole('textbox', { name: /^Reply to / });
    await expect(field).toBeVisible();
    await expect(choices).toHaveCount(0);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: info.outputPath(`${size}-project-1.png`) });
    await box(page).last().click();
    await page.keyboard.type('It stopped');
    await keyboard(page, keys);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: info.outputPath(`${size}-project-2-keyboard.png`) });
    await expect(field).toBeHidden();
    const list = (await letter(page).locator('.talk-list').boundingBox())!, dock = (await page.locator('.lattice-dock').boundingBox())!, room = (await page.getByTestId('scene').boundingBox())!;
    expect(list.y).toBeGreaterThanOrEqual(room.y);
    expect(list.y + list.height).toBeLessThanOrEqual(dock.y);
    expect(list.height).toBeGreaterThanOrEqual(96);
    await keyboard(page, 0);
    await expect(field).toBeVisible();
    await expect(box(page).last()).toContainText('It stopped');
    await page.waitForTimeout(1500);
    await page.screenshot({ path: info.outputPath(`${size}-project-3-after.png`) });
    await field.click();
    await expect(field).toBeFocused();
    await page.waitForTimeout(1000);
    await page.screenshot({ path: info.outputPath(`${size}-project-4-choices.png`) });
    await expect(choices.getByRole('button', { name: 'Sounds good' })).toBeInViewport({ ratio: 1 });
    // The keyboard it brings up is for the letter's own field, which keeps the quick replies over it.
    await keyboard(page, keys);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: info.outputPath(`${size}-project-5-choices-keyboard.png`) });
    await expect(choices).toBeVisible();
    const own = (await field.boundingBox())!;
    expect(own.y + own.height).toBeLessThanOrEqual(height - keys);
    await expect(box(page).last()).toContainText('It stopped');
  });
}

test('on a phone held sideways, the question is clear of the answer', async ({ page, lattice }, info) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await newInstall(page, lattice, info);
  await page.goto('/');
  await expect(letter(page)).toContainText(QUESTION);
  await page.waitForTimeout(800);
  await page.screenshot({ path: info.outputPath('sideways.png') });
  const question = (await letter(page).getByText(QUESTION).boundingBox())!, dock = (await page.locator('.first-opening .lattice-dock').boundingBox())!;
  expect(question.y).toBeGreaterThanOrEqual(0);
  expect(question.y + question.height).toBeLessThanOrEqual(dock.y);
});
