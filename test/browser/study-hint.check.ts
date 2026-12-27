/** A hint left with a reply: written with the real command, kept apart from the reply, and opened from the lamp under it, in Chat and in the letter. */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { Locator, Page, TestInfo } from '@playwright/test';
import { test, expect, worlds, type Lattice, type Project } from './lattice';

const ANSWER = 'The blue route is eleven minutes shorter in all six tests.', PLAIN = 'I’ve put both routes on the map.';
const TITLE = 'Remember the tide tables?', BOLD = 'Were these six walks all at low tide?';
const NOTE = `They were right about the harbour and an hour out at the point. **${BOLD}**`;
/** Words that are nowhere but in the hint. */
const WORDS = /tide tables|an hour out|low tide/i;

async function leave(lattice: Lattice, conversation: string, { title = TITLE, note = NOTE, picture = 'clock' } = {}): Promise<void> {
  const { hostname, port } = new URL(lattice.url);
  const args = ['session', 'hint', conversation, '--title', title, '--picture', picture, note];
  const { stdout } = await promisify(execFile)(process.execPath, ['--import', 'tsx', 'src/cli.ts', ...args], { env: { ...process.env, LATTICE_SERVER_HOST: hostname, LATTICE_SERVER_PORT: port } });
  expect(stdout).not.toMatch(WORDS);
}

/** Two replies, the first with a hint and the second as you ask. */
async function talkOver(lattice: Lattice, project: Project, { last = false, note = NOTE, picture = 'clock' } = {}): Promise<void> {
  const { coordinator: id } = project, command = `/opt/lattice/bin/lattice session hint ${id} --title "${TITLE}" --picture ${picture} "${note}"`;
  await project.send(id, 'Which way is quicker?');
  await project.act(id, { tool: 'Bash', input: { command, description: 'Leave a hint about the tide tables' } });
  await leave(lattice, id, { note, picture });
  await project.act(id, { say: ANSWER, end: true });
  if (last) return;
  await project.send(id, 'Can I see them both?');
  await project.act(id, { say: PLAIN, end: true });
}

const seen = (page: Page, { coordinator }: Project): Promise<void> => page.addInitScript(([id, now]) => {
  for (const key of ['seen', 'heard']) localStorage[`lattice.since.${key}.${id}`] ??= now;
}, [coordinator, String(Date.now() + 60_000)] as const);
async function openChat(page: Page, project: Project): Promise<void> {
  await seen(page, project);
  await page.addInitScript((id) => { localStorage[`lattice.scene.${id}`] = '"chat"'; }, project.coordinator);
  await page.goto(`/c/${project.coordinator}`);
  await expect(page.getByTestId('message-list')).toContainText(ANSWER);
}
async function openLetter(page: Page, open: () => Promise<Page>): Promise<void> {
  await open();
  await expect(page.locator('.scene-spot[data-who="0"][data-walking]')).toHaveCount(0);
  if (!await page.locator('.talk-list').isVisible()) await page.locator('.scene-spot[data-who="0"][data-place]').click();
  await expect(page.locator('.talk-list')).toContainText(ANSWER);
}
/** What is on the screen: the conversation is still on the page behind the letter. */
const parts = (page: Page): { lamp: Locator; note: Locator; close: Locator } => {
  const note = page.getByTestId('study-note');
  return { lamp: page.locator('[data-testid=talk], [data-testid=message-list]').last().getByTestId('study-lamp'), note, close: note.getByRole('button', { name: 'Close' }) };
};
const press = (it: Locator, info: TestInfo): Promise<void> => (info.project.name.includes('phone') ? it.tap() : it.click());
const settled = (page: Page): Promise<void> => page.evaluate(async () => { await document.fonts.ready; await Promise.all(document.getAnimations().filter((each) => each.effect?.getTiming().iterations !== Infinity).map((each) => each.finished.catch(() => undefined))); });
const shoot = async (page: Page, info: TestInfo, name: string): Promise<void> => { await settled(page); await page.screenshot({ path: info.outputPath(`${name}.png`), caret: 'hide' }); };
const inside = async (page: Page, note: Locator): Promise<void> => {
  await settled(page);
  const box = (await note.boundingBox())!, size = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(8);
  expect(box.x + box.width).toBeLessThanOrEqual(size.width - 8);
  expect(box.y).toBeGreaterThanOrEqual(8);
  expect(box.y + box.height).toBeLessThanOrEqual(size.height - 8);
};

