/** The Decisions list: real questions from `lattice ask`'s route, read and dealt with from the Inbox, the project panel, Chat and the scenes. */
import { mkdirSync } from 'node:fs';
import type { Locator, Page } from '@playwright/test';
import { test, expect, worlds, type Lattice, type Project } from './lattice';

interface Ask { question: string; title?: string; options?: Array<string | [label: string, consequence: string]>; [field: string]: unknown }

/** Puts a question up as the coordinator, and ends the turn it was asked in so that it shows. */
async function ask(lattice: Lattice, project: Project, { options = ['Show it', 'Leave it off'], ...body }: Ask): Promise<string> {
  const { id } = await lattice.call<{ id: string }>(`/api/harness/${project.coordinator}/decisions`, {
    requestKind: 'decision', context: ['The map is for people walking the coast path.'],
    options: options.map((option) => (typeof option === 'string' ? { label: option, consequence: `${option}, and the map goes to the printer on Friday` } : { label: option[0], consequence: option[1] })), ...body,
  });
  await project.act(project.coordinator, { say: 'I’ve put a question to you.', end: true });
  return id;
}
/** Adds to the project's record as its coordinator does, and gives the id of what it added. */
async function note(lattice: Lattice, project: Project, body: object): Promise<number> {
  await lattice.call(`/api/conv/${project.coordinator}/project/note`, body);
  const { open, decisions } = await lattice.call<{ open: { seq: number }[]; decisions: { seq: number }[] }>(`/api/conv/${project.coordinator}/project`, undefined, 'GET');
  return Math.max(...open.map(({ seq }) => seq), ...decisions.map(({ seq }) => seq));
}
const row = (page: Page, title: string): Locator => page.locator('.dc-line').filter({ hasText: title });
const group = (page: Page, name: string): Locator => page.locator(`section[data-group=${name}]`);
const detail = (page: Page): Locator => page.getByTestId('decision-detail');
const act = (page: Page, name: string): Locator => page.locator('.dc-actions').getByRole('button', { name, exact: true });
async function openList(page: Page, project?: Project): Promise<void> {
  await page.goto(`/inbox?tab=decisions${project ? `&project=${project.coordinator}` : ''}`);
  await expect(page.getByTestId('decisions')).toBeVisible();
}
const awaiting = async (lattice: Lattice, project: Project): Promise<string[]> =>
  (await lattice.call<{ decisions: { group: string; title: string; held: unknown; project: { id: string } }[] }>('/api/inbox', undefined, 'GET')).decisions
    .filter((record) => record.project.id === project.coordinator && record.group === 'waiting' && !record.held).map(({ title }) => title);

test('separate choices stand side by side, in one project or all of them, and an answer reaches another device', async ({ lattice, project, page, browser, contextOptions }) => {
  const other = await lattice.createProject({ name: 'Harbour guide', workers: 0 });
  await ask(lattice, project, { question: 'Should the map show the ferry?', title: 'Ferry on the map', recommendation: 'The coordinator recommends showing it, as two readers asked for the times' });
  await ask(lattice, project, { question: 'Which paper should it be printed on?', title: 'Paper', options: ['Card', 'Waterproof'], separate: true });
  await ask(lattice, project, { question: 'Would you like bird names on it?', title: 'Bird names', optional: true, separate: true });
  await ask(lattice, other, { question: 'Print the guide in colour?', title: 'Colour guide' });

  await openList(page);
  await expect(row(page, 'Colour guide')).toBeVisible();
  await expect(group(page, 'ideas').locator('.dc-line').filter({ hasText: 'Bird names' })).toBeVisible();
  await openList(page, project);
  await expect(group(page, 'waiting').locator('.dc-line')).toHaveCount(2);
  await expect(row(page, 'Colour guide')).toHaveCount(0);

  const phone = await (await browser.newContext(contextOptions)).newPage();
  await openList(phone, project);
  await row(page, 'Ferry on the map').click();
  await expect(detail(page)).toContainText('two readers asked for the times');
  await page.getByRole('radio', { name: 'Leave it off' }).check();
  await act(page, 'Choose Leave it off').click();
  await expect(phone.locator('.dc-receipt')).toContainText('You chose Leave it off');
  await expect.poll(() => awaiting(lattice, project)).toEqual(['Paper']);
  await expect(phone.locator('.dc-receipt')).toHaveCount(0, { timeout: 15_000 });
  await phone.reload();
  await expect(group(phone, 'waiting').locator('.dc-line')).toHaveCount(1);
  await phone.getByRole('button', { name: 'History' }).click();
  await expect(row(phone, 'Ferry on the map')).toContainText('You chose Leave it off');
});

