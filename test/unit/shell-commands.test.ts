import { expect, it } from 'vitest';
import { shellCommands } from '../../src/utils/shell-commands';

const words = (source: string): string[][] => shellCommands(source).map((command) => command.words);

it('gives each command that runs, without its quotes', () => {
  expect(words('cd "my app" && FOO=1 rg \'a|b; c\' src | head -5 # then stop')).toEqual([['cd', 'my app'], ['rg', 'a|b; c', 'src'], ['head', '-5']]);
  expect(words('for f in a b; do cat "$f"; done; (ls; pwd)')).toEqual([['cat', '$f'], ['ls'], ['pwd']]);
  expect(words('echo "$(git log -1)" `date`')).toEqual([['git', 'log', '-1'], ['date'], ['echo', '$()', '$()']]);
});

it('looks inside what only passes a command on', () => {
  expect(words(`/bin/zsh -lc "cd a && rg \\"it's\\" b"`)).toEqual([['cd', 'a'], ['rg', "it's", 'b']]);
  expect(words('L=/bin/lattice; $L run --session conv-1 "Tests; all" -- timeout 60 pnpm test')).toEqual([['pnpm', 'test']]);
  expect(words("ssh -p 22 host 'ls; pwd'")).toEqual([['ls'], ['pwd']]);
});

it('keeps the lines of a heredoc as text, and goes on after them', () => {
  expect(shellCommands("cat > a.md <<'E' && ls\nIt's (not) `run`; \"\nE\npwd")).toEqual([
    { words: ['cat'], writes: ['a.md'], input: "It's (not) `run`; \"\n" }, { words: ['ls'], writes: [] }, { words: ['pwd'], writes: [] },
  ]);
  expect(words("git commit -m \"$(cat <<'E'\nDon't stop :)\nE\n)\" && ls")).toEqual([['cat'], ['git', 'commit', '-m', '$()'], ['ls']]);
});

it('gives the files its output goes to, and not where its errors go', () => {
  expect(shellCommands('build >out.js 2>err.log; rg a >> "b c.md" 2>&1; x &> all.log')).toEqual([
    { words: ['build'], writes: ['out.js'] }, { words: ['rg', 'a'], writes: ['b c.md'] }, { words: ['x'], writes: ['all.log'] },
  ]);
});

it('comes to an end on what is cut short', () => {
  for (const source of ['', "echo 'a", 'echo "$(ls', 'cat <<E\nabc', 'a >', '$((1', '${a', 'a\\', '`', ')', '<<<', 'x=(a b']) expect(() => shellCommands(source)).not.toThrow();
});
