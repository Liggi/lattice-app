/** Whoever has their card open has a ring at their feet, and an arrow over them, painted into the scene for as long as the card is up. */
import type { Page } from '@playwright/test';
import { test, expect, worlds } from './lattice';

const TASKS = ['Place names for the map', 'Draw the walking routes'];
const at = (page: Page, task: string) => page.locator(`.scene-spot[aria-label^="${task}"]`);

/** Whether the ring's lightest colour, as each world's light leaves it, is around somebody's feet. Nothing else there has much of it. */
const ringed = (page: Page, task: string): Promise<boolean> => at(page, task).evaluate((spot: HTMLElement) => {
  const picture = document.querySelector<HTMLCanvasElement>('.scene-picture:not([hidden]) > canvas[width]:not([width="0"]):last-child')!;
  const zoom = picture.clientWidth / picture.width, copy = new OffscreenCanvas(40, 24).getContext('2d')!;
  copy.drawImage(picture, Math.round(spot.offsetLeft / zoom) - 20, Math.round(spot.offsetTop / zoom) - 12, 40, 24, 0, 0, 40, 24);
  const light = spot.closest('[data-world=moon]') ? [193, 255, 255] : [255, 246, 186], { data } = copy.getImageData(0, 0, 40, 24);
  return Array.from({ length: 960 }, (_, i) => light.every((n, c) => Math.abs(data[i * 4 + c] - n) < 12)).filter(Boolean).length > 16;
});

for (const world of worlds) test(`${world}: the ring goes with the card, from one worker to another and away`, async ({ page, lattice, isMobile }, info) => {
  const create = async (body: object): Promise<string> =>
    (await lattice.call<{ conversationId: string }>('/api/conv/create', { provider: 'claude', workingDirectory: info.outputPath(), archived: true, ...body })).conversationId;
  const coordinator = await create({ coordinator: true, message: 'Let’s make a pocket map of the coast path.' });
  const people: Record<string, unknown> = {};
  for (const task of TASKS) {
    const id = await create({ pickedUpFrom: coordinator, task, message: task });
    people[id] = (await lattice.call<{ people: Record<string, unknown> }>(`/api/conv/${id}/workers`, undefined, 'GET')).people[id];
  }
  // They are put away on the server, and at work on this page.
  await page.route(`**/api/conv/${coordinator}/workers*`, async (route) => {
    const response = await route.fetch(), data = await response.json() as { workers: object[]; people: object };
    data.workers.forEach((worker, i) => Object.assign(worker, { archived: false, phase: 'working', runtime: 'working', station: { look: i + 1, place: i + 1, doing: 'read' } }));
    await route.fulfill({ response, json: { ...data, people: { ...data.people, ...people } } });
  });
  await page.addInitScript(([id, scene]) => { localStorage.setItem(`lattice.scene.${id}`, JSON.stringify(scene)); }, [coordinator, world] as const);
  await page.goto(`/c/${coordinator}`);
  await expect(page.locator('.scene-spot[data-place]')).toHaveCount(3);
  const rings = (): Promise<boolean[]> => Promise.all(TASKS.map((task) => ringed(page, task)));
  const [one, two] = TASKS.map((task) => at(page, task));

  await expect.poll(rings).toEqual([false, false]);
  await one.click();
  await expect.poll(rings).toEqual([true, false]);
  await two.click();
  await expect.poll(rings).toEqual([false, true]);
  await page.keyboard.press('Escape');
  await expect(page.locator('.scene-card')).toHaveCount(0);
  if (!isMobile) await page.mouse.move(0, 0);
  await expect.poll(rings).toEqual([false, false]);
});
