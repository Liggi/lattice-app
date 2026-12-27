/**
 * iOS stops the process that holds the pixels of every canvas when it wants the
 * memory back, and all of them go blank with nothing to say so. Everything the
 * painters keep between pictures is blanked here in the same way.
 */
import type { Page } from '@playwright/test';
import { test, expect, worlds, type Project } from './lattice';

const BLANKS = `{
  const Real = OffscreenCanvas, made = [];
  globalThis.OffscreenCanvas = class extends Real { constructor(w, h) { super(w, h); made.push(this); } };
  addEventListener('message', ({ data }) => { if (data.type === 'hang') made.push(data.canvas); });
  globalThis.blanking = new BroadcastChannel('blank');
  blanking.onmessage = () => {
    for (const canvas of made) {
      const g = canvas.getContext('2d');
      g.save(); g.resetTransform(); g.clearRect(0, 0, canvas.width, canvas.height); g.restore();
    }
    blanking.postMessage(made.length);
  };
}\n`;
async function canBlank(page: Page): Promise<() => Promise<void>> {
  await page.route(/(scene|landscape)\.worker.*\.js/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: BLANKS + await response.text() });
  });
  // Resolves once a painter has done it.
  return () => page.evaluate(() => new Promise<void>((done) => {
    const channel = new BroadcastChannel('blank');
    channel.onmessage = () => { channel.close(); done(); };
    channel.postMessage(null);
  }));
}

/** Goes to another conversation as the app does, with the same painter. A reload would start a new one. */
async function goTo(page: Page, { coordinator, workers }: Project): Promise<void> {
  await page.evaluate((id) => { history.pushState({}, '', `/c/${id}`); dispatchEvent(new PopStateEvent('popstate', { state: {} })); }, coordinator);
  await expect(page.locator('.scene-spot[data-place]')).toHaveCount(workers.length + 1);
}

/** How much of the picture is another colour than it was, 0 to 1. People and water move, so it is never quite none. */
async function changed(page: Page, before: Buffer): Promise<number> {
  const now = await page.screenshot();
  return page.evaluate(async (pictures) => {
    const [a, b] = await Promise.all(pictures.map(async (data) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const canvas = document.createElement('canvas'), g = canvas.getContext('2d')!;
      canvas.width = image.width; canvas.height = image.height;
      g.drawImage(image, 0, 0);
      return g.getImageData(0, 0, canvas.width, canvas.height).data;
    }));
    let other = 0;
    for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 60) other++;
    return other / (a.length / 4);
  }, [before.toString('base64'), now.toString('base64')]);
}

for (const world of worlds) test(`${world}: the whole picture comes back after everything kept goes blank, in this conversation and the next`, async ({ page, lattice, project, openProject }, info) => {
  const blank = await canBlank(page), second = await lattice.createProject({ name: 'Harbour guide' });
  const pictures = new Map<string, Buffer>();
  await page.addInitScript(([id, scene]) => { localStorage.setItem(`lattice.scene.${id}`, JSON.stringify(scene)); }, [project.coordinator, world] as const);
  await openProject(second, { world });
  for (const it of [second, project]) {
    await goTo(page, it);
    // Long enough for whoever lives there to be able to move.
    await page.waitForTimeout(2500);
    pictures.set(it.coordinator, await page.screenshot());
  }
  const canvas = await page.locator('[data-testid=scene] canvas').last().elementHandle();
  await blank();
  await page.waitForTimeout(3000);
  await page.screenshot({ path: info.outputPath('after.png') });
  expect(await changed(page, pictures.get(project.coordinator)!)).toBeLessThan(0.15);
  expect(await canvas!.evaluate((it) => it.isConnected)).toBe(false);
  await expect(page.locator('.scene-spot[data-place]')).toHaveCount(project.workers.length + 1);
  // The other conversation's kept pictures went too, and it can happen again.
  await blank();
  await goTo(page, second);
  await page.waitForTimeout(3000);
  expect(await changed(page, pictures.get(second.coordinator)!)).toBeLessThan(0.15);
});

test('Home comes back whole after everything kept goes blank', async ({ page }, info) => {
  const blank = await canBlank(page);
  await page.goto('/');
  await expect(page.locator('[data-scene] canvas').first()).toBeVisible();
  await page.waitForTimeout(3000);
  const before = await page.screenshot();
  await blank();
  await page.waitForTimeout(3000);
  await page.screenshot({ path: info.outputPath('home.png') });
  expect(await changed(page, before)).toBeLessThan(0.15);
});

test('a picture that stands still comes back too', async ({ page, project, openProject }) => {
  const blank = await canBlank(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const goHome = async (): Promise<void> => { await page.goto('/'); await expect(page.locator('[data-scene] canvas').first()).toBeVisible(); };
  for (const open of [() => openProject(project), goHome]) {
    await open();
    await page.waitForTimeout(3000);
    const before = await page.screenshot();
    await blank();
    await page.waitForTimeout(4000);
    expect(await changed(page, before)).toBeLessThan(0.15);
  }
});
