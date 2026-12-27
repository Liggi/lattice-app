/** Going from Classic to a scene the first time, when what the scene needs comes in slowly. */
import { test, expect, worlds } from './lattice';

const LATE = { nothing: null, 'its stylesheet': /(PixelArtView|SceneView)-[^/]*\.css/, 'another stylesheet': /\/slow\.css/ };

for (const world of worlds) for (const [what, late] of Object.entries(LATE)) test(`${world}: choosing it shows whoever is there with ${what} late`, async ({ lattice, page, isMobile }) => {
  const project = await lattice.createProject({ workers: 0, archived: true });
  if (late) await page.route(late, async (route) => {
    await new Promise((after) => { setTimeout(after, 3000); });
    await (what === 'its stylesheet' ? route.continue() : route.fulfill({ contentType: 'text/css', body: '' }));
  });
  await page.goto(`/c/${project.coordinator}`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'More', exact: true }).locator('visible=true').click();
  const button = page.getByTestId('view-menu').getByRole('button', { name: world === 'moon' ? 'Moon' : 'Harbour' });
  await button.waitFor();
  // Such as a plugin's. Safari applies no stylesheet added after it until it is in.
  if (what === 'another stylesheet') await page.evaluate(() => { document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: '/slow.css' })); });
  await (isMobile ? button.tap() : button.click());
  await expect(page.locator(`[data-testid=scene][data-world=${world}] .scene-spot[data-place]`)).toHaveCount(1, { timeout: 12_000 });
  await expect(page.locator('.scene-picture canvas').last()).toBeVisible();
});
