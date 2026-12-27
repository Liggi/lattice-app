/**
 * The mill in the harbour and the receiver on the Moon, which a project's jobs run on.
 * Every session here is archived from the start; only the page is told they are about.
 * Nothing of a job is made up: the machine shows what the server says.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { test, expect, type Lattice, worlds } from './lattice';
import type { Page } from '@playwright/test';
import { PLACES } from '../../src/utils/worker-stations';
import { encodeLocalJobId } from '../../src/types/jobs';

const TASKS = ['Place names for the map', 'Draw the walking routes', 'Check ferry times', 'Verify tide tables', 'Choose the paper', 'Compare the two covers'];
const DOING = ['read', 'make', 'look', 'check', 'make', 'check'];
/** Six people's jobs and the coordinator's, as on a busy day. */
const BUSY: [who: number, label: string, done?: number, total?: number, stage?: string][] = [
  [1, 'Check place names', 32, 48], [1, 'Match old spellings', 19, 51], [1, 'Look up local names', undefined, undefined, 'Reading the harbour register'],
  [2, 'Trace the cliff path', 14, 21], [2, 'Check the detour past the harbour at high tide', 4, 18], [2, 'Match footpath signs', 71, 83],
  [3, 'Read ferry timetables', undefined, undefined, 'Checking Sunday sailings'], [3, 'Compare summer routes', 4, 12], [4, 'Check low water times', 51, 80],
  [5, 'Compare paper weights', 3, 8], [5, 'Check the fold marks', 11, 24], [5, 'Check print margins', 29, 32], [5, 'Test a waterproof copy', undefined, undefined, 'Checking the ink'],
  [6, 'Render the covers', 8, 24], [6, 'Proof the small print', 12, 60], [0, 'Assemble the map sheets', 45, 84], [0, 'Check the print layout', 2, 8],
  [1, 'Compare two editions', 5, 12], [1, 'Find duplicate labels', 88, 128], [1, 'Check names along the old railway', 9, 22],
];