test('the badge counts what waits on an answer, and not what is only for consideration', async ({ lattice, project, page, isMobile }) => {
  test.skip(isMobile, 'the sidebar is closed on a phone');
  await openList(page, project);
  const badge = async (): Promise<number> => Number(/\d+/.exec(await page.getByTestId('open-notifications').getAttribute('aria-label') ?? '')?.[0] ?? 0);
  // Other tests on this server ask questions of their own, so the badge is held to the feed's own count.
  const agrees = () => expect.poll(async () => {
    const feed = await lattice.call<{ items: { kind: string; priority: boolean }[]; decisions: { group: string; held: unknown }[] }>('/api/inbox', undefined, 'GET');
    return await badge() - feed.items.filter((item) => item.priority && item.kind !== 'decision').length - feed.decisions.filter((record) => record.group === 'waiting' && !record.held).length;
  }).toBe(0);
  await ask(lattice, project, { question: 'Which paper should it be printed on?', title: 'Paper' });
  await expect(row(page, 'Paper')).toBeVisible();
  await agrees();
  await ask(lattice, project, { question: 'Would you like bird names on it?', title: 'Bird names', optional: true, separate: true });
  await expect(row(page, 'Bird names')).toBeVisible();
  await agrees();
  expect(await awaiting(lattice, project)).toEqual(['Paper']);
});

test('a dismissal can be undone from another device, stays through a new version, and only a restore ends it', async ({ lattice, project, page, browser, contextOptions }) => {
  const thread = await note(lattice, project, { kind: 'open', text: 'Decide about the ferry' });
  const first = await ask(lattice, project, { question: 'Should the map show the ferry?', title: 'Ferry on the map', thread });
  await note(lattice, project, { kind: 'update', ref: thread, owner: { kind: 'user' }, waitingOn: { kind: 'decision', text: 'the ferry' } });
  const second = await (await browser.newContext(contextOptions)).newPage();
  await Promise.all([openList(page, project), openList(second, project)]);

  await row(page, 'Ferry on the map').click();
  await act(page, 'Dismiss').click();
  await second.locator('.dc-receipt').getByRole('button', { name: 'Undo' }).click();
  await expect(row(page, 'Ferry on the map')).toBeVisible();

  await row(page, 'Ferry on the map').click();
  await act(page, 'Dismiss').click();
  await expect(page.locator('.dc-receipt')).toContainText('Dismissed without choosing');
  await expect(page.locator('.dc-receipt')).toHaveCount(0, { timeout: 15_000 });
  const parked = async () => (await lattice.call<{ open: { seq: number; parked?: object }[] }>(`/api/conv/${project.coordinator}/project`, undefined, 'GET')).open.find(({ seq }) => seq === thread)?.parked;
  await expect.poll(parked).toBeTruthy();

  await ask(lattice, project, { question: 'Should the map show the summer ferry?', title: 'Ferry on the map', revises: first, change: 'The winter ferry has stopped' });
  await page.reload();
  await expect(group(page, 'waiting')).toContainText('No open requests');
  await page.getByRole('button', { name: 'History' }).click();
  await row(page, 'Ferry on the map').getByRole('button', { name: 'Restore' }).click();
  await openList(page, project);
  await row(page, 'Ferry on the map').click();
  await expect(detail(page)).toContainText('The winter ferry has stopped');
  expect(await parked()).toBeUndefined();
});

