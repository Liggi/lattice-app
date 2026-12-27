/** Each project opens in the view chosen for it, or the default, and the transcript is a tap away in any of them. Settings can turn the pixel art off everywhere. */
import type { Page } from '@playwright/test';
import { goToView, test, expect, worlds, type Lattice, type Project } from './lattice';

const NAMES: Record<string, 'Harbour' | 'Moon'> = { harbour: 'Harbour', moon: 'Moon' };
const scene = (page: Page) => page.getByTestId('scene');
const editor = (page: Page) => page.locator('[data-composer-box] [role=textbox]');
const lines = (page: Page) => page.getByTestId('message-list');

const button = (page: Page) => page.getByTestId('transcript-switch');
const stored = (page: Page, id: string): Promise<string | null> => page.evaluate((key) => localStorage.getItem(`lattice.scene.${key}`), id);
async function menu(page: Page) {
  await page.getByRole('button', { name: 'More', exact: true }).locator('visible=true').click();
  return page.getByTestId('view-menu');
}
/** Changes something in Settings, as another tab of the same browser. */
async function settings(page: Page, change: (tab: Page) => Promise<void>): Promise<void> {
  const tab = await page.context().newPage();
  // Playwright's WebKit has no push service, and stops for good when Settings asks it whether this browser is subscribed.
  await tab.addInitScript(() => { Reflect.deleteProperty(window, 'Notification'); });
  await tab.goto(new URL('/settings/general', page.url()).href);
  await expect(tab.getByTestId('settings-launch-folder')).toBeEnabled();
  await change(tab);
  await tab.close();
}
const flip = (page: Page, name: 'Talk in the scene'): Promise<void> => settings(page, (tab) => tab.getByRole('switch', { name }).click());
const press = (page: Page, group: string, name: string): Promise<void> => settings(page, (tab) => tab.getByLabel(group, { exact: true }).getByText(name, { exact: true }).click());
const pixels = (page: Page) => page.getByRole('switch', { name: 'Pixel art' });
const turnOff = (page: Page): Promise<void> => page.addInitScript(() => { localStorage['lattice:pixels'] ??= 'off'; });
async function long({ call }: Lattice, project: Project): Promise<void> {
  for (let i = 1; i <= 14; i++) {
    await call(`/api/test/act/${project.coordinator}`, { say: `Sheet ${i} is in, and it folds cleanly along both lines.\n\n${'The margins are as they were. '.repeat(12)}`, end: true });
  }
}
/** What the page has fetched or started for the pictures since it was loaded. */
function watchArt(page: Page): string[] {
  const seen: string[] = [];
  page.on('request', (request) => { if (/PixelArtView|SceneView|\.worker|landscape|harbour|moon/i.test(new URL(request.url()).pathname)) seen.push(request.url()); });
  page.on('worker', (worker) => { seen.push(worker.url()); });
  return seen;
}

// Several scenes are opened one after another in a test, each drawn afresh.
test.setTimeout(90_000);

