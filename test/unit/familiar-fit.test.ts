import { describe, expect, it } from 'vitest';
import { bearingOn, weighFrom, whoSuits, workOf, type Familiar, type Learned } from '../../src/utils/familiar-fit.js';

/** What a small team's last few pieces of work were, so that "phone" and "screen" are common words here. */
const weigh = weighFrom(`Fix the clipped bubble on the phone layout after choosing an answer
Add a colour setting to the notification panel
Make the session list scroll smoothly on the phone
Write a script that exports the weekly report to CSV
Investigate why the server restarts at night
Add dark mode to the settings screen
Review the pull request for the billing export
Build a small dashboard showing daily job counts
Check the search results order on the phone
Redesign the empty state of the inbox panel
Move the settings panel onto its own page
Improve the layout of the project page on the phone
Measure how long the search index takes to build
Investigate slow queries on the sessions table`.split('\n'));

let at = 0;
const knows = (id: string, text: string, rest: Partial<Learned> = {}): Learned => ({ id, text, updatedAt: ++at, ...rest });
const designer: Familiar = { characterId: 'designer', items: [
  knows('strips', 'Interface design: narrow strips with one line each, not cards', { reference: '/atlas/docs/design-principles.md' }),
  knows('empty', 'The inbox empty state Sam approved: one drawing, one sentence, no button')] };
const investigator: Familiar = { characterId: 'investigator', items: [
  knows('memory', 'The nightly server restart is not the memory limit: the process sits at 400MB when it dies'),
  knows('socket', 'launchd restarts the daemon whenever its socket file is removed')] };
const checker: Familiar = { characterId: 'checker', items: [
  knows('open-it', 'Open the finished screen in the running app at phone width before handing it over', { because: 'Sam found a clipped button twice' })] };
const everybody = [designer, investigator, checker];
const comes = (task: string | null, brief = task ?? '', people = everybody): string | null => whoSuits(people, workOf(task, brief), weigh)?.characterId ?? null;

describe('whoSuits', () => {
  it.each([
    ['The server restarted again last night around 3. Find out why.', 'investigator'],
    ['Work out why the daemon keeps dying and its socket disappears', 'investigator'],
    ['Redesign the inbox: it is too busy. Draw two options.', 'designer'],
    ['Update docs/design-principles.md with the new spacing rule', 'designer'],
    ['Fix the button that is clipped on the phone in the settings screen', 'checker'],
  ])('brings back whoever has done work like it: %s', (task, who) => { expect(comes(task)).toBe(who); });

  it.each(['Rename the old photos by date', 'Add a Korean translation of the about page', 'Upgrade the server to Node 24', 'Slow query on the sessions table: add an index'])(
    'has somebody new come for work nobody has done: %s', (task) => { expect(comes(task)).toBeNull(); });

  it('goes by what a long brief is for, and not by what it mentions', () => {
    const brief = 'Customers on the annual plan are charged twice when they change plan. The backup job restarts the queue process, so avoid that hour. Check the finished flow in the running app before you hand it over, on the phone. The settings screen shows the plan.';
    expect(comes('Stop annual customers being charged twice', brief)).toBeNull();
    expect(comes(null, brief)).toBeNull();
    // Nor is it worth putting in front of somebody who is there already.
    expect(bearingOn(checker.items, workOf('Stop annual customers being charged twice', brief), weigh).map(({ item }) => item.id)).toEqual([]);
  });

  it('goes by the kind of work something was learned in, which its own words may not say', () => {
    const wanted = { ...knows('times', 'They asked for the sailing times to be the biggest type, there and on any later poster'), on: 'Design the morning sailings poster' };
    const designs: Familiar[] = [{ characterId: 'posters', items: [wanted] }];
    expect(comes('Design the lost property poster', undefined, designs)).toBe('posters');
    expect(comes('Fix the poster queue’s restart script', undefined, designs)).toBeNull();
  });

  it('doesn’t count how much somebody has', () => {
    const many: Familiar = { characterId: 'many', items: Array.from({ length: 60 }, (_, i) => knows(`n${i}`, `Server note ${i}: the restart script logs line ${i}`)) };
    expect(comes('The server keeps restarting at night. Is it the memory limit?', undefined, [many, investigator])).toBe('investigator');
  });

  it('has whoever was here last come when two suit it equally, and passes over somebody who is away', () => {
    const [earlier, later] = ['earlier', 'later'].map((characterId): Familiar => ({ characterId, items: [knows(characterId, 'The ferry timetable is read from the harbour office feed')] }));
    const task = 'The ferry timetable is wrong on Sundays';
    expect(comes(task, task, [earlier, later])).toBe('later');
    expect(comes(task, task, [later, earlier])).toBe('later');
    expect(comes(task, task, [earlier, { ...later, away: true }])).toBe('earlier');
    expect(comes(task, task, [{ ...earlier, away: true }, { ...later, away: true }])).toBeNull();
  });
});
