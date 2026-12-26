/**
 * Which kind of work a step, or a line about one, is. The scenes draw it in a
 * bubble and the server gives each worker a place to do it at, so both read it
 * from here.
 */

/** What the bubble over someone shows. */
export type Activity = 'read' | 'make' | 'check' | 'look' | 'direct' | 'weigh';
export type Kind = 'look' | 'picture' | 'search' | 'web' | 'make' | 'check' | 'plan' | 'brief' | 'ask' | 'run' | 'think' | 'say' | 'wait';

/**
 * What a command is for, judged from the programs it runs. A command that
 * changes something and then tests it is both, in that order.
 */
export function commandKinds(command: string): Kind[] {
  const c = command;
  if (/session["']*\s+(send|new)\b|\bsession consult\b/.test(c)) return ['brief'];
  if (/lattice["'\s]+(ask)\b/.test(c)) return ['ask'];
  if (/session["']*\s+(note|archive|move-)/.test(c)) return ['plan'];
  const kinds: Kind[] = [];
  if (/apply_patch|sed -i|\bcat\s*>|\btee\b|\.write\(|writeFile|\bcp\s|\bmkdir\b|>\s*[\w$/~.-]+\.(m?js|cjs|css|html|py|tsx?|json|md)\b/.test(c)) kinds.push('make');
  if (/playwright|\btests?\b|\bcheck|vitest|pytest|typecheck|\blint\b|\btsc\b|screenshot|--check|http_code/i.test(c)) kinds.push('check');
  if (kinds.length > 0) return kinds;
  if (/\bcurl\b|\bwget\b|yt-dlp|\bgh\s/.test(c)) return ['web'];
  if (/\brg\b|\bgrep\b|\bfind\b|\bfd\b/.test(c)) return ['search'];
  if (/\bcat\b|sed -n|\bhead\b|\btail\b|\bls\b|git (log|diff|show|status)|\bjq\b|sqlite|\bawk\b/.test(c)) return ['look'];
  return ['run'];
}

const TOOL_KINDS: Record<string, Kind> = {
  Read: 'look', LS: 'look', Skill: 'look', Grep: 'search', Glob: 'search', ToolSearch: 'search', WebSearch: 'web', WebFetch: 'web',
  Write: 'make', Edit: 'make', MultiEdit: 'make', NotebookEdit: 'make', Agent: 'brief', Task: 'brief', TodoWrite: 'plan', AskUserQuestion: 'ask', ExitPlanMode: 'ask',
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
  if (!verb) return undefined;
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
