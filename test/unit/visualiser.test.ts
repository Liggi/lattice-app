import { describe, expect, it } from 'vitest';
import type { SessionEvent } from '@liggi/agent-ui-harness/protocol';
import { commandKinds, followSession, type Fact } from '../../src/web/chat/components/Visualiser/facts';
import { sharedImageUrl } from '../../src/web/chat/components/Visualiser/shared-image';

describe('followSession', () => {
  let seq = 0;
  const event = (type: string, data: unknown): SessionEvent => ({ seq: ++seq, type, data, timestamp: seq * 1000 }) as SessionEvent;
  const pictures = (facts: Fact[]): string[] => facts.flatMap((fact) => (fact.k === 'picture' ? [fact.picture.src] : []));
  const follow = () => followSession({ sessionId: 'conv-a', who: 'conv-a', main: true, imageUrl: sharedImageUrl });

  it('takes a picture from the session\'s own events and from nowhere else', () => {
    const image = (url: string) => ({ type: 'image', source: { type: 'url', url } });
    const facts = follow()([
      event('content', { blocks: [{ type: 'tool_use', id: 't1', name: 'Read', input: { file_path: '/tmp/a.png' } }] }),
      event('result', { blocks: [{ type: 'tool_result', tool_use_id: 't1', content: [
        image('/api/harness/conv-a/events/2/images/0'), image('/api/harness/conv-b/events/2/images/0'), image('https://example.com/a.png'),
      ] }] }),
    ]);
    expect(pictures(facts)).toEqual(['/api/harness/conv-a/events/2/images/0']);
  });

  it('shows what a reply shared through the image route only', () => {
    const read = follow();
    const text = 'Done. ![Map](/tmp/map.png) ![Away](//example.com/a.png) ![Route](/api/other/a.png) and /tmp/named-only.png';
    const facts = read([event('content', { blocks: [{ type: 'text', text }] }), event('turn:end', {})]);
    expect(pictures(facts)).toEqual([`/api/images?path=${encodeURIComponent('/tmp/map.png')}&v=h-${seq}`]);
    expect(facts.some((fact) => fact.k === 'replied')).toBe(true);
  });

  it('sees a subagent stop, also after it was sent another message', () => {
    const agent = (id: string, name: string) => event('content', { blocks: [{ type: 'tool_use', id, name, input: {} }] });
    const step = () => event('content', { parentToolUseId: 'call-1', blocks: [{ type: 'text', text: 'Looking' }] });
    const task = (toolUseId: string) => event('task:started', { taskId: 'task-1', toolUseId });
    const returned = (id: string) => event('result', { blocks: [{ type: 'tool_result', tool_use_id: id, content: 'started' }] });
    const ended = () => event('task:notification', { taskId: 'task-1' });
    const again = () => [agent('call-2', 'SendMessage'), task('call-2'), returned('call-2'), step(), ended()];
    const turns = (events: SessionEvent[]): boolean[] => follow()(events).flatMap((fact) => (fact.k === 'turn' && fact.who === 'conv-a/call-1' ? [fact.open] : []));
    expect(turns([agent('call-1', 'Agent'), task('call-1'), returned('call-1'), step(), ended(), ...again()])).toEqual([true, false, true, false]);
    // History that starts after the first message.
    expect(turns(again())).toEqual([true, false]);
  });

  it('reads each event once', () => {
    const read = follow();
    const first = event('content', { blocks: [{ type: 'tool_use', id: 't2', name: 'Bash', input: { command: 'ls' } }] });
    expect(read([first])).toHaveLength(2);
    expect(read([first])).toEqual([]);
  });
});

describe('commandKinds', () => {
  it('judges a command by the programs it runs', () => {
    expect(commandKinds('rg -n visual src')).toEqual(['search']);
    expect(commandKinds('cat notes.md')).toEqual(['look']);
    expect(commandKinds('sed -i s/a/b/ page.html && npx playwright test')).toEqual(['make', 'check']);
    expect(commandKinds('./deploy')).toEqual(['run']);
  });

  it.each([
    ['cat test/README.md', 'look'],
    ['rg TODO test/', 'search'],
    ["rg -n 'pnpm test|playwright' src", 'search'],
    ['git diff -- test/unit/check.test.ts | head -40', 'look'],
    ['[ -f a.md ] && test -d docs && cat a.md', 'look'],
    ['git checkout main', 'run'],
    ['git commit -m "$(cat <<\'E\'\nfix the test (it didn\'t check)\nE\n)"', 'run'],
    ['pnpm add -D vitest', 'run'],
    ['# pnpm test\nls', 'look'],
    ["cat > notes.md <<'E'\nRun `pnpm test`, then lattice session send conv-1.\nE", 'make'],
    ["python3 - <<'E'\np='test/a.py'; s=open(p).read()\nopen(p,'w').write(s.replace('test','check'))\nE", 'make'],
    ["/bin/zsh -lc \"sed -n '1,80p' test/browser/lattice.ts\"", 'look'],
  ])('does not take a word in %j for a check', (command, kind) => {
    expect(commandKinds(command)).toEqual([kind]);
  });

  it.each([
    'pnpm test:unit test/unit/a.test.ts 2>&1 | tail -20',
    'cd app && CI=1 timeout -k 5 60 pnpm -C web exec vitest run',
    "/bin/zsh -lc 'npx tsc --noEmit && echo \"types are fine\"'",
    'L=/opt/bin/lattice; "$L" run --session conv-1 "Unit tests" -- pnpm test',
    'uv run --with pillow python3 -B tools/test_build.py',
    'python3 -m pytest -q',
    'node scripts/check-ui.mjs',
    'gh pr checks 12',
    'if ! pnpm lint; then cat lint.log; fi',
    "node - <<'E'\nimport { chromium } from 'playwright';\nE",
  ])('takes %j for a check', (command) => {
    expect(commandKinds(command)).toEqual(['check']);
  });

  it('sees a change and then a check of it, also in what it wrote a moment before', () => {
    expect(commandKinds("cat > a.test.ts <<'E'\nit('works');\nE\npnpm vitest run a.test.ts")).toEqual(['make', 'check']);
    expect(commandKinds("cat > /tmp/all.sh <<'E'\npnpm lint\nE\nbash /tmp/all.sh")).toEqual(['make', 'check']);
    expect(commandKinds('rg -l old src | xargs sed -i "" s/old/new/ && pnpm typecheck')).toEqual(['make', 'check']);
  });
});