async function prepare(page: Page, lattice: Lattice, world: string, folder: string, crew = 2, doing: (string | null)[] = DOING) {
  fs.mkdirSync(folder, { recursive: true });
  const create = async (data: object): Promise<string> => (await lattice.call<{ conversationId: string }>('/api/conv/create', { archived: true, provider: 'claude', workingDirectory: folder, ...data })).conversationId;
  const id = await create({ coordinator: true, message: 'Could you check the map before we print it?' });
  await lattice.call(`/api/test/describe/${id}`, { name: 'Coast path pocket map' });
  const cast = [id];
  for (const task of TASKS.slice(0, crew)) cast.push(await create({ pickedUpFrom: id, task, message: task }));
  await lattice.call(`/api/test/act/${id}`, { say: 'I’ll check the place names and paths.', end: true });
  // In the page rather than with page.route, which WebKit passes by once the push worker controls the page.
  await page.addInitScript(({ id, world, cast, places, doing }) => {
    localStorage.setItem(`lattice.scene.${id}`, JSON.stringify(world));
    const fetched = window.fetch.bind(window);
    window.fetch = async (...asked) => {
      const answer = await fetched(...asked), [what] = asked, url = typeof what === 'string' ? what : what instanceof URL ? what.href : what.url;
      if (!answer.ok || !new RegExp(`/api/conv/${id}/workers(\\?|$)`).test(url)) return answer;
      const data = await answer.json() as { workers: { worker: string; archived?: boolean; station?: object }[]; place?: object };
      for (const worker of data.workers) {
        const at = cast.indexOf(worker.worker) - 1;
        if (worker.archived !== true) throw new Error('A session in this check was not archived');
        Object.assign(worker, { archived: false, station: { look: places[at], place: places[at], doing: doing[at] } });
      }
      return new Response(JSON.stringify({ ...data, place: { country: 'maple', dweller: 'fox', crew: 0 } }), { status: answer.status, headers: { 'Content-Type': 'application/json' } });
    };
  }, { id, world, cast, places: PLACES, doing });
  const machine = page.locator('[data-machine]');
  return {
    id, cast, machine, since: page.locator('.since-open'), card: page.locator('.scene-card'), rows: page.getByTestId('scene-job'), owners: page.locator('.press-owner'),
    open: async () => {
      await page.goto(`/c/${id}`);
      await expect(page.locator(`[data-world="${world}"] .scene-spot[data-place]`)).toHaveCount(crew + 1);
    },
    job: (who: number, label: string) => {
      const base = `/api/conv/${cast[who]}/jobs`;
      return {
        key: encodeLocalJobId(cast[who], label),
        start: (total?: number) => lattice.call(base, { label, total, managed: true }),
        update: (changes: object) => lattice.call(`${base}/update`, { label, ...changes }),
        finish: (done?: number, exitCode = 0) => lattice.call(`${base}/finish`, { label, exitCode, done }),
      };
    },
  };
}
const look = (page: Page, state: 'visible' | 'hidden'): Promise<void> => page.evaluate((to) => {
  Object.defineProperty(document, 'visibilityState', { value: to, configurable: true });
  Object.defineProperty(document, 'hidden', { value: to === 'hidden', configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
}, state);

for (const world of worlds) test.describe(world, () => {
  test('a job run by `lattice run` is started by hand, goes on by itself and comes back', async ({ page, lattice }, info) => {
    test.setTimeout(60_000);
    // Somebody with nothing in particular to do has nowhere else to have gone when the job comes.
    const { cast, machine, open } = await prepare(page, lattice, world, info.outputDir, 2, [null, 'make']), owner = page.locator('.scene-spot[data-who="1"]');
    await open();
    await expect(machine).toHaveCount(0);
    const { hostname, port } = new URL(lattice.url), step = (json: string): string => `echo '${json}' >> "$LATTICE_JOB_EVENTS"`;
    // It moves on once its owner is back at work.
    const go = info.outputPath('go');
    const run = spawn(process.execPath, ['--import', 'tsx', 'src/cli.ts', 'run', '--session', cast[1], 'Check place names', '--total', '48', '--', 'sh', '-c',
      `${step('{"done":14}')}; while [ ! -f '${go}' ]; do sleep .2; done; ${step('{"done":36}')}; while [ ! -f '${go}2' ]; do sleep .2; done; ${step('{"done":48}')}; sleep .5`],
    { env: { ...process.env, LATTICE_SERVER_HOST: hostname, LATTICE_SERVER_PORT: port, LATTICE_CONFIG_DIR: info.outputDir }, stdio: 'inherit' });
    await expect(owner).toHaveAttribute('data-walking', 'true', { timeout: 15_000 });
    await expect(machine).toHaveAttribute('data-owner', '1');
    const lever = async (): Promise<number> => {
      const [person, at] = [await owner.boundingBox(), await machine.boundingBox()];
      return person && at ? Math.hypot(person.x + person.width / 2 - at.x - at.width / 2, person.y + person.height - at.y - at.height) / at.width : Infinity;
    };
    await expect.poll(lever, { intervals: [50], timeout: 15_000 }).toBeLessThan(1);
    await page.waitForTimeout(700);
    await page.screenshot({ path: info.outputPath('1-lever.png') });
    await expect(owner).not.toHaveAttribute('data-walking', /./, { timeout: 15_000 });
    fs.writeFileSync(go, '');
    await expect(machine).toHaveAttribute('data-share', '0.75', { timeout: 10_000 });
    await page.screenshot({ path: info.outputPath('2-by-itself.png') });
    fs.writeFileSync(`${go}2`, '');
    await expect(machine).toHaveAttribute('data-result', 'done', { timeout: 10_000 });
    for (const [i, wait] of [900, 900, 1000].entries()) { await page.waitForTimeout(wait); await page.screenshot({ path: info.outputPath(`3-coming-back-${i}.png`) }); }
    await expect(machine).toHaveCount(0);
    expect(await new Promise((ended) => { if (run.exitCode === null) run.once('exit', ended); else ended(run.exitCode); })).toBe(0);
  });

  test('says how far along only when it is known, why it waits and how it ended, and starts from there after a reload', async ({ page, lattice }, info) => {
    test.setTimeout(60_000);
    const { id, machine, since, card, rows, owners, job, open } = await prepare(page, lattice, world, info.outputDir);
    const names = job(1, 'Check place names'), archive = job(1, 'Look up local names'), row = rows.first();
    await names.start(48);
    await names.update({ done: 32 });
    await open();
    await expect(machine).toHaveAttribute('data-share', String(32 / 48));
    await expect(page.locator('.since-jobs')).toContainText('66%');
    const seen = (): Promise<string | null> => page.evaluate((key) => localStorage.getItem(key), `lattice.since.seen.${id}`), before = await seen();
    await machine.click();
    await expect(owners).toContainText(TASKS[0]);
    await expect(row).toContainText('32 of 48');
    await page.screenshot({ path: info.outputPath('1-known.png') });
    await names.finish(48);
    await expect(machine).toHaveAttribute('data-result', 'done');
    // An open card stays with how it ended.
    await page.waitForTimeout(5000);
    await expect(row).toHaveAttribute('data-job-state', 'completed');
    await expect(owners).toContainText('Finished');
    await page.screenshot({ path: info.outputPath('2-finished.png') });
    await machine.click();
    await expect(card).toHaveCount(0);
    await expect(since).toHaveCSS('opacity', '1');
    expect(await seen()).toBe(before);

    await archive.start();
    await archive.update({ stage: 'Reading the harbour register' });
    await expect(machine).toHaveAttribute('data-count', '1');
    await expect(machine).toHaveAttribute('data-moving', 'true');
    await expect(machine).not.toHaveAttribute('data-share');
    await machine.click();
    await expect(row).toContainText('Reading the harbour register');
    await expect(row.getByTestId('job-count')).toHaveCount(0);
    await page.screenshot({ path: info.outputPath('3-unknown.png') });
    await archive.update({ waiting: 'the port archive' });
    await expect(machine).toHaveAttribute('data-moving', 'false');
    await expect(row).toContainText('Waiting for the port archive');
    await page.screenshot({ path: info.outputPath('4-waiting.png') });

    // With the push worker in control, as on every visit but the first.
    await page.waitForFunction(() => navigator.serviceWorker.ready);
    await open();
    expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
    await expect(machine).toHaveAttribute('data-count', '1');
    await expect(machine).toHaveAttribute('data-moving', 'false');
    await expect(page.locator('.scene-spot[data-walking]')).toHaveCount(0);
    await machine.click();
    await archive.finish(undefined, 1);
    await expect(machine).toHaveAttribute('data-result', 'stopped');
    await expect(row).toHaveAttribute('data-job-state', 'failed');
    await expect(owners).toContainText('Failed');
    await page.screenshot({ path: info.outputPath('5-failed.png') });
    await open();
    await page.waitForTimeout(1500);
    await expect(machine).toHaveCount(0);
    await expect(card).toHaveCount(0);
  });

  test('says nothing on coming back of a job that ended while the page was hidden', async ({ page, lattice }, info) => {
    const { machine, job, open } = await prepare(page, lattice, world, info.outputDir), names = job(1, 'Check place names');
    await names.start(48);
    await open();
    await expect(machine).toHaveAttribute('data-count', '1');
    // The page hears of the end only once it is looked at again, like a phone that was asleep.
    let hear = (): void => {};
    const held = new Promise<void>((resolve) => { hear = resolve; });
    await look(page, 'hidden');
    await page.exposeFunction('heldUp', () => held);
    await page.evaluate(() => {
      const fetched = window.fetch;
      window.fetch = async (...asked) => { if (typeof asked[0] === 'string' && asked[0].endsWith('/jobs')) await (window as unknown as { heldUp: () => Promise<void> }).heldUp(); return fetched(...asked); };
    });
    await names.finish(48);
    await page.waitForTimeout(500);
    await look(page, 'visible');
    await page.waitForTimeout(500);
    await expect(machine).toHaveAttribute('data-count', '1');
    await page.evaluate(() => {
      const seen: string[] = [];
      Object.assign(window, { seen });
      new MutationObserver(() => { const now = document.querySelector<HTMLElement>('[data-machine]')?.dataset.result; if (now) seen.push(now); }).observe(document.body, { subtree: true, childList: true, attributes: true });
    });
    hear();
    await expect(machine).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual([]);
  });

  test('its card stays put while it is pointed at, with the picture panned', async ({ page, lattice }, info) => {
    test.skip(page.viewportSize()!.width < 480, 'nothing to point with on a phone');
    const { machine, card, rows, job, open } = await prepare(page, lattice, world, info.outputDir), names = job(1, 'Check place names');
    await names.start(48);
    await open();
    await expect(page.locator('.scene-spot[data-walking]')).toHaveCount(0);
    const view = page.locator('.scene-view');
    await view.evaluate((it) => { it.scrollLeft = 120; });
    await expect.poll(() => view.evaluate((it) => it.scrollLeft)).toBeGreaterThan(20);
    await machine.hover();
    await expect(card).toBeVisible();
    // Where it is on every frame, by its left edge and the bottom one, over the machine: it grows upwards.
    await page.evaluate(() => {
      const seen = new Set<string>(), look = (): void => {
        const at = document.querySelector('.scene-card')?.getBoundingClientRect();
        seen.add(at ? `${Math.round(at.left)},${Math.round(at.bottom)}` : 'gone');
        requestAnimationFrame(look);
      };
      Object.assign(window, { stood: seen });
      look();
    });
    for (const done of [4, 9, 15]) {
      await names.update({ done });
      await expect(rows).toContainText(`${done} of 48`);
    }
    await page.screenshot({ path: info.outputPath('pointed-at.png') });
    expect(await page.evaluate(() => [...(window as unknown as { stood: Set<string> }).stood])).toHaveLength(1);
    await machine.click();
    await rows.click();
    await expect(page).toHaveURL((url) => url.pathname === '/running' && url.searchParams.get('job') === names.key);
  });

  test('twenty jobs are counted, and found by whose they are', async ({ page, lattice }, info) => {
    test.setTimeout(60_000);
    const { id, machine, since, card, rows, owners, job, open } = await prepare(page, lattice, world, info.outputDir, 6);
    for (const [who, label, done, total, stage] of BUSY) {
      await job(who, label).start(total);
      await job(who, label).update({ done, stage });
    }
    await open();
    for (const again of [false, true]) {
      if (again) await open();
      await expect(machine).toHaveAttribute('data-count', '20');
      await expect(machine).not.toHaveAttribute('data-share');
      await expect(machine).not.toHaveAttribute('data-owner');
      await expect(page.locator('.scene-spot[data-walking]')).toHaveCount(0);
    }
    await page.waitForTimeout(1000);
    await page.screenshot({ path: info.outputPath('1-busy.png') });
    await lattice.call('/api/test/inject-message', { sessionId: id, role: 'worker', content: 'The cliff steps are closed this week.' });
    await expect(since.locator('b')).toHaveText('2 new');
    await machine.click();
    await expect(owners).toHaveCount(7);
    await page.screenshot({ path: info.outputPath('2-owners.png') });
    await owners.filter({ hasText: TASKS[0] }).click();
    await expect(rows).toHaveCount(6);
    await page.screenshot({ path: info.outputPath('3-one.png') });
    await page.getByTestId('press-back').click();
    await expect(owners).toHaveCount(7);
    await machine.click();
    await expect(card).toHaveCount(0);
    await expect(since.locator('b')).toHaveText('2 new');
    // The list of them all is where it was: with Since your message, or in the panel where there is room for one.
    if (page.viewportSize()!.width < 480) {
      await page.locator('.since-jobs').click();
      // Folded to a line on a phone, so that what is new has the room.
      await page.getByRole('button', { name: /^Working now/ }).click();
      await expect(page.getByTestId('since-job')).toHaveCount(20);
      await page.getByRole('button', { name: 'Back to the scene' }).click();
    } else await expect(page.getByTestId('panel-job').filter({ visible: true })).toHaveCount(20);
    await machine.click();
    await owners.filter({ hasText: TASKS[0] }).click();
    await rows.filter({ hasText: 'Check place names' }).click();
    await expect(page).toHaveURL((url) => url.pathname === '/running' && url.searchParams.get('job') === job(1, 'Check place names').key);
    await expect(page.getByRole('heading', { name: 'Check place names', exact: true })).toBeVisible();
  });
});
