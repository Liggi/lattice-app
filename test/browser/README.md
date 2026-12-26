# Browser checks

`pnpm check:browser <file>` builds the client as it is now, starts a private
Lattice for it, runs the checks in the file and stops the server. The file can
be anywhere, `/tmp` included. No live data or real agents are involved.

```ts
import { test, expect, worlds } from '<checkout>/test/browser/lattice';

for (const world of worlds) test(`${world}: a worker who is put away leaves the picture`, async ({ lattice, project, openProject }) => {
  const page = await openProject(project, { world });
  const [worker] = project.workers;
  await project.act(worker, { say: 'Done.', end: true });
  await lattice.call(`/api/sessions/${worker}/history/archive`);
  await project.act(project.coordinator, { say: 'Thanks.', end: true });
  await expect(page.locator('.scene-spot[data-place]')).toHaveCount(2);
});
```

While you work, run it plain: Chromium, desktop, harbour. Pick others with
`--webkit`, `--phone` and `--world moon`, and one test with `-g "leaves"`. On the
final commit, run it once with `--all`, which covers both browsers, both sizes
and both scenes. `--help` lists the options.

- **Small tests run at the same time; steps in one long test don't.** Every test
  gets its own project, so split a script where the next part doesn't need the last.
- **Wait for what should happen**, with `expect(locator)` or `expect.poll`. A fixed
  wait is right only when the check is that nothing happens.
- **Shorten the wait for a walk.** Workers go to another place only after 90 seconds
  of new work. `test.use({ walksAfter: 3000 })` makes that 3 seconds.
- **Failures print as they come**, with a screenshot. `-x` stops at the first.
- **Open a second page in a context of its own**, with `browser.newContext(contextOptions)`.
  Pages in one context share six connections to the server, and each open
  conversation keeps some of them.
- **Use `--alone` to measure** speed or frame rates. Tests that share the Mac slow
  each other down and spoil the numbers.
- **Save pictures** with `page.screenshot({ path: testInfo.outputPath('name.png') })`.
  The folder is printed at the end.
- `--dist <folder>` checks a build you already have, to compare before and after.

`lattice.ts` has the made-up project and what its agents can do. If a check needs
something it lacks, add it there, or to the server in `test/behavioral/server.ts`,
rather than copying either.