test('a new version clears a half-made answer, and an answer meant for the old one is refused', async ({ lattice, project, page }) => {
  const first = await ask(lattice, project, { question: 'Should the map show the ferry?', title: 'Ferry on the map' });
  await openList(page, project);
  await row(page, 'Ferry on the map').click();
  await page.getByRole('radio', { name: 'Show it' }).check();
  await expect(act(page, 'Choose Show it')).toBeVisible();
  await ask(lattice, project, { question: 'Should the map show the summer ferry?', revises: first, change: 'The winter ferry has stopped' });
  await expect(detail(page)).toContainText('Updated The winter ferry has stopped');
  await expect(page.getByRole('radio', { name: 'Show it' })).not.toBeChecked();
  await expect(act(page, 'Choose Show it')).toHaveCount(0);
  const replayed = await page.evaluate(async ([session, decision]) => {
    const to = (path: string, body: object) => fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const said = [
      await to(`/api/conv/${session}/project/replies`, { target: { kind: 'answer', decision }, text: 'Show it' }),
      await to(`/api/conv/${session}/project/replies`, { target: { kind: 'dismiss', decision }, text: '' }),
      await to(`/api/harness/${session}/decisions/${decision}/answer`, { answer: 'Show it' }),
      await to(`/api/harness/${session}/decisions/${decision}/later`, {}),
    ];
    return Promise.all(said.map(async (response) => `${response.status} ${(await response.json() as { error: string }).error}`));
  }, [project.coordinator, first] as const);
  expect(replayed).toEqual(Array(4).fill('409 This question changed. Review the latest version.'));
  expect(await awaiting(lattice, project)).toEqual(['Ferry on the map']);
});

test('changes asked for go to the coordinator, and a changed requirement takes a question out of the way', async ({ lattice, project, page }) => {
  const rule = await note(lattice, project, { kind: 'decision', text: 'The map is for walkers only' });
  const ferry = await ask(lattice, project, { question: 'Should the map show the ferry?', title: 'Ferry on the map', reliesOn: [rule] });
  await ask(lattice, project, { question: 'Which paper should it be printed on?', title: 'Paper', separate: true });
  await openList(page, project);
  await expect(group(page, 'waiting').locator('.dc-line')).toHaveCount(2);

  await note(lattice, project, { kind: 'decision', text: 'The map is for cyclists too', supersedes: [rule] });
  await expect(group(page, 'review').locator('.dc-line')).toContainText('A decision it relied on is now: The map is for cyclists too');
  await ask(lattice, project, { question: 'Should the map show the ferry for cyclists?', revises: ferry, change: 'It now covers bicycles on board' });
  await expect(group(page, 'waiting').locator('.dc-line')).toHaveCount(2);

  await row(page, 'Paper').click();
  await act(page, 'Request changes').click();
  await page.getByRole('textbox', { name: 'What should change?' }).fill('Show me recycled paper as well');
  await act(page, 'Request changes').click();
  await expect(group(page, 'review').locator('.dc-line')).toContainText('You asked for changes: Show me recycled paper as well', { timeout: 15_000 });
  await page.goto(`/c/${project.coordinator}`);
  await expect(page.getByText('Changes requested').or(page.getByText('Show me recycled paper as well')).first()).toBeVisible();
});

test('one set aside for later can be brought back or answered from there', async ({ lattice, project, page }) => {
  await ask(lattice, project, { question: 'Which paper should it be printed on?', title: 'Paper' });
  await openList(page, project);
  await row(page, 'Paper').click();
  await act(page, 'Later').click();
  await expect(group(page, 'later').locator('.dc-line')).toHaveCount(1);
  expect(await awaiting(lattice, project)).toEqual([]);
  await page.reload();
  await group(page, 'later').getByRole('button', { name: 'Restore' }).click();
  await expect(group(page, 'waiting').locator('.dc-line')).toHaveCount(1);
  await row(page, 'Paper').click();
  await act(page, 'Later').click();
  await group(page, 'later').getByRole('button', { name: /Paper/ }).first().click();
  await page.getByRole('radio', { name: 'Leave it off' }).check();
  await act(page, 'Choose Leave it off').click();
  await expect(page.locator('.dc-receipt')).toHaveCount(0, { timeout: 15_000 });
  await expect(page.locator('.dc-line')).toHaveCount(0);
});

