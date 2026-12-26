/** Going between Chat and a scene is one tap each way, and Settings can turn the pixel art off everywhere. */
import type { Locator, Page } from '@playwright/test';
import { test, expect, worlds, type Lattice, type Project } from './lattice';

const NAMES: Record<string, string> = { harbour: 'Harbour', moon: 'Moon' };
const scene = (page: Page) => page.getByTestId('scene');
const editor = (page: Page) => page.locator('[data-composer-box] [role=textbox]');
const lines = (page: Page) => page.getByTestId('message-list');

/** One tap, to the other side. */
async function tap(page: Page, isMobile: boolean, name: string): Promise<void> {
  if (!isMobile) { await page.getByTestId('look-switch').getByRole('button', { name }).click(); return; }
  await page.getByRole('button', { name: `Show ${name}`, exact: true }).click();
}
/** Opens a menu and picks from it. The reply box takes the focus once a conversation has loaded, which closes one opened before then. */
async function pick(menu: Locator, item: Locator): Promise<void> {
  await expect(async () => { await menu.click({ timeout: 3000 }); await item.click({ timeout: 3000 }); }).toPass();
}
const more = (page: Page) => page.getByRole('button', { name: /^More/ }).last();
const openMenu = (page: Page): Promise<void> => expect(async () => {
  await more(page).click({ timeout: 1000 });
  await expect(page.getByTestId('session-feedback')).toBeVisible({ timeout: 1000 });
}).toPass();
const choose = (page: Page, isMobile: boolean, name: string): Promise<void> => pick(
  isMobile ? more(page) : page.getByTestId('look-choices'),
  page.getByRole('group', { name: 'Scene' }).locator('visible=true').getByRole('button', { name }),
);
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
  page.on('request', (request) => { if (/SceneView|\.worker|landscape|harbour|moon/i.test(new URL(request.url()).pathname)) seen.push(request.url()); });
  page.on('worker', (worker) => { seen.push(worker.url()); });
  return seen;
}

// Several scenes are opened one after another in a test, each drawn afresh.
test.setTimeout(90_000);

