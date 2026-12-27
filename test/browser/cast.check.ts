/**
 * Everybody is drawn as the person they are given, in both worlds and after a
 * reload, and a client is never asked for somebody it doesn't have.
 */
import type { Page } from '@playwright/test';
import type { PersonBrief } from '@/types/character';
import { CAST, ORIGINALS } from '../../src/utils/cast';
import { test, expect, worlds } from './lattice';

type Workers = { people: Record<string, PersonBrief> };
/** The portrait on somebody's card, as a picture. */
async function faceOf(page: Page, task: string): Promise<string> {
  const card = page.locator('.scene-card');
  await expect(async () => {
    await page.locator(`.scene-spot[aria-label^="${task}"]`).click();
    await expect(card.locator('.person-portrait canvas')).toBeVisible({ timeout: 1000 });
  }).toPass();
  const face = await card.locator('.person-portrait canvas').evaluate((it) => (it as HTMLCanvasElement).toDataURL());
  await page.keyboard.press('Escape');
  await expect(card).toHaveCount(0);
  return face;
}

for (const world of worlds) {
  test(`${world}: everybody new has a face of their own, which is there again after a reload`, async ({ page, lattice, openProject }) => {
    const first = await lattice.createProject({ workers: 6 }), second = await lattice.createProject({ workers: 6 });
    const read = async (id: string): Promise<PersonBrief[]> => Object.values((await lattice.call<Workers>(`/api/conv/${id}/workers`, undefined, 'GET')).people);
    const all = [...await read(first.coordinator), ...await read(second.coordinator)];
    expect(all).toHaveLength(14);
    expect(new Set(all.map(({ figure }) => figure)).size).toBe(14);
    await openProject(second, { world });
    const face = await faceOf(page, 'Place names');
    expect(await faceOf(page, 'Draw the walking')).not.toBe(face);
    await page.reload();
    await expect(page.locator('.scene-spot[data-place]')).toHaveCount(7);
    expect(await faceOf(page, 'Place names')).toBe(face);
  });

  test(`${world}: the first card opened has room for all that is on it`, async ({ page, lattice, openProject }) => {
    const project = await lattice.createProject(), [worker] = project.workers;
    await page.route(`**/api/conv/${project.coordinator}/workers*`, async (route) => {
      const response = await route.fetch(), data = await response.json() as Workers & { workers: { worker: string; task: string }[] };
      Object.assign(data.people[worker], { knownFor: ['collaborative'], returned: { since: Date.now(), sameSession: false, together: true } });
      // Wrapped in the card, and not in a wider one.
      Object.assign(data.workers.find((it) => it.worker === worker)!, { task: 'Paint five scenes for the lighthouse at the harbour' });
      await route.fulfill({ response, json: data });
    });
    await openProject(project, { world });
    await page.locator('.scene-spot[aria-label^="Paint five"]').click();
    await expect(page.locator('.person-before b')).toBeVisible();
    const tops = await page.locator('.person-card').evaluate((card) => [...card.querySelectorAll('.person-trait, .person-on > b, .person-doing, .person-before')].map((it) => it.getBoundingClientRect()).map(({ top, bottom }) => ({ top, bottom })));
    expect(tops).toHaveLength(4);
    for (const [i, { top }] of tops.slice(1).entries()) expect(top).toBeGreaterThan(tops[i].bottom);
  });

  test(`${world}: somebody a newer server knows and this client doesn't is one of the first thirteen`, async ({ page, lattice, openProject }) => {
    const project = await lattice.createProject({ workers: 3 }), figures = [undefined, CAST, ORIGINALS];
    await page.route(`**/api/conv/${project.coordinator}/workers*`, async (route) => {
      const response = await route.fetch(), data = await response.json() as Workers;
      project.workers.forEach((id, i) => Object.assign(data.people[id], { look: 5, figure: figures[i], habit: 'tea' }));
      await route.fulfill({ response, json: data });
    });
    await openProject(project, { world });
    const first = await faceOf(page, 'Place names');
    expect(await faceOf(page, 'Draw the walking')).toBe(first);
    expect(await faceOf(page, 'Find out why')).not.toBe(first);
  });
}