test('Chat: the lamp is under its own reply, now and after a reload, and nothing else has the words', async ({ lattice, project, page }, info) => {
  await talkOver(lattice, project);
  await openChat(page, project);
  const { lamp, note } = parts(page);
  const under = page.getByTestId('message-actions').filter({ has: page.getByTestId('study-lamp') });
  for (const again of [false, true]) {
    if (again) await page.reload();
    await expect(lamp).toHaveCount(1);
    await expect(lamp).toHaveText('From your study');
    expect(await under.evaluate((it) => it.parentElement?.textContent)).toContain(ANSWER);
    await expect(note).toHaveCount(0);
    expect(await page.evaluate(() => document.body.innerText + document.body.outerHTML)).not.toMatch(WORDS);
  }
  await shoot(page, info, 'chat');
  // The list has other tests' conversations too, and one of theirs is about tide tables.
  const { conversations } = await lattice.call<{ conversations: { conversationId: string }[] }>('/api/conv', undefined, 'GET');
  const listed = conversations.filter(({ conversationId }) => conversationId === project.coordinator);
  expect(listed).toHaveLength(1);
  const everywhere = [listed, await lattice.call(`/api/conv/${project.coordinator}`, undefined, 'GET')].map((each) => JSON.stringify(each));
  expect(everywhere.join()).not.toMatch(WORDS);
});

test('The log has the hint only as a hint, and not in the step that wrote it', async ({ lattice, project }) => {
  await talkOver(lattice, project);
  const { events } = await lattice.call<{ events: { type: string; data: unknown }[] }>(`/api/harness/${project.coordinator}/history`, undefined, 'GET');
  expect(events.filter((event) => WORDS.test(JSON.stringify(event.data))).map(({ type }) => type)).toEqual(['hint:offered', 'hint:placed']);
  expect(JSON.stringify(events)).toContain('Leave a study hint');
});

test('Chat: a lamp arrives as the turn ends, and moves nothing', async ({ lattice, project, page }) => {
  await talkOver(lattice, project);
  await openChat(page, project);
  const { lamp } = parts(page);
  await project.send(project.coordinator, 'And on a wet day?');
  await leave(lattice, project.coordinator);
  await project.act(project.coordinator, { say: 'Take the lane instead.' });
  await expect(page.getByTestId('message-list')).toContainText('Take the lane instead.');
  await expect(lamp).toHaveCount(1);
  await project.act(project.coordinator, { end: true });
  await expect(lamp).toHaveCount(2);
  await expect(lamp.last()).toBeInViewport();
  await expect(parts(page).note).toHaveCount(0);
});

