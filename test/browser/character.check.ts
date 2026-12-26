/**
 * Who somebody is, from the first day: the same sheet for whoever leads and for
 * those who work for them, what they worked on and learned, put right,
 * forgotten and put back, and the same person met again in new work.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import type { CharacterItem, PersonBrief } from '@/types/character';
import { test, expect, type Lattice, type Project, worlds } from './lattice';

const sheet = (page: Page) => page.getByTestId('character-sheet');
const people = async (lattice: Lattice, project: Project): Promise<Record<string, PersonBrief>> => (await lattice.call<{ people: Record<string, PersonBrief> }>(`/api/conv/${project.coordinator}/workers`, undefined, 'GET')).people;
/** As the agents do it. */
const learn = async (lattice: Lattice, session: string, lesson: object): Promise<CharacterItem> => (await lattice.call<{ item: CharacterItem }>(`/api/practice/${session}/items`, lesson)).item;

/** A small painted cover, as a picture file. */
async function cover(page: Page, file: string, sky: string, sea: string): Promise<void> {
  const drawing = await page.context().newPage();
  await drawing.setViewportSize({ width: 480, height: 330 });
  await drawing.setContent(`<meta name="viewport" content="width=480"><body style="margin:0"><svg width="480" height="330" viewBox="0 0 480 330"><rect width="480" height="330" fill="${sky}"/><circle cx="352" cy="92" r="42" fill="#fff0c4"/><path d="M0 214Q90 130 190 190T330 176T480 210V330H0Z" fill="${sea}"/><path d="M0 262q60-26 120 0t120 0 120 0 120 0v68H0Z" fill="#0f3e50" opacity=".55"/><path d="M96 158l10-74h22l10 74Z" fill="#fff8ea"/><path d="M103 108h28l3 20h-34Z" fill="#d9472f"/><text x="24" y="46" font-family="Georgia" font-size="27" fill="#fff8ea">The coast path</text></svg></body>`);
  await drawing.screenshot({ path: file });
  await drawing.close();
}

const SAID = 'The place names are too small to read at arm’s length.';
/** The user says something to whoever leads, and it is kept with the worker whose work it was about. */
async function furnish(page: Page, lattice: Lattice, project: Project, folder: string) {
  fs.mkdirSync(folder, { recursive: true });
  // What is shared goes to the rest of the repository, so there has to be one.
  fs.mkdirSync(path.join(project.folder, '.git'));
  const [drawer] = project.workers, picture = path.join(folder, 'cover-evening.png');
  await cover(page, picture, '#e8744f', '#2c7484');
  await lattice.call(`/api/harness/${project.coordinator}/send`, { input: `${SAID} Can they go up a size?` });
  await project.act(project.coordinator, { say: 'They will be a size larger on the next proof.', end: true });
  await learn(lattice, drawer, { kind: 'reference', text: 'Evening cover, with the lighthouse small against the sky', reference: picture });
  const names = await learn(lattice, drawer, { kind: 'preference', text: 'On the first proof of the map, the place names could not be read at arm’s length', said: SAID });
  return { drawer, names };
}

/** Opens a worker's card, and from there their sheet. */
async function openSheet(page: Page, task: string, name: string): Promise<void> {
  await page.locator(`.scene-spot[aria-label^="${task}"]`).click();
  await page.locator('.scene-card').getByRole('button', { name: `About ${name}` }).click();
  await expect(sheet(page).getByRole('heading', { name, level: 2 })).toBeVisible();
}