for (const world of worlds) test.describe(world, () => {
  const other = world === 'moon' ? 'harbour' : 'moon';
  test('the transcript is one tap away and back, with the draft and the place in it kept', async ({ page, lattice, project }, info) => {
    await long(lattice, project);
    await page.goto(`/c/${project.coordinator}`);
    await expect(lines(page).getByText('Sheet 14 is in')).toBeVisible();
    // Classic's view is the transcript.
    await expect(button(page)).toHaveCount(0);
    await lines(page).getByText('Sheet 9 is in').scrollIntoViewIfNeeded();
    await editor(page).click();
    await page.keyboard.type('Leave room for the tide table');
    const at = async (): Promise<number> => Math.round((await lines(page).getByText('Sheet 9 is in').boundingBox())?.y ?? -1);
    const before = await at();
    for (const next of [world, other, world]) {
      await goToView(page, NAMES[next]);
      await expect(scene(page)).toHaveAttribute('data-world', next);
      await expect(editor(page)).toContainText('Leave room for the tide table');
    }
    await page.screenshot({ path: info.outputPath('scene.png') });
    await button(page).click();
    await expect(scene(page)).toBeHidden();
    await expect(button(page)).toHaveAccessibleName(`Back to ${NAMES[world]}`);
    await expect(editor(page)).toContainText('Leave room for the tide table');
    await expect.poll(async () => Math.abs(await at() - before)).toBeLessThanOrEqual(2);
    await page.screenshot({ path: info.outputPath('transcript.png') });
    expect(await stored(page, project.coordinator)).toBe(`"${world}"`);
    await button(page).click();
    await expect(scene(page)).toHaveAttribute('data-world', world);
    // Reading the transcript is a look at it, not a choice.
    await button(page).click();
    await page.reload();
    await expect(scene(page)).toHaveAttribute('data-world', world);
    await goToView(page, 'Classic');
    await expect(scene(page)).toHaveCount(0);
    await page.reload();
    await expect(lines(page).getByText('Sheet 14 is in')).toBeVisible();
    await expect(scene(page)).toHaveCount(0);
  });

  test('a project follows the default until a view is chosen for it, and its workers follow the project', async ({ page, lattice, project }, info) => {
    const second = await lattice.createProject({ name: 'Harbour guide', workers: 1 });
    await page.goto(`/c/${project.coordinator}`);
    await expect(editor(page)).toBeVisible();
    // An open page follows the default as it changes.
    await press(page, 'Pixel Art world', NAMES[world]);
    await press(page, 'Default view', 'Pixel Art');
    await expect(scene(page)).toHaveAttribute('data-world', world);
    expect(await stored(page, project.coordinator)).toBeNull();
    await page.goto(`/c/${second.coordinator}`);
    await expect(scene(page)).toHaveAttribute('data-world', world);
    await goToView(page, NAMES[other]);
    await page.goto(`/c/${second.workers[0]}`);
    await expect(scene(page)).toHaveAttribute('data-world', other);
    await goToView(page, 'Classic');
    await expect(scene(page)).toHaveCount(0);
    const open = await menu(page);
    await page.screenshot({ path: info.outputPath('menu.png') });
    await open.getByRole('button', { name: `Same as its project (${NAMES[other]})` }).click();
    await expect(scene(page)).toHaveAttribute('data-world', other);
    await page.goto(`/c/${second.coordinator}`);
    await (await menu(page)).getByRole('button', { name: `Use default (${NAMES[world]})` }).click();
    await expect(scene(page)).toHaveAttribute('data-world', world);
    expect(await stored(page, second.coordinator)).toBeNull();
    await press(page, 'Default view', 'Classic');
    await expect(scene(page)).toHaveCount(0);
  });

  test('turned off, an open scene goes to the transcript and stays there after a reload, and turned on again it is all as it was', async ({ lattice, project, openProject, context }) => {
    // Playwright's WebKit has no push service, and stops for good when Settings asks it whether this browser is subscribed.
    await context.addInitScript(() => { Reflect.deleteProperty(window, 'Notification'); });
    const page = await openProject(project, { world });
    await page.evaluate(() => { localStorage.setItem('lattice:home-landscape', '"moon"'); });
    await editor(page).click();
    await page.keyboard.type('Leave room for the tide table');
    // Another tab turns it off and on.
    const tab = await context.newPage();
    await tab.goto(`${lattice.url}/manifest.json`);
    await tab.evaluate(() => { localStorage.setItem('lattice:pixels', 'off'); });
    await expect(scene(page)).toHaveCount(0);
    await expect(lines(page).getByText('I’ve split up the work.')).toBeVisible();
    await expect(editor(page)).toContainText('Leave room for the tide table');
    await tab.evaluate(() => { localStorage.removeItem('lattice:pixels'); });
    await expect(scene(page)).toHaveAttribute('data-world', world);
    await tab.close();

    // Once its settings are in, leaving the page interrupts nothing.
    const loaded = (): Promise<void> => expect(page.getByTestId('settings-launch-folder')).toBeEnabled();
    await page.goto('/settings/general');
    await loaded();
    await expect(pixels(page)).toBeChecked();
    await pixels(page).click();
    await page.reload();
    await loaded();
    await expect(pixels(page)).not.toBeChecked();
    await page.goto(`/c/${project.coordinator}`);
    await expect(lines(page).getByText('I’ve split up the work.')).toBeVisible();
    await expect(scene(page)).toHaveCount(0);
    await page.goto('/settings/general');
    await loaded();
    await pixels(page).click();
    await page.goto(`/c/${project.coordinator}`);
    await expect(scene(page)).toHaveAttribute('data-world', world);
    await page.goto('/');
    await expect(page.locator('[data-scene=moon]')).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
  });
});

test('with pixel art off, nothing of it is shown or fetched on any page', async ({ page, project, isMobile }, info) => {
  await turnOff(page);
  await page.addInitScript((id) => { localStorage.setItem(`lattice.scene.${id}`, '"harbour"'); }, project.coordinator);
  const art = watchArt(page);
  for (const id of [project.coordinator, project.workers[0]]) {
    await page.goto(`/c/${id}`);
    await expect(editor(page)).toBeVisible();
    await expect(button(page)).toHaveCount(0);
    // Board has no pictures, so it is there either way.
    await expect((await menu(page)).getByRole('button')).toHaveText(['Classic', 'Board']);
    await page.keyboard.press('Escape');
  }
  for (const kind of ['/new?mode=bypassPermissions', '/new?coordinator=1&mode=bypassPermissions']) {
    await page.goto(kind);
    await expect(page.getByRole('textbox').first()).toBeVisible();
    await expect(page.getByTestId('start-strip')).toHaveCount(0);
  }
  // Home is a picture, so the app opens on the first session instead.
  await page.goto('/');
  await expect(page).toHaveURL(/\/c\/conv-/);
  await expect(page.getByTestId('sidebar-home')).toHaveCount(0);
  // Longer than the app waits before it draws Home ahead of a visit.
  await page.waitForTimeout(2500);
  await page.screenshot({ path: info.outputPath(`off-${isMobile ? 'phone' : 'desktop'}.png`) });
  expect(art).toEqual([]);
});