for (const where of ['chat', ...worlds]) test(`${where}: a press opens the note, and four things close it, while the reply box keeps what is typed`, async ({ lattice, project, page, openProject }, info) => {
  await talkOver(lattice, project, { last: true });
  if (where === 'chat') await openChat(page, project);
  else {
    await seen(page, project);
    await openLetter(page, () => openProject(project, { world: where }));
  }
  const { lamp, note, close } = parts(page), box = page.locator('[data-composer-box] [role=textbox]'), stops: string[] = [];
  page.on('request', (request) => { if (request.method() === 'POST' && request.url().includes(project.coordinator)) stops.push(request.url()); });
  await expect(lamp).toHaveCount(1);
  await shoot(page, info, `${where}-closed`);
  // A letter rises and falls a little with whoever holds it, so its lamp's place is in the letter.
  const place = (): Promise<number> => lamp.evaluate((it) => Math.round(it.getBoundingClientRect().top - (it.closest('.talk')?.getBoundingClientRect().top ?? 0)));
  const at = await place();
  await press(lamp, info);
  await expect(note).toContainText(TITLE);
  await expect(note.locator('strong')).toHaveText(BOLD);
  await inside(page, note);
  await shoot(page, info, `${where}-open`);
  expect(await place()).toBe(at);
  if (where !== 'chat') {
    // The note is clear of the field to reply in, and of whoever wrote the letter.
    const reply = (await page.locator('.reply-field').boundingBox())!, card = (await note.boundingBox())!;
    expect(card.y >= reply.y + reply.height || card.y + card.height <= reply.y).toBe(true);
  }
  await press(close, info);
  await expect(note).toHaveCount(0);
  await press(lamp, info);
  await expect(note).toBeVisible();
  await press(lamp, info);
  await expect(note).toHaveCount(0);

  if (await box.isVisible()) {
    await press(box, info);
    await page.keyboard.type('Let’s take');
    await press(lamp, info);
    await expect(note).toBeVisible();
    await expect(box).toBeFocused();
    await page.keyboard.type(' the blue one');
    await expect(box).toHaveText('Let’s take the blue one');
    await page.keyboard.press('Escape');
    await expect(note).toHaveCount(0);
    await expect(box).toBeFocused();
    await press(lamp, info);
    await press(close, info);
    await expect(note).toHaveCount(0);
    await expect(box).toBeFocused();
  }
  expect(stops.filter((url) => /stop|interrupt|send/.test(url))).toEqual([]);
});

for (const where of ['chat', ...worlds]) test(`${where}: from the keyboard, the note takes the focus and gives it back`, async ({ lattice, project, page, openProject, isMobile }) => {
  test.skip(isMobile, 'no keyboard');
  await talkOver(lattice, project, { last: true });
  await seen(page, project);
  await (where === 'chat' ? openChat(page, project) : openLetter(page, () => openProject(project, { world: where })));
  const { lamp, note, close } = parts(page);
  // Chat puts the focus in the reply box once, a moment after it opens.
  if (where === 'chat') await expect(page.locator('[data-composer-box] [role=textbox]')).toBeFocused();
  await lamp.focus();
  await page.keyboard.press('Enter');
  await expect(close).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(note).toHaveCount(0);
  await expect(lamp).toBeFocused();
});

for (const where of ['chat', ...worlds]) test(`${where}: the longest note fits`, async ({ lattice, project, page, openProject }, info) => {
  const note = 'The printed tables gave the time at the harbour, and the point is an hour behind it, which is how we got wet feet in June. **Which of these six walks went past the point, and at what time of day?**';
  await talkOver(lattice, project, { last: true, note, picture: 'map' });
  await seen(page, project);
  await (where === 'chat' ? openChat(page, project) : openLetter(page, () => openProject(project, { world: where })));
  await press(parts(page).lamp, info);
  await inside(page, parts(page).note);
  await shoot(page, info, `${where}-longest`);
});

for (const world of worlds) test(`${world}: an earlier reply keeps its lamp under it, and the foot of the letter has none`, async ({ lattice, project, page, openProject }, info) => {
  await talkOver(lattice, project);
  await seen(page, project);
  await openProject(project, { world });
  await expect(page.locator('.scene-spot[data-who="0"][data-walking]')).toHaveCount(0);
  if (!await page.locator('.talk-list').isVisible()) await page.locator('.scene-spot[data-who="0"][data-place]').click();
  await expect(page.locator('.talk-list')).toContainText(PLAIN);
  await expect(page.locator('.reply-field')).toBeVisible();
  await expect(page.locator('.reply-over').getByTestId('study-lamp')).toHaveCount(0);
  // Back at the earlier one, it is there. The letter has to have unfolded before it is scrolled.
  await settled(page);
  const { lamp, note } = parts(page);
  await lamp.evaluate((it) => {
    const list = it.closest('.talk-list')!;
    list.dispatchEvent(new Event('touchmove', { bubbles: true }));
    list.scrollTop += it.getBoundingClientRect().bottom - list.getBoundingClientRect().bottom + 20;
  });
  await expect(lamp).toBeInViewport();
  await shoot(page, info, `${world}-earlier`);
  await press(lamp, info);
  await expect(note).toContainText(TITLE);
  await inside(page, note);
});