for (const world of worlds) {
  test(`${world}: everybody has the same sheet on their first day, a tap from Chat, and the draft stays`, async ({ page, lattice, project, openProject }) => {
    await lattice.call(`/api/harness/${project.coordinator}/send`, { input: 'Is it all under way?' });
    await project.act(project.coordinator, { say: `Both of them have started.\n\n${'The names come first and the routes after them. '.repeat(60)}`, end: true });
    await openProject(project, { world });
    const here = await people(lattice, project), lead = here[project.coordinator].name, drawer = here[project.workers[0]].name;
    expect(new Set(Object.values(here).map(({ name }) => name)).size).toBe(3);
    const box = page.locator('.cm-content');
    await box.click();
    await page.keyboard.type('Half a thou');
    await openSheet(page, 'Place names', drawer);
    await expect(sheet(page).getByText('First day today')).toBeVisible();
    await expect(sheet(page).locator('.sheet-work')).toHaveText(['Place names for the mapNow']);
    await page.keyboard.press('Escape');
    await expect(sheet(page)).toHaveCount(0);
    await expect(box).toHaveText('Half a thou');
    // Tapped, whoever leads says what they said, with their name by it.
    await page.locator('.scene-spot[data-who="0"]').click();
    const talk = page.getByTestId('talk'), letter = talk.locator('.talk-list');
    await expect(talk).toContainText('Both of them have started.');
    await letter.evaluate((it) => { it.dispatchEvent(new WheelEvent('wheel', { bubbles: true })); it.scrollTop = 150; });
    await expect.poll(() => letter.evaluate((it) => it.scrollTop)).toBe(150);
    await page.getByRole('button', { name: `About ${lead}` }).click();
    await expect(sheet(page).getByRole('heading', { name: lead, level: 2 })).toBeVisible();
    await expect(sheet(page).locator('.sheet-work')).toContainText(['Coast path pocket map']);
    // What was being read waits behind it.
    await expect(talk).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(talk).toBeVisible();
    expect(await letter.evaluate((it) => it.scrollTop)).toBe(150);
    await expect(box).toHaveText('Half a thou');
    // Where only a few lines show, one tap goes from the end of it back to the start.
    const whole = page.viewportSize()!;
    await page.setViewportSize({ width: whole.width, height: 460 });
    await letter.evaluate((it) => { it.scrollTop = it.scrollHeight; });
    await talk.getByRole('button', { name: 'More above' }).click();
    await expect.poll(() => letter.evaluate((it) => it.scrollTop - it.querySelector<HTMLElement>('[data-first]')!.offsetTop)).toBeCloseTo(0, 0);
    await expect(talk.getByRole('button', { name: 'More above' })).toHaveCount(0);
    await page.setViewportSize(whole);
    await talk.getByRole('button', { name: 'Put away' }).click();
    await openSheet(page, 'Place names', drawer);
    await sheet(page).getByRole('button', { name: 'Chat' }).click();
    await expect(page).toHaveURL(new RegExp(project.workers[0]));
  });

  test(`${world}: work a coordinator did long ago opens where it began`, async ({ page, lattice, project, openProject, isMobile }) => {
    test.setTimeout(90_000);
    const say = async (words: string, answer: string): Promise<void> => {
      await lattice.call(`/api/harness/${project.coordinator}/send`, { input: words });
      await project.act(project.coordinator, { say: answer, end: true });
    };
    await say('The ferry times look wrong to me.', 'I will find out why the ferry times disagree.');
    await lattice.call(`/api/conv/${project.coordinator}/project/note`, { kind: 'open', text: 'Find out why the ferry times disagree', name: 'Ferry times', next: 'Compare the two tables' });
    // Far enough back that the chat hasn't loaded it.
    for (let i = 1; i <= 45; i++) await say(`Is sheet ${i} in?`, `Sheet ${i} is in, and it folds cleanly along both lines. ${'The margins are as they were. '.repeat(6)}`);
    await openProject(project, { world });
    const lead = (await people(lattice, project))[project.coordinator].name;
    const follow = async (): Promise<void> => {
      await page.getByRole('button', { name: `About ${lead}` }).click();
      await sheet(page).getByRole('button', { name: 'Ferry times' }).click();
      await expect(page.getByTestId('message-list').getByText('I will find out why the ferry times disagree.')).toBeInViewport();
    };
    await page.locator('.scene-spot[data-who="0"]').click();
    await follow();
    // And from part-way through what has been read, with the letter as it was left.
    await page.getByText('Is sheet 9 in?').scrollIntoViewIfNeeded();
    if (isMobile) await page.getByTestId('look-switch-phone').click();
    else await page.getByTestId('look-switch').getByRole('button', { name: world === 'moon' ? 'Moon' : 'Harbour' }).click();
    await follow();
  });

  test(`${world}: something learned opens with what was said, and is put right, shared, forgotten and put back`, async ({ page, lattice, project, openProject }, info) => {
    const { drawer, names } = await furnish(page, lattice, project, info.outputPath('work'));
    expect(names).toMatchObject({ said: SAID, lasting: false, scope: 'project' });
    await openProject(project, { world });
    await openSheet(page, 'Place names', (await people(lattice, project))[drawer].name);
    await sheet(page).getByRole('button', { name: /^Evening cover/ }).click();
    await expect(sheet(page).locator('.sheet-material img')).toBeVisible();
    // Back is to the sheet, and only then to the picture.
    await page.keyboard.press('Escape');
    const row = sheet(page).getByRole('button', { name: /^On the first proof/ });
    await row.click();
    await expect(sheet(page).locator('blockquote')).toContainText(SAID);
    // How long it holds and who can read it are apart.
    const holds = sheet(page).getByLabel('Applies to'), read = sheet(page).getByLabel('Can be read in');
    await holds.selectOption('on');
    await expect(sheet(page).getByText('You changed this')).toBeVisible();
    await expect(read).toHaveValue('project');
    await read.selectOption('repo');
    await expect(sheet(page).getByText('Others read the words at the top')).toBeVisible();
    await expect(holds).toHaveValue('on');
    await sheet(page).getByRole('button', { name: 'Correct' }).click();
    const field = sheet(page).getByLabel('What it should say');
    await field.fill('Place names have to be readable in dim light');
    await field.press('ControlOrMeta+Enter');
    await expect(sheet(page).getByRole('heading', { name: 'Place names have to be readable in dim light' })).toBeVisible();
    await sheet(page).getByRole('button', { name: 'Forget' }).click();
    await expect(sheet(page).getByText('ForgottenThe conversation it came from still has it')).toBeVisible();
    await sheet(page).getByRole('button', { name: 'Undo' }).click();
    await expect(sheet(page).getByRole('button', { name: /^Place names have to be/ })).toBeVisible();
    await sheet(page).getByRole('button', { name: 'Change name' }).click();
    await sheet(page).getByLabel('Name').fill('Marigold');
    await sheet(page).getByRole('button', { name: 'Save' }).click();
    await expect(sheet(page).getByRole('heading', { name: 'Marigold' })).toBeVisible();
  });

  test(`${world}: somebody met before comes back as themselves, in a new session`, async ({ page, lattice, project, openProject }, info) => {
    const { drawer, names } = await furnish(page, lattice, project, info.outputPath('work'));
    await project.act(drawer, { say: 'The names are placed.', end: true });
    await openProject(project, { world });
    const { characterId, name, look } = (await people(lattice, project))[drawer];
    await lattice.call(`/api/sessions/${drawer}/history/archive`);
    await project.act(project.coordinator, { say: 'Thanks.', end: true });
    // Nobody is picked: the coordinator says what the work is like, and whoever kept that comes.
    const { conversationId: again } = await lattice.call<{ conversationId: string }>('/api/conv/create', { provider: 'claude', workingDirectory: info.outputPath('work'), pickedUpFrom: project.coordinator, task: 'Letter the new sheet', message: 'Letter the new sheet.', like: names.id });
    await expect.poll(async () => (await people(lattice, project))[again]).toMatchObject({ characterId, name, look, returned: { sameSession: false, together: true } });
    await expect(page.locator('.scene-spot[data-place]')).toHaveCount(3, { timeout: 15_000 });
    await expect(page.locator('.scene-spot[data-walking]')).toHaveCount(0, { timeout: 30_000 });
    await openSheet(page, 'Letter the new sheet', name);
    await expect(sheet(page).getByText('Back in a new session')).toBeVisible();
    await expect(sheet(page).locator('.sheet-work')).toContainText(['Letter the new sheet', 'Place names for the map']);
    await expect(sheet(page).getByRole('button', { name: /^On the first proof/ })).toBeVisible();
  });
}
