import { describe, expect, it } from 'vitest';
import { chancesIn, type Team } from '../../src/services/sessions/ways-of-leading.js';

/** What each chance came to, in order, as `trait` or `no trait`, and what it was about. */
describe('what somebody who leads did with each chance', () => {
  let n = 0;
  const event = (type: string, data: unknown) => ({ type: type as never, data: data as never, seq: ++n });
  const start = (worker: string, thread?: number, more = {}) => event('worker:started', { worker, task: 'Boats', thread, ...more });
  const again = (worker: string, thread?: number, task = 'Gulls') => event('worker:reassigned', { worker, task, previousTask: 'Boats', thread });
  const wrote = (worker: string, text = 'Go on') => event('worker:answered', { worker, text });
  const reported = (worker: string) => event('worker:reported', { worker, text: '…' });
  const reaches = (...items: [string, string][]) => event('input:sent', { text: `[From the server: 2 unread items, oldest first.]\n[End of server note]\n${items.map(([worker, text]) => `[Report from worker ${worker} · done]\n${text}`).join('\n\n')}` });
  const runs = (command: string, more = {}) => event('content', { blocks: [{ type: 'tool_use', name: 'Bash', input: { command } }], ...more });
  const reads = (file_path: string) => event('content', { blocks: [{ type: 'tool_use', name: 'Read', input: { file_path } }] });
  const said = (events: ReturnType<typeof event>[], trait: string, team: Team = new Map()) => chancesIn(events, team).filter((each) => each.trait === trait).map(({ did, about }) => `${did ? 'yes' : 'no'} ${about}`);
  const A = 'conv-a', B = 'conv-b';

  it.each<[string, ReturnType<typeof event>[], string[]]>([
    ['a picture it named', [reads('/tmp/shots/dock.png')], ['yes #1']],
    ['a file it named, inside a shell', [runs(`/bin/zsh -lc "sed -n '1,40p' src/dock.ts"`)], ['yes #1']],
    ['a commit it named', [runs('git show a1b2c3d4 --stat')], ['yes #1']],
    ['a commit it named, in a range', [runs('git -C /x diff main..a1b2c3d4')], ['yes #1']],
    ['something else', [reads('/x/other.ts'), runs('git diff')], ['no #1']],
    ['a commit only put somewhere', [runs('git cherry-pick a1b2c3d4'), runs('git merge a1b2c3d4')], ['no #1']],
    ['a file only written about', [runs('echo "see dock.ts"'), runs('lattice session note conv-me --evidence dock.ts')], ['no #1']],
    ['a file changed and not read', [runs("sed -i '' s/a/b/ src/dock.ts")], ['no #1']],
    ['a file a helper of theirs opened', [event('content', { parentToolUseId: 't', blocks: [{ type: 'tool_use', name: 'Read', input: { file_path: 'dock.ts' } }] })], ['no #1']],
  ])('opens what a report named: %s', (_, after, expected) => {
    expect(said([start(A, 1), reported(A), reaches([A, 'Built in src/dock.ts at a1b2c3d4, see /tmp/shots/dock.png']), ...after], 'discerning')).toEqual(expected);
  });

  it('is told of each report apart, and not of one that names nothing', () => {
    expect(said([start(A, 1), start(B, 2), reported(A), reported(B), reaches([A, 'In dock.ts'], [B, 'In gull.ts']), reads('/x/gull.ts')], 'discerning')).toEqual(['no #1', 'yes #2']);
    expect(said([start(A, 1), reported(A), reaches([A, 'All 20261226 boats float, e.g. the red one.']), reads('/x/gull.ts')], 'discerning')).toEqual([]);
  });

  it('names another of the workers, when there is another', () => {
    expect(said([start(A, 1), wrote(A, `Ask ${B}`), start(B, 2), wrote(A, `Ask ${B}`), wrote(B, `You are ${B}`), wrote(A, 'Ask the other one')], 'connecting')).toEqual(['yes #1', 'no #2', 'no #1']);
  });

  it('gives work to somebody already there, when there is anybody', () => {
    expect(said([start(A, 1), start(B), again(A, 3), again(A, 4, 'Boats'), start('conv-c', 5, { movedFrom: { coordinator: 'conv-x' } })], 'steady')).toEqual([`no ${B}`, 'yes #3']);
  });

  it('goes on from one turn to the next', () => {
    const team: Team = new Map();
    said([start(A, 1), start(B, 2), reported(A)], 'steady', team);
    expect(said([reaches([A, 'In dock.ts']), runs('cat dock.ts'), again(A, 3)], 'discerning', team)).toEqual(['yes #1']);
    expect(said([event('worker:moved', { worker: B }), wrote(A, `Ask ${B}`)], 'connecting', team)).toEqual([]);
  });
});