for (const world of worlds) test(`${world}: with several replies in one letter, the lamp waits for its own`, async ({ lattice, project, page, openProject }, info) => {
  const { coordinator: id } = project;
  await project.send(id, 'Which way is quicker?');
  await project.act(id, { say: Array.from({ length: 14 }, (_, i) => `Marker ${i + 1} is by its own gate.`).join('\n\n'), end: true });
  await project.act(id, { tool: 'Bash', input: { command: 'ls' } });
  await leave(lattice, id);
  await project.act(id, { say: ANSWER, end: true });
  await seen(page, project);
  await openLetter(page, () => openProject(project, { world }));
  await settled(page);
  const { lamp, note } = parts(page), list = page.locator('.talk-list');
  const goTo = (words: string): Promise<void> => list.getByText(words, { exact: true }).evaluate((it) => {
    const box = it.closest('.talk-list')!;
    box.dispatchEvent(new Event('touchmove', { bubbles: true }));
    box.scrollTop += it.getBoundingClientRect().bottom - box.getBoundingClientRect().bottom + 20;
  });
  await goTo('Marker 9 is by its own gate.');
  await expect(lamp).toBeHidden();
  await shoot(page, info, `${world}-several`);
  await goTo(ANSWER);
  await expect(lamp).toBeVisible();
  await press(lamp, info);
  await expect(note).toContainText(TITLE);
});

for (const world of worlds) test(`${world}: beside a reply half written, the lamp is there without its words`, async ({ lattice, project, page, openProject }, info) => {
  await talkOver(lattice, project, { last: true });
  await seen(page, project);
  await openLetter(page, () => openProject(project, { world }));
  await press(page.locator('.reply-field textarea'), info);
  await press(page.getByRole('button', { name: 'Quote a sentence' }), info);
  await press(page.locator('.talk-list').getByText(ANSWER), info);
  await expect(page.locator('.reply-quote')).toBeVisible();
  await page.locator('[data-composer-box] [role=textbox]').fill('Let’s take the blue one');
  // Opened again.
  await openLetter(page, () => openProject(project, { world }));
  await expect(page.locator('.reply-over').getByRole('button', { name: 'Resume reply' })).toBeVisible();
  const { lamp, note } = parts(page);
  await expect(lamp).toHaveText('');
  await shoot(page, info, `${world}-half-written`);
  await press(lamp, info);
  await expect(note).toContainText(TITLE);
});