for (const world of worlds) test(`${world}: two questions can be answered where they were asked, and the panel leads to the list`, async ({ lattice, project, openProject, isMobile }) => {
  await ask(lattice, project, { question: 'Should the map show the ferry?', title: 'Ferry on the map' });
  await ask(lattice, project, { question: 'Which paper should it be printed on?', title: 'Paper', options: ['Card', 'Waterproof'], separate: true });
  const page = await openProject(project, { world });
  await expect(page.getByText('Which paper should it be printed on?').first()).toBeVisible();
  if (!isMobile) {
    await expect(page.getByTestId('project-decisions').filter({ visible: true })).toContainText('2 awaiting your decision');
    await page.getByTestId('project-decisions').filter({ visible: true }).getByRole('button', { name: 'Decisions' }).click();
    await expect(page).toHaveURL(new RegExp(`project=${project.coordinator}`));
    await expect(group(page, 'waiting').locator('.dc-line')).toHaveCount(2);
    await page.goBack();
  }
  // The scene shows one at a time, newest first; the next comes up once that one is answered.
  await page.locator('.since-open').click();
  const asking = page.locator('.since').getByRole('button', { name: 'Which paper should it be printed on?' });
  await asking.click();
  await page.getByTestId('talk').getByRole('button', { name: /^Card/ }).click();
  await expect.poll(() => awaiting(lattice, project)).toEqual(['Ferry on the map']);
  await expect(page.getByText('Should the map show the ferry?').filter({ visible: true }).first()).toBeVisible();
});

