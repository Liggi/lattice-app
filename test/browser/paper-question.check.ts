/** Questions written on the letter in a scene: what they rest on and their answers together, their pictures in the shared viewer, and the ways about one that is longer than the letter. */
import { mkdirSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { test, expect, worlds, type Lattice, type Project } from './lattice';

/** `QUESTION_SHOTS=<folder>` keeps a picture of each state, and `QUESTION_IMAGES=<folder>` takes the evidence from there rather than drawing it. */
const { QUESTION_SHOTS: shots, QUESTION_IMAGES: given } = process.env;

const CHOICES = [
  { label: 'Open when I return', recommended: true, consequence: 'You’ll see the question when you come back, without interrupting a live conversation.' },
  { label: 'Wait for a tap', consequence: 'Keep the scene clear. You could miss the prompt above the reply box.' },
  { label: 'Open straight away', consequence: 'Show the question as soon as it arrives, even while you’re reading.' },
];
const BEFORE = 'I tried both scenes on a phone. The yellow question mark is easy to spot on the Moon, but it blends into the lights in Harbour.\n\nTapping Answer takes you straight to the question. If you’re halfway through reading a long reply, opening it automatically would move you away from that paragraph.';
const SHORT = ['Today you have to tap Answer. An open question covers much of the scene on a phone.'];
const LONG = [...SHORT,
  'In Harbour the yellow question mark blends into the lights. On the Moon it stands out against the snow. The screenshots show what you see before and after opening the question in each scene.',
  'Opening it moves the view away from whatever you were reading. If you’re partway through a reply, you have to find your place again. A message you’re writing will stay in the reply box.',
  'You might switch between Moon and Harbour while the question is open. In that case the same question will follow you. This only changes what happens when someone first asks you a question.'];

async function pictures(page: Page, folder: string, captions: Record<string, string>, size = { width: 390, height: 844 }): Promise<{ src: string; caption: string }[]> {
  mkdirSync(folder, { recursive: true });
  const drawing = given ? null : await page.context().browser()!.newPage({ viewport: size });
  const all = [];
  for (const [file, caption] of Object.entries(captions)) {
    const path = given ? `${given}/${file}.png` : `${folder}/${file}.png`;
    if (drawing) {
      await drawing.setContent(`<body style="margin:0;background:hsl(${caption.length * 47 % 360} 40% 45%);color:#fff;font:40px sans-serif;padding:60px 24px">${caption}`);
      await drawing.screenshot({ path });
    }
    all.push({ src: `/api/images?path=${encodeURIComponent(path)}`, caption });
  }
  await drawing?.close();
  return all;
}
const shared = (page: Page, folder: string) => pictures(page, folder, {
  'entry-harbour': 'Harbour before you tap Answer', 'current-harbour': 'Harbour with the question open',
  'entry-moon': 'Moon before you tap Answer', 'current-moon': 'Moon with the question open',
});

async function ask(lattice: Lattice, project: Project, body: object, say = BEFORE): Promise<string> {
  await project.act(project.coordinator, { say, end: true });
  const { id } = await lattice.call<{ id: string }>(`/api/harness/${project.coordinator}/decisions`, { question: 'Should questions open automatically?', requestKind: 'decision', context: SHORT, options: CHOICES, ...body });
  await project.act(project.coordinator, { end: true });
  return id;
}
const paper = (page: Page) => page.locator('[data-ask] .paper');
const list = (page: Page) => page.locator('.talk-list');
const at = (page: Page): Promise<number> => list(page).evaluate((it) => it.scrollTop);
const onwards = (page: Page) => page.locator('.talk > .talk-more:visible');
async function open(page: Page): Promise<void> {
  await page.getByRole('button', { name: /Answer$/ }).filter({ hasText: 'Answer' }).first().click();
  await expect(paper(page).locator('h2')).toBeInViewport({ ratio: 0.98 });
}
/** The letter goes with whoever it is from until they are where they answer from. Pressed on the way, Playwright scrolls the list to try again. */
async function still(page: Page): Promise<void> {
  await expect.poll(() => page.locator('.talk').evaluate(async (it) => {
    const from = JSON.stringify(it.getBoundingClientRect());
    await new Promise((later) => { setTimeout(later, 250); });
    return JSON.stringify(it.getBoundingClientRect()) === from;
  })).toBe(true);
}
/** The whole question can be read and answered at once, and whoever asks stands clear under it. */
async function allInSight(page: Page): Promise<void> {
  await expect(async () => {
    const seen = await page.evaluate(() => {
      const box = (of: string) => document.querySelector(of)!.getBoundingClientRect();
      const scene = box('.scene'), letter = box('.talk'), words = box('.talk-list'), who = box('.scene-spot[data-bearing=asking]');
      return { over: letter.top - scene.top, clear: who.top - letter.bottom, under: scene.bottom - who.bottom, head: box('.paper .ask-head').top - words.top, foot: words.bottom - box('.paper .ask-foot').bottom };
    });
    for (const gap of Object.values(seen)) expect(gap, JSON.stringify(seen)).toBeGreaterThanOrEqual(-1);
  }).toPass({ timeout: 8000 });
  await expect(onwards(page)).toHaveCount(0);
  await still(page);
}

for (const world of worlds) test.describe(world, () => {
  let shoot: (page: Page, name: string) => Promise<void>, fixture: Project, folder: string;
  test.beforeEach(async ({ lattice }, info) => {
    fixture = await lattice.createProject({ name: 'Project views', workers: 0, archived: true });
    folder = info.outputPath('images');
    shoot = async (page, name) => {
      if (!shots) return;
      await page.waitForTimeout(900);
      await page.screenshot({ path: `${shots}/${info.project.name}/${world}-${name}.png` });
    };
  });

  test('three answers fit on arrival with the reason and four shared images, and the images give the place back', async ({ lattice, page, openProject }) => {
    await ask(lattice, fixture, { artifact: { kind: 'image', label: 'Before and after opening', images: await shared(page, folder) } });
    await openProject(fixture, { world });
    await open(page);
    await allInSight(page);
    await expect(paper(page)).toContainText(SHORT[0]);
    await shoot(page, 'evidence');
    const top = await at(page), viewer = page.locator('[data-image-viewer]');
    await paper(page).getByRole('button', { name: '4 images' }).click();
    await expect(viewer.locator('[data-image-viewer-position]')).toHaveText('1 of 4');
    await viewer.locator('[data-image-viewer-next]').click();
    await expect(viewer.locator('[data-image-viewer-caption]')).toHaveText('Harbour with the question open');
    await shoot(page, 'evidence-open');
    await page.keyboard.press('Escape');
    await expect(viewer).toHaveCount(0);
    expect(await at(page)).toBeCloseTo(top, 0);
    await allInSight(page);
    const answered = page.waitForRequest((request) => request.url().endsWith('/answer'));
    await paper(page).getByRole('button', { name: /^Wait for a tap/ }).click();
    expect((await answered).postDataJSON()).toEqual({ answer: 'Wait for a tap' });
    await expect(paper(page)).toHaveCount(0);
    await shoot(page, 'answered');
    // The picture was brought down to make room, and goes back.
    await page.getByRole('button', { name: 'Put away', exact: true }).click();
    await expect.poll(() => page.locator('.scene-ground').evaluate((it) => getComputedStyle(it).top)).toBe('0px');
  });

  test('one without pictures has its reason too, and the reply before it is a tap away and back', async ({ lattice, page, openProject }) => {
    await ask(lattice, fixture, {});
    await openProject(fixture, { world });
    await open(page);
    await allInSight(page);
    await expect(paper(page)).toContainText(SHORT[0]);
    await shoot(page, 'context');
    const top = await at(page);
    await paper(page).getByRole('button', { name: 'Previous reply' }).click();
    await expect(page.locator('.talk-line p').filter({ hasText: 'yellow question mark' })).toBeInViewport({ ratio: 0.9 });
    await shoot(page, 'previous-reply');
    await onwards(page).filter({ hasText: 'Question' }).click();
    await expect.poll(() => at(page)).toBeCloseTo(top, 0);
    await allInSight(page);
  });

  test('a picture captioned with an answer stands with it, and pressing the picture is not answering', async ({ lattice, page, openProject }) => {
    const images = await pictures(page, folder, { 'view-harbour': 'Harbour', 'view-moon': 'Moon' });
    const options = [{ label: 'Harbour', consequence: 'Start on the docks.', recommended: true }, { label: 'Moon', consequence: 'Start at the lunar base.' }];
    await ask(lattice, fixture, { question: 'Which scene should new projects start in?', context: ['Existing projects keep their current scene.'], options, artifact: { kind: 'image', label: 'New project', images } }, 'I checked the two scenes on my phone.');
    await openProject(fixture, { world });
    await open(page);
    await allInSight(page);
    await shoot(page, 'pair');
    for (const label of ['Harbour', 'Moon']) {
      const picture = (await paper(page).getByRole('button', { name: `Open ${label}` }).boundingBox())!, answer = (await paper(page).getByRole('button', { name: new RegExp(`^${label}`) }).boundingBox())!;
      expect(picture.y + picture.height).toBeLessThanOrEqual(answer.y + 1);
      expect(Math.abs(picture.x + picture.width / 2 - answer.x - answer.width / 2)).toBeLessThan(3);
    }
    const sent: string[] = [];
    page.on('request', (request) => { if (request.url().endsWith('/answer')) sent.push(request.postDataJSON().answer as string); });
    await paper(page).getByRole('button', { name: 'Open Moon' }).click();
    await expect(page.locator('[data-image-viewer-caption]')).toHaveText('Moon');
    await page.locator('[data-image-viewer-close]').click();
    expect(sent).toEqual([]);
    // Pressed on one and let go of on the one beside it.
    const from = (await paper(page).getByRole('button', { name: /^Harbour/ }).boundingBox())!, to = (await paper(page).getByRole('button', { name: /^Moon/ }).boundingBox())!;
    await page.mouse.move(from.x + 40, from.y + 20);
    await page.mouse.down();
    await page.mouse.move(to.x + 40, to.y + 20, { steps: 6 });
    await page.mouse.up();
    await expect.poll(() => sent).toEqual(['Moon']);
  });

  test('one longer than the letter keeps the question and its images in reach, and leads to the choices and back', async ({ lattice, page, openProject, isMobile }) => {
    const options = [...CHOICES, { label: 'Open only when I’m already at the end of a reply', consequence: 'You’ll never skip a paragraph. But what happens when a question arrives will depend on how far you have read.' }];
    await ask(lattice, fixture, { context: LONG, options, artifact: { kind: 'image', label: 'Before and after opening', images: await shared(page, folder) } });
    // Short enough on a desktop too that it can't all show.
    await page.setViewportSize(isMobile ? { width: 390, height: 844 } : { width: 1280, height: 640 });
    await openProject(fixture, { world });
    await open(page);
    await shoot(page, 'long');
    await onwards(page).filter({ hasText: '4 choices' }).click();
    await expect(paper(page).locator('.ask-choice').first()).toBeInViewport({ ratio: 0.99 });
    await expect(paper(page).locator('h2')).toBeInViewport({ ratio: 0.99 });
    await page.waitForTimeout(500);
    await shoot(page, 'long-choices');
    while (await onwards(page).filter({ hasText: 'More' }).count()) { await onwards(page).click(); await page.waitForTimeout(600); }
    await expect(paper(page).locator('.ask-foot')).toBeInViewport({ ratio: 0.99 });
    await expect(paper(page).locator('h2')).toBeInViewport({ ratio: 0.99 });
    const top = await at(page);
    const images = paper(page).getByRole('button', { name: /4 images/ }).filter({ visible: true }).first();
    await expect(images).toBeInViewport({ ratio: 0.9 });
    await images.click();
    await page.locator('[data-image-viewer-close]').click();
    expect(await at(page)).toBeCloseTo(top, 0);
    await onwards(page).filter({ hasText: 'Context' }).click();
    await expect(paper(page).locator('[data-testid=inbox-context] li').first()).toBeInViewport({ ratio: 0.99 });
  });

  test('on the narrowest phone every choice can still be reached and nothing runs off the side', async ({ lattice, page, openProject, isMobile }) => {
    test.skip(!isMobile, 'a phone');
    await page.setViewportSize({ width: 320, height: 568 });
    await ask(lattice, fixture, { artifact: { kind: 'image', label: 'Before and after opening', images: await shared(page, folder) } });
    await openProject(fixture, { world });
    await open(page);
    await shoot(page, 'narrow');
    expect(await list(page).evaluate((it) => it.scrollWidth - it.clientWidth)).toBe(0);
    await expect(onwards(page)).toContainText('3 choices');
    const tools = (await page.locator('.talk-tools').boundingBox())!, button = (await onwards(page).boundingBox())!;
    expect(tools.x + tools.width <= button.x || button.x + button.width <= tools.x).toBe(true);
    for (let i = 0; i < 6 && !await onwards(page).filter({ hasText: 'Context' }).count(); i++) { await onwards(page).click(); await page.waitForTimeout(600); }
    await expect(paper(page).locator('.ask-foot')).toBeInViewport({ ratio: 0.99 });
    await shoot(page, 'narrow-end');
  });

  test('something can be asked about it without deciding, and it can then be answered in other words', async ({ lattice, page, openProject, isMobile }) => {
    const id = await ask(lattice, fixture, {});
    await openProject(fixture, { world });
    await open(page);
    await page.getByRole('textbox', { name: 'Ask without deciding' }).fill('Would that interrupt me while I’m typing?');
    const sent = page.waitForRequest((request) => request.method() === 'POST' && request.url().includes('/send'));
    await page.getByRole('button', { name: 'Send message' }).click();
    expect((await sent).postDataJSON().discusses).toEqual(id);
    await fixture.act(fixture.coordinator, { say: 'No. A draft stays in place, and the question waits until you send it.', end: true });
    await expect(page.locator('.talk-line p').filter({ hasText: 'A draft stays' })).toBeInViewport();
    await shoot(page, 'clarified');
    await onwards(page).filter({ hasText: 'Question' }).click();
    await expect(paper(page).locator('h2')).toBeInViewport({ ratio: 0.98 });
    await paper(page).getByRole('button', { name: 'Write an answer' }).click();
    await paper(page).getByRole('textbox').fill('Only on the Moon');
    await expect(paper(page).locator('.ask-choice')).toHaveCount(0);
    // The question stays where it was over what is written, with nothing from before it.
    await expect.poll(async () => (await paper(page).locator('h2').boundingBox())!.y - (await list(page).boundingBox())!.y).toBeLessThan(20);
    await shoot(page, 'own-words');
    // As over a phone's keyboard.
    if (isMobile) await page.setViewportSize({ width: 390, height: 500 });
    await expect(paper(page).getByRole('button', { name: 'Send answer' })).toBeInViewport({ ratio: 0.99 });
    await expect(paper(page).getByRole('textbox')).toBeInViewport({ ratio: 0.9 });
    await shoot(page, 'own-words-keyboard');
    const answered = page.waitForRequest((request) => request.url().endsWith('/answer'));
    await paper(page).getByRole('button', { name: 'Send answer' }).click();
    expect((await answered).postDataJSON()).toEqual({ answer: 'Only on the Moon' });
  });
});