for (const world of worlds) test(`${world}: with a question on the letter, each lamp is under its own reply, and opening one answers nothing`, async ({ lattice, page, openProject }, info) => {
  const project = await lattice.createProject({ workers: 0, archived: true }), id = project.coordinator;
  // What the page sends starts a turn a moment later, and there is no reply to put a hint on until then.
  const hint = (title: string): Promise<void> => expect(() => lattice.call(`/api/harness/${id}/hints`, { title, note: NOTE, picture: 'clock' })).toPass({ timeout: 5000 });
  const answers: unknown[] = [];
  page.on('request', (request) => { if (request.url().endsWith('/answer')) answers.push(request.postDataJSON()); });
  await project.send(id, 'Which way is quicker?');
  await hint('First');
  await project.act(id, { say: ANSWER, end: true });
  await project.send(id, 'Where are the markers?');
  await hint('Second');
  await project.act(id, { say: Array.from({ length: 14 }, (_, i) => `Marker ${i + 1} is by its own gate.`).join('\n\n') });
  await lattice.call(`/api/harness/${id}/decisions`, { question: 'Which route should the map lead with?', requestKind: 'decision', context: ['Only one fits on the cover.'], options: [{ label: 'Blue', recommended: true, consequence: 'It is shorter.' }, { label: 'Green', consequence: 'It stays dry.' }] });
  await project.act(id, { end: true });
  await openProject(project, { world });
  const question = page.locator('[data-ask] .paper'), list = page.locator('.talk-list'), { note } = parts(page);
  const line = (words: string): Locator => list.locator('.talk-line').filter({ hasText: words });
  const top = (): Promise<number> => list.evaluate((it) => it.scrollTop);
  const toQuestion = async (): Promise<void> => {
    await press(page.locator('.talk > .talk-more:visible').filter({ hasText: 'Question' }), info);
    await expect(question.locator('h2')).toBeInViewport({ ratio: 0.98 });
  };
  /** Scrolls to the lamp under a reply, as a finger does, and opens it: it is that reply's, and nothing moves. */
  const read = async (words: string, title: string, name: string): Promise<void> => {
    const lamp = line(words).getByTestId('study-lamp');
    await settled(page);
    await lamp.evaluate((it) => {
      const box = it.closest('.talk-list')!;
      box.dispatchEvent(new Event('touchmove', { bubbles: true }));
      box.scrollTop += it.getBoundingClientRect().bottom - box.getBoundingClientRect().bottom + 24;
    });
    await expect(lamp).toBeInViewport({ ratio: 0.9 });
    await shoot(page, info, `${world}-question-${name}`);
    const before = await top();
    await press(lamp, info);
    await expect(note.locator('h3')).toHaveText(title);
    await inside(page, note);
    expect(await top()).toBe(before);
    await shoot(page, info, `${world}-question-${name}-open`);
    await page.keyboard.press('Escape');
    await expect(note).toHaveCount(0);
    expect(await top()).toBe(before);
    expect(answers).toEqual([]);
  };
  await press(page.getByRole('button', { name: /Answer$/ }).filter({ hasText: 'Answer' }).first(), info);
  await expect(question.locator('h2')).toBeInViewport({ ratio: 0.98 });
  await expect(page.locator('.letter-reply')).toHaveCount(0);
  await settled(page);
  await shoot(page, info, `${world}-question`);
  await expect(question.getByTestId('study-lamp')).toHaveCount(0);

  await press(question.getByRole('button', { name: 'Previous reply' }), info);
  await read('Marker 14', 'Second', 'own');
  await read(ANSWER, 'First', 'earlier');
  await toQuestion();

  // Asked about without deciding, and what comes back has a hint too.
  await page.getByRole('textbox', { name: 'Ask without deciding' }).fill('Does green flood?');
  await press(page.getByTestId('send-button'), info);
  await hint('Third');
  await project.act(id, { say: 'It never has.', end: true });
  await expect(line('It never has.').getByTestId('study-lamp')).toHaveCount(1);
  await read('It never has.', 'Third', 'asked-about');
  await toQuestion();

  await press(question.getByRole('button', { name: /^Green/ }), info);
  await expect.poll(() => answers).toEqual([{ answer: 'Green' }]);
  await expect(question).toHaveCount(0);
  // With nothing left to answer, the last reply's lamp is over the field again.
  await hint('Fourth');
  await project.act(id, { say: 'Green is on the cover.', end: true });
  const foot = page.locator('.reply-over').getByTestId('study-lamp');
  await expect(line('Green is on the cover.')).toBeInViewport();
  await expect(foot).toBeVisible();
  await press(foot, info);
  await expect(note.locator('h3')).toHaveText('Fourth');
  await shoot(page, info, `${world}-question-answered`);
  expect(answers).toHaveLength(1);
});

test('Copying the page’s words takes none of the hint', async ({ lattice, project, page }) => {
  await talkOver(lattice, project, { last: true });
  await openChat(page, project);
  await expect(parts(page).lamp).toBeVisible();
  const copied = await page.evaluate(() => { getSelection()!.selectAllChildren(document.querySelector('[data-testid=message-list]')!); return getSelection()!.toString(); });
  expect(copied).toContain(ANSWER);
  expect(copied).not.toMatch(/From your study|tide tables/);
});