/** Pictures for review: `DECISION_SHOTS=<folder>` with `-g pictures`, so that no other test's questions are in them. */
const shots = process.env.DECISION_SHOTS;
test('pictures', async ({ lattice, page, browser, contextOptions, openProject, isMobile }, { project: { name } }) => {
  test.skip(!shots, 'only when asked for');
  const folder = `${shots}/${name}`;
  mkdirSync(folder, { recursive: true });
  const drawing = await browser.newPage({ viewport: { width: 720, height: 540 } });
  const picture = async (file: string, line: string, extra: string): Promise<string> => {
    await drawing.setContent(`<body style="margin:0;background:#dfe9d8"><svg viewBox="0 0 720 540"><path d="M0 330C160 250 240 420 400 340S620 260 720 330V540H0Z" fill="#8ec3dc"/><path d="M0 300C160 220 240 390 400 310S620 230 720 300" fill="none" stroke="#c4552d" stroke-width="7" stroke-dasharray="16 11"/>${extra}<text x="36" y="66" font-family="Georgia" font-size="38" fill="#29413a">${line}</text></svg>`);
    await drawing.screenshot({ path: `${folder}/${file}.png` });
    return `/api/images?path=${encodeURIComponent(`${folder}/${file}.png`)}`;
  };
  const ferry = '<path d="M210 350L560 470" stroke="#1d4f76" stroke-width="6" stroke-dasharray="4 12"/><rect x="350" y="392" width="62" height="24" rx="8" fill="#1d4f76"/>';
  const [shown, plain] = [await picture('option-ferry', 'Coast path and ferry', ferry), await picture('option-plain', 'Coast path', '')];
  const project = await lattice.createProject({ name: 'Coast path pocket map', workers: 2 });
  const guide = await lattice.createProject({ name: 'Harbour guide', workers: 0 });
  const thread = await note(lattice, project, { kind: 'open', text: 'Put the ferry on the map' });
  const first = await ask(lattice, project, { question: 'Should the map show the ferry?', title: 'Ferry on the map', thread });
  await ask(lattice, project, {
    question: 'Should the map show the summer ferry across the river?', title: 'Ferry on the map', revises: first, change: 'The winter ferry has stopped, so both drafts now show summer only',
    context: ['The path stops at the river, and the bridge is 4 miles upstream', 'The ferry runs from May to September'], priorityReason: 'The map can’t go to the printer until this is settled',
    options: [['Show it', 'Adds the crossing and its summer times. The key moves to the back'], ['Leave it off', 'Keeps the path alone, and walkers find the crossing themselves']],
    recommendation: 'The coordinator recommends showing it: three of the five walkers who tried the draft missed the crossing',
    evidence: ['Checked against the 2027 ferry timetable on 20 December'], artifact: { kind: 'image', label: 'Drafts', images: [{ src: shown, caption: 'Show it' }, { src: plain, caption: 'Leave it off' }] },
  });
  await note(lattice, project, { kind: 'update', ref: thread, owner: { kind: 'user' }, waitingOn: { kind: 'decision', text: 'the ferry' } });
  await ask(lattice, project, { question: 'Would you like the names of sea birds along the edge?', title: 'Bird names along the edge', options: [['Add them', 'Fills the empty margin with 9 names'], ['Leave the edge clear', 'Nothing changes']], optional: true, separate: true });
  await ask(lattice, project, { question: 'Should there be a German edition?', title: 'German edition', separate: true });
  await ask(lattice, guide, { question: 'Print the guide in colour or black and white?', title: 'Colour or black and white', options: [['Colour', 'Photographs stay as they are. 200 copies cost £180 more'], ['Black and white', 'Photographs are redrawn as line art before Monday']],
    context: ['The guide has 12 photographs of the harbour'], priorityReason: 'The printer needs to know by Monday' });
  const shoot = (file: string) => page.screenshot({ path: `${folder}/${file}.png`, animations: 'disabled' });

  await openList(page);
  await row(page, 'German edition').click();
  await act(page, 'Later').click();
  await expect(group(page, 'later')).toBeVisible();
  await openList(page);
  await expect(row(page, 'Ferry on the map').locator('img').first()).toBeVisible();
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await shoot('01-all-projects');
  await row(page, 'Ferry on the map').click();
  await expect.poll(() => page.locator('.dc-picture img').evaluateAll((all) => all.length === 2 && all.every((image) => (image as HTMLImageElement).naturalWidth > 0))).toBe(true);
  await shoot('02-detail');
  await page.getByRole('radio', { name: 'Show it' }).check();
  await shoot('03-choosing');
  await act(page, 'Cancel').click();
  await act(page, 'Request changes').click();
  await shoot('04-request-changes');
  await act(page, 'Cancel').click();
  await act(page, 'Dismiss').click();
  await expect(page.locator('.dc-receipt')).toBeVisible();
  await shoot('05-dismissed-with-undo');
  await page.locator('.dc-receipt').getByRole('button', { name: 'Undo' }).click();
  await expect(row(page, 'Ferry on the map')).toBeVisible();
  await row(page, 'Bird names along the edge').click();
  await page.getByRole('radio', { name: 'Add them' }).check();
  await act(page, 'Choose Add them').click();
  await expect(page.locator('.dc-receipt')).toContainText('You chose Add them');
  await expect(page.locator('.dc-receipt')).toHaveCount(0, { timeout: 15_000 });
  await openList(page, project);
  await expect(row(page, 'Ferry on the map')).toBeVisible();
  await shoot('06-one-project');
  await page.getByRole('button', { name: 'History' }).click();
  await expect(row(page, 'Bird names along the edge')).toBeVisible();
  await shoot('08-history');
  for (const world of ['harbour', 'moon']) {
    await openProject(project, { world });
    if (isMobile) await page.getByRole('button', { name: /panel|project/i }).first().click().catch(() => undefined);
    await page.waitForTimeout(1500);
    await shoot(`07-project-${world}`);
  }
  await ask(lattice, project, { question: 'Which paper should it be printed on?', title: 'Paper', options: [['Card', 'Stiff, and lasts a season'], ['Waterproof', 'Lasts for years and costs twice as much']], separate: true });
  const chat = await (await browser.newContext(contextOptions)).newPage();
  await chat.goto(`/c/${project.coordinator}`);
  await expect(chat.getByText('Which paper should it be printed on?').filter({ visible: true }).first()).toBeVisible();
  await chat.waitForTimeout(1500);
  await chat.screenshot({ path: `${folder}/09-chat.png`, animations: 'disabled' });
});
