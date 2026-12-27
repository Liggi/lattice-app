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

`--all` takes minutes, so don't wait for it. Add `--session <your conv id>`: it runs
as a job in Lattice and returns at once, and you get a message with the result.
Carry on, or end your turn, until then.

## Sharing the Mac

Every checkout's tests take turns from one set, since they share the Mac with each
other and with the Lattice people are using. `turns.ts` has the rules.

- **A run of one file in one view goes first.** It waits for a test to end, never for
  a suite. So while you work, check the part you changed.
- **`--all`, or a whole folder, runs behind those.** One of its tests can always run.
- **How many run at once depends on the Mac**, up to seven or so. When its cores are busy,
  with tests or anything else, it goes down to four focused tests and one of a suite. A
  busy Mac makes a check slower; it never leaves a test out.
- **The same check on the same files runs once.** If another checkout is already
  running it, yours follows that run, prints what it prints and ends as it does. A
  check outside the checkout, or with `--alone`, always runs by itself.
- **Stopping a run gives its turns back.** Stop your own with `lattice jobs stop` or by
  ending the command. Leave other people's: yours will get a turn without that.
- **A test's time starts when it has its turn.** So a timeout is about the test. A fixture
  of your own that calls `startServer` for a whole worker needs `timeout: 0` for the same reason.
- **A script that opens its own browser is outside this**, and so is a checkout from
  before 27 December 2026. Write a check instead, and merge main into the checkout.

## Writing one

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
- **Use `--alone` to measure** speed or frame rates. It runs your tests one at a time;
  other checkouts' tests may still be running, so repeat a number that surprises you.
- **Save pictures** with `page.screenshot({ path: testInfo.outputPath('name.png') })`.
  The folder is printed at the end.
- `--dist <folder>` checks a build you already have, to compare before and after.

`lattice.ts` has the made-up project and what its agents can do. If a check needs
something it lacks, add it there, or to the server in `test/behavioral/server.ts`,
rather than copying either.
