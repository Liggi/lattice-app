/** Everyone in a project's scene can be tapped where it opens, and nothing laid over the picture hides their feet. */
import { test, expect, worlds } from './lattice';

const VIEWS = [
  { name: 'a narrow phone', width: 320, height: 568 },
  { name: 'a phone held sideways', width: 844, height: 390 },
  { name: 'a phone held sideways, with the panel opened', width: 844, height: 390, panel: true },
];

for (const world of worlds) for (const { name, panel, ...viewport } of VIEWS) test.describe(`${world} on ${name}`, () => {
  test.use({ viewport });
  test('opens with twelve workers clear of the reply box and the button over it', async ({ page: first, lattice, openProject }) => {
    if (panel) await first.addInitScript(() => localStorage.setItem('insightsPanelOpen', 'true'));
    const project = await lattice.createProject({ workers: 12 });
    const page = await openProject(project, { world });
    const people = page.locator('.scene-spot[data-place]');
    await expect(people).toHaveCount(13);
    const wrong = () => people.evaluateAll((spots) => spots.flatMap((spot) => {
      const ground = spot.closest<HTMLElement>('.scene-ground')!, zoom = ground.offsetWidth / (ground.offsetHeight > ground.offsetWidth ? 332 : 944);
      const { left, width, bottom } = spot.getBoundingClientRect(), who = spot.getAttribute('aria-label');
      const at = (up: number) => document.elementFromPoint(left + width / 2, bottom - up * zoom);
      // Somebody in front may stand over their feet, but nothing from outside the picture.
      return [...(at(20)?.closest('.scene-spot') === spot ? [] : [`${who}: a tap misses them`]), ...(at(1)?.closest('.scene-ground') ? [] : [`${who}: feet covered`])];
    }));
    await expect.poll(wrong).toEqual([]);
    // A long reply moves the picture while it is there, and no longer than that.
    const top = () => page.locator('.scene-view').evaluate((view) => view.scrollTop);
    const opened = await top(), reply = page.locator('.cm-content');
    await reply.fill('one\ntwo\nthree\nfour\nfive');
    await expect.poll(top).not.toBe(opened);
    await reply.fill('');
    await expect.poll(top).toBe(opened);
  });
});
