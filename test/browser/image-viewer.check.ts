/** Images opened from a message: the size each kind opens at, and zooming and moving around it on a phone and on a computer. */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import sharp from 'sharp';
import { test, expect, type Lattice } from './lattice';

const PHONE_SHOT = { name: 'Phone', w: 780, h: 1688 };
const DESKTOP_SHOT = { name: 'Desktop', w: 1440, h: 900 };
const DESKTOP_AFTER = { name: 'Desktop after', w: 1440, h: 900 };
const LONG_PAGE = { name: 'Long page', w: 1440, h: 3600 };
type Shot = typeof PHONE_SHOT;

/** A numbered square every 100 pixels, so a screenshot of a failure says where it is. */
async function draw({ w, h }: Shot, file: string): Promise<void> {
  const cells = Array.from({ length: Math.ceil(w / 100) * Math.ceil(h / 100) }, (_, i) => {
    const x = i % Math.ceil(w / 100), y = Math.floor(i / Math.ceil(w / 100));
    return `<rect x="${x * 100}" y="${y * 100}" width="98" height="98" fill="hsl(${(x * 40 + y * 13) % 360} 40% 30%)"/><text x="${x * 100 + 8}" y="${y * 100 + 30}" font-size="22" fill="white">${x},${y}</text>`;
  });
  await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${cells.join('')}</svg>`)).png().toFile(file);
}

interface Viewer {
  image: Locator;
  stage: Locator;
  overview: Locator;
  fit: Locator;
  slider: Locator;
  box: () => Promise<{ x: number; y: number; width: number; height: number }>;
  /** Where the middle of the stage is on the image, as fractions of it. */
  middle: () => Promise<{ x: number; y: number }>;
  press: (what: Locator) => Promise<void>;
  drag: (dx: number, dy: number) => Promise<void>;
  twice: (x: number, y: number) => Promise<void>;
}

async function open(lattice: Lattice, page: Page, folder: string, isMobile: boolean, shots: Shot[], at = 0): Promise<Viewer> {
  mkdirSync(folder, { recursive: true });
  const { conversationId: id } = await lattice.call<{ conversationId: string }>('/api/conv/create', {
    archived: true, provider: 'claude', workingDirectory: folder, message: 'What does it look like?',
  });
  const lines = await Promise.all(shots.map(async (shot, i) => {
    const file = path.join(folder, `shot-${i}.png`);
    await draw(shot, file);
    return `![${shot.name}](${file})`;
  }));
  await lattice.call(`/api/test/act/${id}`, { say: `Here it is.\n\n${lines.join('\n\n')}`, end: true });
  await page.goto(`/c/${id}`);
  const press = async (what: Locator): Promise<void> => { await (isMobile ? what.tap() : what.click()); };
  await press(page.locator('[data-viewable-image]').nth(at));
  const image = page.locator('[data-image-viewer] img[data-shown]'), stage = page.locator('[data-image-viewer-stage]');
  await expect(image).toBeVisible();
  const box = async (): Promise<{ x: number; y: number; width: number; height: number }> => (await image.boundingBox())!;
  return {
    image, stage, box, press,
    overview: page.locator('[data-image-viewer-overview]'),
    fit: page.getByRole('button', { name: 'Fit', exact: true }),
    slider: page.getByRole('slider', { name: 'Zoom' }),
    middle: async () => {
      const s = (await stage.boundingBox())!, i = await box();
      return { x: (s.x + s.width / 2 - i.x) / i.width, y: (s.y + s.height / 2 - i.y) / i.height };
    },
    drag: async (dx, dy) => {
      const s = (await stage.boundingBox())!, x = s.x + s.width / 2, y = s.y + s.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + dx, y + dy, { steps: 6 });
      await page.mouse.up();
    },
    twice: async (x, y) => {
      if (!isMobile) { await page.mouse.dblclick(x, y); return; }
      await page.touchscreen.tap(x, y);
      await page.touchscreen.tap(x, y);
    },
  };
}

test('a phone screenshot is whole on a computer, and fills the width of a phone from its top', async ({ lattice, page, isMobile }, info) => {
  const { box, stage, fit, press, drag } = await open(lattice, page, info.outputDir, isMobile, [PHONE_SHOT]);
  const room = (await stage.boundingBox())!, opened = await box();
  await page.screenshot({ path: info.outputPath('open.png') });
  if (!isMobile) {
    expect(opened.y).toBeGreaterThanOrEqual(room.y);
    expect(opened.y + opened.height).toBeLessThanOrEqual(room.y + room.height);
    expect(opened.height).toBeGreaterThan(room.height * 0.9);
    return;
  }
  expect(opened.width).toBeCloseTo(390, 0);
  expect(opened.y - room.y).toBeCloseTo(12, 0);
  await drag(0, -100);
  expect((await box()).y).toBeCloseTo(opened.y - 100, 0);
  await press(fit);
  expect((await box()).height).toBeLessThanOrEqual(room.height);
});

test('a long page opens at its full width and scrolls', async ({ lattice, page, isMobile }, info) => {
  const { box, stage, drag } = await open(lattice, page, info.outputDir, isMobile, [LONG_PAGE]);
  const room = (await stage.boundingBox())!, opened = await box();
  expect(opened.width).toBeGreaterThan(room.width - 30);
  expect(opened.y - room.y).toBeCloseTo(12, 0);
  if (isMobile) await drag(0, -200);
  else {
    await page.mouse.move(room.x + 300, room.y + 300);
    await page.mouse.wheel(0, 200);
  }
  await expect.poll(async () => (await box()).y).toBeCloseTo(opened.y - 200, 0);
  expect((await box()).width).toBeCloseTo(opened.width, 0);
});

test('on a phone a wide screenshot fills the height, and the overview, slider and Fit move around it', async ({ lattice, page, isMobile }, info) => {
  test.skip(!isMobile, 'a wide screen shows it whole');
  const { box, stage, overview, middle, slider, fit, press, twice } = await open(lattice, page, info.outputDir, isMobile, [DESKTOP_SHOT, DESKTOP_AFTER]);
  const room = (await stage.boundingBox())!, opened = await box();
  await page.screenshot({ path: info.outputPath('open.png') });
  expect(opened.height).toBeGreaterThan(room.height * 0.9);
  const small = (await overview.boundingBox())!;
  await overview.tap({ position: { x: small.width * 0.7, y: small.height * 0.3 } });
  await expect.poll(async () => (await middle()).x).toBeCloseTo(0.7, 1);
  const line = (await slider.boundingBox())!;
  await page.touchscreen.tap(line.x + line.width * 0.7, line.y + line.height / 2);
  await expect.poll(async () => (await box()).width).toBeGreaterThan(opened.width * 1.4);
  expect((await middle()).x).toBeCloseTo(0.7, 1);
  expect((await middle()).y).toBeCloseTo(0.3, 1);
  // Out and in again comes back to the same place.
  const there = await middle();
  for (const name of ['Zoom out', 'Zoom out', 'Zoom out', 'Zoom out', 'Zoom out', 'Zoom out', 'Zoom in', 'Zoom in', 'Zoom in', 'Zoom in', 'Zoom in']) await press(page.getByRole('button', { name }));
  expect((await middle()).x).toBeCloseTo(there.x, 1);
  expect((await middle()).y).toBeCloseTo(there.y, 1);

  await press(fit);
  const whole = await box();
  expect(whole.x).toBeCloseTo(12, 0);
  expect(whole.width).toBeCloseTo(366, 0);
  await expect(overview).toBeHidden();
  // The stage hasn't moved, so nothing jumps as the overview comes and goes.
  expect(await stage.boundingBox()).toEqual(room);
  await twice(whole.x + whole.width * 0.6, whole.y + whole.height * 0.4);
  await expect(overview).toBeVisible();
  expect((await middle()).x).toBeCloseTo(0.6, 1);
  expect((await middle()).y).toBeCloseTo(0.4, 1);

  await press(page.getByRole('button', { name: 'Next image' }));
  await expect(page.locator('[data-image-viewer-caption]')).toHaveText('Desktop after');
  await press(page.locator('[data-image-viewer-close]'));
  await expect(page.locator('[data-image-viewer]')).toHaveCount(0);
  await expect(page.locator('[data-viewable-image]').first()).toBeInViewport();
});

test('two fingers zoom and one finger moves by as much as they do', async ({ lattice, page, isMobile, browserName }, info) => {
  test.skip(!isMobile || browserName !== 'chromium', 'touches with two fingers can only be sent to Chromium');
  const { box, stage } = await open(lattice, page, info.outputDir, isMobile, [DESKTOP_SHOT]);
  const touch = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: number[][]) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  const room = (await stage.boundingBox())!, y = room.y + room.height / 2, before = await box();
  await send('touchStart', [[155, y], [235, y]]);
  for (let d = 2; d <= 20; d += 2) await send('touchMove', [[155 - d, y], [235 + d, y]]);
  await send('touchEnd', []);
  const pinched = await box();
  expect(pinched.width / before.width).toBeCloseTo(1.5, 1);
  await send('touchStart', [[265, y]]);
  for (let d = 1; d <= 10; d++) await send('touchMove', [[265 - d * 9, y - d * 5]]);
  await send('touchEnd', []);
  const moved = await box();
  expect(moved.x - pinched.x).toBeCloseTo(-90, 0);
  expect(moved.y - pinched.y).toBeCloseTo(-50, 0);
});

test('on a computer, scrolling moves an enlarged image and a trackpad pinch zooms it, not the page', async ({ lattice, page, isMobile, browserName }, info) => {
  test.skip(isMobile, 'a wheel');
  const { box, image, slider, twice } = await open(lattice, page, info.outputDir, isMobile, [DESKTOP_SHOT, PHONE_SHOT]);
  const whole = await box(), x = whole.x + whole.width * 0.6, y = whole.y + whole.height * 0.5;
  await page.mouse.move(x, y);
  await page.mouse.wheel(0, 120);
  await page.waitForTimeout(150);
  expect(await box()).toEqual(whole);

  // Safari's own pinch events can't be made by a test, so these are look-alikes with the same names.
  const stopped = await image.evaluate((it, { safari, at }) => {
    const send = (type: string, more: object) => {
      const e = safari ? new MouseEvent(type, { bubbles: true, cancelable: true, ...at }) : new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, ...at, ...more });
      if (safari) Object.assign(e, more);
      return !it.dispatchEvent(e);
    };
    return safari
      ? [send('gesturestart', { scale: 1 }), send('gesturechange', { scale: 1.5 }), send('gesturechange', { scale: 2 })]
      : Array.from({ length: 10 }, () => send('wheel', { deltaY: -100 * Math.log(2) / 10 }));
  }, { safari: browserName === 'webkit', at: { clientX: x, clientY: y } });
  expect(stopped.every(Boolean)).toBe(true);
  await expect.poll(async () => (await box()).width / whole.width).toBeCloseTo(2, 1);
  const near = await box();
  expect((x - near.x) / near.width).toBeCloseTo(0.6, 1);
  await page.mouse.wheel(60, 90);
  await expect.poll(async () => (await box()).y).toBeCloseTo(near.y - 90, 0);
  expect((await box()).x).toBeCloseTo(near.x - 60, 0);
  await twice(x, y);
  await expect.poll(async () => (await box()).width).toBeCloseTo(whole.width, 0);

  // The arrow keys still page after the slider has been used with the mouse.
  const line = (await slider.boundingBox())!;
  await page.mouse.click(line.x + line.width / 2, line.y + line.height / 2);
  await expect.poll(async () => (await box()).width).toBeGreaterThan(whole.width * 2);
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('[data-image-viewer-caption]')).toHaveText('Phone');
  await expect.poll(async () => (await box()).height).toBeLessThan(800);
});