for (const world of worlds) test.describe(world, () => {
  test('one tap goes to the scene and back, to the same scene, with the draft and the place in the chat kept', async ({ page, lattice, project, isMobile }, info) => {
    await long(lattice, project);
    await page.goto(`/c/${project.coordinator}`);
    await expect(lines(page).getByText('Sheet 14 is in')).toBeVisible();
    await choose(page, isMobile, NAMES[world]);
    await expect(scene(page)).toHaveAttribute('data-world', world);
    await tap(page, isMobile, 'Chat');
    await expect(scene(page)).toHaveCount(0);

    await lines(page).getByText('Sheet 9 is in').scrollIntoViewIfNeeded();
    await editor(page).click();
    await page.keyboard.type('Leave room for the tide table');
    const at = async (): Promise<number> => Math.round((await lines(page).getByText('Sheet 9 is in').boundingBox())?.y ?? -1);
    const before = await at();
    const box = await page.getByTestId(isMobile ? 'look-switch-phone' : 'look-switch').boundingBox();
    await tap(page, isMobile, NAMES[world]);
    await expect(scene(page)).toHaveAttribute('data-world', world);
    expect(await page.getByTestId(isMobile ? 'look-switch-phone' : 'look-switch').boundingBox()).toEqual(box);
    await page.screenshot({ path: info.outputPath('scene.png') });
    await tap(page, isMobile, 'Chat');
    await expect(scene(page)).toHaveCount(0);
    await expect(editor(page)).toContainText('Leave room for the tide table');
    await expect.poll(async () => Math.abs(await at() - before)).toBeLessThanOrEqual(2);
    await page.screenshot({ path: info.outputPath('chat.png') });

    // The switch still goes there after a reload, and the scene opens by itself if that is how it was left.
    await page.reload();
    await tap(page, isMobile, NAMES[world]);
    await expect(scene(page)).toHaveAttribute('data-world', world);
    await page.reload();
    await expect(scene(page)).toHaveAttribute('data-world', world);
  });

  test('each conversation keeps its own scene', async ({ page, lattice, project, isMobile }) => {
    const other = world === 'moon' ? 'harbour' : 'moon';
    const second = await lattice.createProject({ name: 'Harbour guide', workers: 1 });
    await page.goto(`/c/${project.coordinator}`);
    await choose(page, isMobile, NAMES[world]);
    await expect(scene(page)).toHaveAttribute('data-world', world);
    await tap(page, isMobile, 'Chat');
    await page.goto(`/c/${second.coordinator}`);
    await choose(page, isMobile, NAMES[other]);
    await expect(scene(page)).toHaveAttribute('data-world', other);
    await tap(page, isMobile, 'Chat');
    await page.goto(`/c/${project.coordinator}`);
    await tap(page, isMobile, NAMES[world]);
    await expect(scene(page)).toHaveAttribute('data-world', world);
  });

  test('turned off, an open scene goes to its chat and stays there after a reload, and turned on again it is all as it was', async ({ lattice, project, openProject, context }) => {
    // Playwright's WebKit has no push service, and stops for good when Settings asks it whether this browser is subscribed.
    await context.addInitScript(() => { Reflect.deleteProperty(window, 'Notification'); });
    const page = await openProject(project, { world });
    await page.evaluate(() => { localStorage.setItem('lattice:home-landscape', '"moon"'); });
    await editor(page).click();
    await page.keyboard.type('Leave room for the tide table');
    // Another tab turns it off and on.
    const other = await context.newPage();
    await other.goto(`${lattice.url}/manifest.json`);
    await other.evaluate(() => { localStorage.setItem('lattice:pixels', 'off'); });
    await expect(scene(page)).toHaveCount(0);
    await expect(lines(page).getByText('I’ve split up the work.')).toBeVisible();
    await expect(editor(page)).toContainText('Leave room for the tide table');
    await other.evaluate(() => { localStorage.removeItem('lattice:pixels'); });
    await expect(scene(page)).toHaveAttribute('data-world', world);
    await other.close();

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
    await expect(page.getByTestId('look-switch')).toHaveCount(0);
    await expect(page.getByTestId('look-switch-phone')).toHaveCount(0);
    await openMenu(page);
    await expect(page.getByRole('group', { name: 'Scene' })).toHaveCount(0);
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

test('the menu offers no trial, with pixel art on or off', async ({ page, project }, info) => {
  // One left over from a build that had it changes nothing.
  await page.addInitScript(() => { localStorage.setItem('lattice.visualiser-trial', JSON.stringify({ until: Date.now() + 86_400_000, look: 'visual' })); });
  for (const state of ['on', 'off']) {
    await page.goto('/manifest.json');
    await page.evaluate((value) => { localStorage.setItem('lattice:pixels', value); }, state);
    await page.goto(`/c/${project.coordinator}`);
    await expect(lines(page).getByText('I’ve split up the work.')).toBeVisible();
    await openMenu(page);
    await expect(page.getByText(/visualiser/i)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Visual' })).toHaveCount(0);
    await page.screenshot({ path: info.outputPath(`menu-${state}.png`) });
  }
});

test('the narrowest phones have the switch too, and Search in the menu', async ({ page, project, isMobile }, info) => {
  test.skip(!isMobile);
  for (const width of [320, 360]) {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 740 });
    await page.goto(`/c/${project.workers[0]}`);
    await tap(page, true, 'Harbour');
    await expect(scene(page)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.screenshot({ path: info.outputPath(`${width}.png`) });
    await page.getByRole('button', { name: /^More/ }).last().click();
    await page.screenshot({ path: info.outputPath(`${width}-menu.png`) });
    if (width === 320) await expect(page.getByRole('button', { name: 'Search', exact: true }).locator('visible=true')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await tap(page, true, 'Chat');
    await expect(scene(page)).toHaveCount(0);
  }
});