test('with pixel art off, the menu has Classic and Board', async ({ page, project }) => {
  await turnOff(page);
  const art = watchArt(page);
  await page.goto(`/c/${project.coordinator}`);
  await expect((await menu(page)).getByRole('button', { name: /^(Classic|Pixel Art|Harbour|Moon|Board)$/ })).toHaveText(['Classic', 'Board']);
  expect(art).toEqual([]);
});

test('Talk in the scene is turned off and on in Settings while a scene is on show', async ({ page, project }) => {
  await page.goto(`/c/${project.coordinator}`);
  await goToView(page, 'Moon');
  // Without it, what has been said is left to the transcript.
  const since = page.getByRole('button', { name: /^Since your message/ });
  await expect(since).toBeVisible();
  await flip(page, 'Talk in the scene');
  await expect(since).toHaveCount(0);
  await expect(scene(page)).toBeVisible();
  await flip(page, 'Talk in the scene');
  await expect(since).toBeVisible();
});

test('a choice made before there were views is kept, and the old Chat follows the default', async ({ page, lattice, project }) => {
  const second = await lattice.createProject({ name: 'Harbour guide', workers: 0 });
  await page.addInitScript(([a, b]) => { localStorage[`lattice.scene.${a}`] ??= '"moon"'; localStorage[`lattice.scene.${b}`] ??= '"chat"'; }, [project.coordinator, second.coordinator]);
  await page.goto(`/c/${project.coordinator}`);
  await expect(scene(page)).toHaveAttribute('data-world', 'moon');
  await page.goto(`/c/${second.coordinator}`);
  await expect(editor(page)).toBeVisible();
  await expect(scene(page)).toHaveCount(0);
});

test('a link to a message opens the transcript at it, and leaves the view as it was chosen', async ({ page, lattice, project, openProject }) => {
  await long(lattice, project);
  await openProject(project, { world: 'harbour' });
  await button(page).click();
  const id = await lines(page).locator('[data-message-id]').filter({ hasText: 'Sheet 14 is in' }).first().getAttribute('data-message-id');
  await page.goto(`/c/${project.coordinator}?message=${encodeURIComponent(id!)}`);
  await expect(lines(page).getByText('Sheet 14 is in')).toBeInViewport();
  await expect(button(page)).toHaveAccessibleName('Back to Harbour');
  expect(await stored(page, project.coordinator)).toBe('"harbour"');
});

test('a link to an open question opens the transcript at its card, also when that was in view under the scene', async ({ page, lattice, project, openProject }) => {
  const { id: asked } = await lattice.call<{ id: string }>(`/api/harness/${project.coordinator}/decisions`, { requestKind: 'decision', title: 'Cover', question: 'Which cover should we print?', context: ['Both are drawn and fit the fold.'], options: [{ label: 'The lighthouse', consequence: 'Two colours' }, { label: 'The harbour', consequence: 'Four colours' }] });
  await project.act(project.coordinator, { end: true });
  await openProject(project, { world: 'harbour' });
  await page.goto(`/c/${project.coordinator}?question=${asked}`);
  await expect(scene(page)).toBeHidden();
  await expect(lines(page).getByRole('button', { name: /The lighthouse/ })).toBeInViewport();
});

test('a permission is asked for over the scene and the transcript alike, and is given from either', async ({ page, lattice, project }) => {
  const { conversationId } = await lattice.call<{ conversationId: string }>('/api/conv/create', { provider: 'claude', workingDirectory: project.folder, permissionMode: 'default', message: 'Print the proof.' });
  await page.goto(`/c/${conversationId}`);
  await goToView(page, 'Moon');
  const decided = lattice.call('/api/permissions/hooks/permission-request', { tool_name: 'Bash', tool_input: { command: 'npm run print' }, session_id: conversationId, hook_event_name: 'PermissionRequest' });
  const allow = page.getByTestId('permission-allow-button');
  for (const name of ['Transcript', 'Classic', 'Moon'] as const) {
    await expect(allow).toBeVisible();
    await goToView(page, name);
  }
  await allow.click();
  expect(JSON.stringify(await decided)).toContain('"allow"');
  await expect(allow).toHaveCount(0);
});

test('phones have a full-height button for the transcript, and the header fits', async ({ page, project, isMobile }, info) => {
  test.skip(!isMobile);
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 740 });
    await page.goto(`/c/${project.workers[0]}`);
    await goToView(page, 'Harbour');
    const box = await button(page).boundingBox();
    expect(box?.height).toBe(40);
    expect(box?.width).toBe(40);
    await button(page).click();
    await expect(button(page)).toHaveText(/Harbour/);
    await expect(button(page).getByText('Harbour')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.screenshot({ path: info.outputPath(`${width}.png`) });
    await button(page).click();
    await goToView(page, 'Classic');
  }
});
