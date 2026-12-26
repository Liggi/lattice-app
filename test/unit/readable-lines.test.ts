import { describe, expect, it } from 'vitest';
import { lineText, readable } from '../../src/web/chat/components/Visualiser/Since/readable';

/** 2026-12-25: a project's updates read "Waiting on conv-tides-000001 to finish its browser checks". */
const names = {
  coordinator: 'conv-coord0000001',
  workers: [
    { worker: 'conv-tides-000001', task: 'Check the tide tables' },
    { worker: 'conv-ferry_000002', task: 'Find out why the ferry times differ between the two printed covers' },
    { worker: 'conv-carry0000003', task: 'Carry on from conv-older0000004' },
  ],
  senders: { 'conv-light_0-0001': { name: 'Lighthouse guide', role: 'coordinator' as const } },
};
const read = (text: string): string => readable(text, names);
const line = (text: string): string => lineText({ kind: 'worker', text }, names);

describe('a line in a project’s updates', () => {
  it('calls a session by its whole task or name', () => {
    expect(read('Waiting on conv-tides-000001 to finish its browser checks')).toBe('Waiting on “Check the tide tables” to finish its browser checks');
    expect(read('Waiting on the browser hand-off from conv-ferry_000002')).toBe('Waiting on the browser hand-off from “Find out why the ferry times differ between the two printed covers”');
    expect(read('Waiting on conv-light_0-0001’s review')).toBe('Waiting on “Lighthouse guide”’s review');
    expect(read('conv-tides and conv-coord0000001 agree')).toBe('“Check the tide tables” and the coordinator agree');
  });

  it('says only that it is another session when nothing names it', () => {
    expect(read('Waiting on conv-stranger0005 and conv-stranger0006')).toBe('Waiting on another session and another session');
    expect(read('conv-stranger0005 finished')).toBe('Another session finished');
    expect(read('Waiting on the worker conv-stranger0005 to finish')).toBe('Waiting on the worker to finish');
    expect(read('Waiting on conv-carry0000003')).toBe('Waiting on another worker');
  });

  it('lets words that already name the session stand', () => {
    expect(read('Waiting on the tides worker (conv-tides-000001) to finish')).toBe('Waiting on the tides worker to finish');
    expect(read('Tables done (conv-tides-000001)')).toBe('Tables done (“Check the tide tables”)');
  });

  it('leaves everything else as written', () => {
    for (const text of ['Raw conv- ids removed', 'The conv-prefix is kept', 'Saved /tmp/conv-tides-000001/shot.png', 'tides- is not an id here']) expect(read(text)).toBe(text);
  });
});

/** "Committed locally as 0ab12cd3, not yet active": the outcome matters, the code does not. */
describe('commits in a project’s updates', () => {
  it.each([
    ['The readable-name fix is committed locally as 0ab12cd3, not yet active', 'The readable-name fix is committed locally, not yet active'],
    ['Browser check passes on 1bc23de4 in Harbour', 'Browser check passes in Harbour'],
    ['The change is live, released as 2cd34ef inside main at 3de45fa', 'The change is live, released inside main'],
    ['Both late fixes are in the release branch at 4ef56ab7', 'Both late fixes are in the release branch'],
    ['Map unchanged so far, still at 5fa67bc', 'Map unchanged so far'],
    ['PR #12 is green on head 6ab78cd9e, not merged', 'PR #12 is green, not merged'],
    ['Merged to main as 7012345; restart pending', 'Merged to main; restart pending'],
    ['Skill loading fixed in local commit 8bc90de', 'Skill loading fixed'],
    ['CI passed on the latest commit, 9cd01ef2a', 'CI passed on the latest commit'],
  ])('leaves the outcome, and whether it is live: %s', (text, said) => { expect(line(text)).toBe(said); });

  it.each([
    ['Waiting on CI for 0ab12cd3e', 'Waiting on CI for the commit'],
    ['Restart onto 0ab12cd pending', 'Restart onto the commit pending'],
    ['Tidy-up pending release of commit 0ab12cd3', 'Tidy-up pending release of the commit'],
    ['Production is still on 0ab12cd', 'Production is still on the commit'],
    ['Fixes 0ab12cd and 1bc23de pushed', 'Fixes pushed'],
    ['Merged 0ab12cd, waiting on CI', 'Merged the commit, waiting on CI'],
    ['0ab12cd is ready to deploy', 'The commit is ready to deploy'],
    ['conv-tides-000001 merged 0ab12cd', '“Check the tide tables” merged the commit'],
  ])('says it is a commit where the sentence needs one: %s', (text, said) => { expect(line(text)).toBe(said); });

  it.each([
    'Build 0ab12cd3 is deployed but not live',
    'Waiting on dataset 1bc23de4 and training run 2cd34ef5 before the deploy',
    'Merged PR #1234567 and thread 41234',
    'Leader 134218161 checked; 1200000 rows pushed',
    'Statement A351723 is live',
    'Saved to answers/0ab12cd3ef.md and pushed',
    'Deployed as map-tools:0ab12cd3e',
    'The colour #0ab12cd is live',
  ])('keeps other numbers and ids: %s', (text) => { expect(line(text)).toBe(text); });

  it('leaves the user’s own words alone', () => {
    const text = 'You wrote “is 0ab12cd live, and conv-tides-000001?”';
    for (const kind of ['you', 'answer', 'closed'] as const) expect(lineText({ kind, text }, names)).toBe(text);
  });
});
