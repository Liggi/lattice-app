/**
 * Which kind of work a step, or a line about one, is. The scenes draw it in a
 * bubble and the server gives each worker a place to do it at, so both read it
 * from here.
 */

import { pastOptions, programOf, shellCommands, type ShellCommand } from './shell-commands.js';

/** What the bubble over someone shows. */
export type Activity = 'read' | 'make' | 'check' | 'look' | 'direct' | 'weigh';
export type Kind = 'look' | 'picture' | 'search' | 'web' | 'make' | 'check' | 'plan' | 'brief' | 'ask' | 'run' | 'think' | 'say' | 'wait';

const CHECKERS = new Set('vitest jest mocha pytest unittest playwright tsc vue-tsc eslint ruff mypy pyright shellcheck actionlint screencapture'.split(' '));
/** Run what is named after them: a script of the project's, or a program it has. The options before the name that take a value. */
const RUNNERS = new Map<string, string>(Object.entries({
  pnpm: '-C --dir -F --filter', npm: '--prefix -w', yarn: '--cwd', bun: '--cwd', npx: '-p --package', bunx: '', pnpx: '', uv: '--directory --project', uvx: '--from --with', poetry: '',
}));
const RUN = /^(?:run|exec|dlx|x)$/, RUN_VALUED = '--with --project --directory --python -p --package --extra --group --env-file';
const BUILDERS = /^(?:make|just|cargo|go|swift|xcodebuild|gradlew?|mvn|deno)$/;
const INTERPRETERS = /^(?:node|tsx|ts-node|deno|bun|ruby|perl|python[\d.]*|(?:ba|z|da)?sh)$/;
const LOOKERS = new Set('cat head tail ls jq awk sqlite3 sqlite'.split(' '));
/** A script or a task that is named after a check: `test:unit`, `check-ui.mjs`. */
const CHECK_NAME = /(?:^|[/._:-])(?:tests?|check(?:s|er)?|lint|typecheck|type-check|clippy|vet|playwright|screenshots?)(?=$|[/._:\d-])/i;
const CODE_CHECKS = /\b(?:from|import|require)\b[^\n]*\bplaywright\b|\.screenshot\(|\bhttp_code\b/;
const CODE_MAKES = /(?<!std(?:out|err))\.write(?:_text|_bytes)?\(|\bwriteFile/;
const SOURCE_FILE = /\.(?:[cm]?js|css|html|py|tsx?|json|md)$/;
/** Its name and the folder it is in. Further up is only where the work is kept. */
const shortPath = (path: string): string => path.split('/').slice(-2).join('/');

/** What one command does. `files` are those written before it, by path. */
function kindsOf(command: ShellCommand, files: ReadonlyMap<string, string>): Kind[] {
  const { words, writes, input } = command, name = programOf(command), kinds: Kind[] = [];
  const session = /lattice|^\$/.test(name) ? (words[1] === 'session' ? words[2] ?? '' : '') : '';
  if (/^(?:send|new|consult)$/.test(session)) return ['brief'];
  if (/^(?:note|archive|move-.*)$/.test(session)) return ['plan'];
  if (words[1] === 'ask' && /lattice|^\$/.test(name)) return ['ask'];
  const into = writes.filter((path) => !path.startsWith('/dev/'));
  if (into.some((path) => name === 'cat' || SOURCE_FILE.test(path)) || /^(?:apply_patch|tee|cp|mkdir)$/.test(name) || (/^(?:sed|perl)$/.test(name) && words.some((word) => /^(?:-[a-zA-Z]*i|--in-place)/.test(word)))) kinds.push('make');

  // Text handed on, as in `git commit -m "$(cat <<E …)"`, is nothing they read.
  if (/^(?:echo|printf|test|\[\[?)$/.test(name) || (name === 'cat' && input !== undefined && words.length === 1)) return kinds;
  if (name === 'git') {
    const verb = words[pastOptions(words, 1, '-C -c --git-dir --work-tree')];
    if (verb === 'diff' && words.includes('--check')) kinds.push('check');
    else if (verb === 'grep') kinds.push('search');
    else if (/^(?:log|diff|show|status)$/.test(verb)) kinds.push('look');
  } else if (name === 'gh') kinds.push(words[1] === 'pr' && words[2] === 'checks' ? 'check' : 'web');
  else if (/^(?:curl|wget|yt-dlp)$/.test(name)) kinds.push(words.some((word) => word.includes('http_code')) ? 'check' : 'web');
  else if (/^(?:rg|e?grep|find|fd)$/.test(name)) kinds.push('search');
  else if (LOOKERS.has(name) || (name === 'sed' && words.some((word) => /^-[a-zA-Z]*n/.test(word)))) kinds.push('look');
  else if (CHECKERS.has(name)) { if (words[1] !== 'install') kinds.push('check'); }
  else {
    let at = pastOptions(words, 1, RUNNERS.get(name) ?? '-r --require --import --loader --env-file -W -X');
    // `bun` and `deno` are both: `bun test`, `bun scripts/check.ts`.
    const runs = RUNNERS.has(name), code = INTERPRETERS.test(name);
    if (runs) {
      const named = !RUN.test(words[at] ?? '');
      if (!named) at = pastOptions(words, at + 1, RUN_VALUED);
      // `pnpm add vitest` puts it there and runs nothing.
      if (CHECK_NAME.test(shortPath(words[at] ?? ''))) kinds.push('check');
      else if (at < words.length && (!named || /^(?:npx|bunx|pnpx|uvx)$/.test(name) || CHECKERS.has(words[at]))) kinds.push(...kindsOf({ words: words.slice(at), writes: [], input }, files));
    } else if (BUILDERS.test(name) && words.slice(1).some((word) => /^[a-z]/.test(word) && !word.includes('/') && CHECK_NAME.test(word))) kinds.push('check');
    // A script it wrote a moment ago does what its lines do.
    const lines = /sh$/.test(name) ? files.get(name.endsWith('.sh') ? words[0] : words[at]) : undefined;
    if (lines !== undefined) for (const each of shellCommands(lines)) kinds.push(...kindsOf(each, new Map()));
    else if (code) {
      const flag = words.findIndex((word, i) => i > 0 && i <= at && /^(?:-c|-e|-p|-pe|--eval|--print|-m)$/.test(word));
      if (flag > 0 && words[flag] === '-m') kinds.push(...kindsOf({ words: words.slice(flag + 1), writes: [] }, files));
      else {
        const script = flag > 0 ? words[flag + 1] ?? '' : files.get(words[at]) ?? input ?? '';
        if (CODE_MAKES.test(script)) kinds.push('make');
        if (CODE_CHECKS.test(script)) kinds.push('check');
      }
      if (flag < 0 && !runs && CHECK_NAME.test(shortPath(words[at] ?? ''))) kinds.push('check');
    }
    if ((!runs && CHECK_NAME.test(shortPath(words[0] ?? '')) && name !== words[0]) || words.some((word) => /^--(?:check(?:-only)?|test|screenshot(?:=.*)?)$/.test(word))) kinds.push('check');
  }
  return kinds;
}

/** What a command counts as when it does several things and changes or tests nothing. */
const FIRST: readonly Kind[] = ['brief', 'ask', 'plan'], REST: readonly Kind[] = ['web', 'search', 'look'];

/**
 * What a line of shell is for, judged from the programs it runs and not from
 * the words they are given. One that changes something and then tests it is
 * both, in that order.
 */
export function commandKinds(command: string): Kind[] {
  const kinds = new Set<Kind>(), files = new Map<string, string>();
  for (const each of shellCommands(command)) {
    for (const kind of kindsOf(each, files)) kinds.add(kind);
    if (each.input !== undefined) for (const path of programOf(each) === 'tee' ? each.words.slice(1) : each.writes) files.set(path, each.input);
  }
  const first = FIRST.find((kind) => kinds.has(kind));
  if (first) return [first];
  const done = (['make', 'check'] as const).filter((kind) => kinds.has(kind));
  return done.length > 0 ? done : [REST.find((kind) => kinds.has(kind)) ?? 'run'];
}

const TOOL_KINDS: Record<string, Kind> = {
  Read: 'look', LS: 'look', Skill: 'look', Grep: 'search', Glob: 'search', ToolSearch: 'search', WebSearch: 'web', WebFetch: 'web',
  Write: 'make', Edit: 'make', ApplyPatch: 'make', MultiEdit: 'make', NotebookEdit: 'make', Agent: 'brief', Task: 'brief', TodoWrite: 'plan', AskUserQuestion: 'ask', ExitPlanMode: 'ask',
};
const IMAGE_FILE = /\.(png|jpe?g|webp|gif)$/i;

export function toolKinds(name: string, input: unknown): Kind[] {
  const given = (input && typeof input === 'object' ? input : {}) as { command?: unknown; file_path?: unknown };
  if (name === 'Bash') return commandKinds(typeof given.command === 'string' ? given.command : '');
  if (name === 'Read' && typeof given.file_path === 'string' && IMAGE_FILE.test(given.file_path)) return ['picture'];
  return [TOOL_KINDS[name] ?? 'run'];
}

/** Verbs that say plainly which kind of work it is. Shipping, waiting, starting and running are left out: there is no drawing for them. */
const VERBS: Record<Activity, string> = {
  read: 'read research survey search explore gather collect scan browse study map learn fetch pull load list catalogue digest',
  look: 'investigate trace diagnose debug triage chase probe pinpoint analyse analyze',
  make: 'write build fix draft wire add design update remove apply implement mock revise polish refine edit paint draw create rewrite rebuild render refactor restructure tidy clean trim tune repair patch rework reword redraft redraw redesign document sketch compose correct replace adjust adapt animate rename restyle style tighten finalise finalize make produce simplify port split convert extend',
  check: 'check verify review test audit confirm measure inspect validate typecheck recheck benchmark score judge assess evaluate rate spot-check proofread',
  direct: 'direct brief coordinate dispatch delegate assign',
  weigh: 'compare weigh choose decide reconcile rank shortlist synthesise synthesize prioritise prioritize pick',
};
const BY_VERB = new Map<string, Activity>(Object.entries(VERBS).flatMap(([activity, verbs]) => verbs.split(' ').map((verb): [string, Activity] => [verb, activity as Activity])));

/** The kind of work a short line opens with: "Testing the composer", "Check the build". */
export function activityOf(words: string | null | undefined): Activity | undefined {
  const verb = /^\s*(?:re-)?([a-z][a-z-]*)/i.exec(words ?? '')?.[1].toLowerCase();
  // Checking out a branch checks nothing.
  if (!verb || /^\s*check(?:ing)?\s+(?:\S+\s+)?out\b/i.test(words ?? '')) return undefined;
  const stem = verb.replace(/ing$/, '');
  // "testing" is test, "writing" is write, "trimming" is trim.
  for (const each of [verb, stem, `${stem}e`, stem.replace(/(.)\1$/, '$1')]) {
    const found = BY_VERB.get(each);
    if (found) return found;
  }
  return undefined;
}

const BY_KIND: Partial<Record<Kind, Activity>> = { look: 'read', search: 'read', web: 'read', make: 'make', check: 'check', picture: 'check', brief: 'direct' };

export function stepActivity(name: string, input: unknown): Activity | undefined {
  const kinds = toolKinds(name, input);
  // One that changes something and then tests it ends on the test.
  const found = BY_KIND[kinds[kinds.length - 1]];
  // A command that doesn't give itself away may come with a line that says what it is for.
  return found ?? activityOf((input as { description?: string } | null)?.description);
}

/**
 * What a turn's steps add up to so far, oldest first. One step says little: an
 * edit has a look before it. So a new kind of work counts from its second step
 * in a row, and until then the last one stands. Sending someone else off is
 * the exception, because it takes one step and nothing else looks like it.
 */
export function settle(steps: readonly (Activity | undefined)[]): Activity | undefined {
  let shown: Activity | undefined;
  let last: Activity | undefined;
  for (const step of steps) {
    if (!step) continue;
    if (step === last || step === 'direct') shown = step;
    last = step;
  }
  return shown;
}
