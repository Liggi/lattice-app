/**
 * The commands a line of shell really runs, read and never run. What is only
 * text to the shell (a quoted argument, a comment, the lines of a heredoc) is
 * kept as text, so that nobody mistakes a word in it for work.
 */

export interface ShellCommand {
  /** The program and its arguments, without their quotes. What only a shell could work out stays as written, and a substitution is `$()`. */
  words: string[];
  /** The files its output goes to. */
  writes: string[];
  /** What it is given to read by a heredoc or `<<<`. */
  input?: string;
}

/** Every command as it is written, those in a substitution before the one they are for. */
function written(source: string): ShellCommand[] {
  const found: ShellCommand[] = [];
  let at = 0;

  /** Reads on from `at` to the `end` that closes this list of commands. */
  function list(end?: ')' | '`'): void {
    let command: ShellCommand = { words: [], writes: [] }, word: string | undefined, redirect: string | undefined, depth = 0;
    let bodies: { of: ShellCommand; mark: string; tabs: boolean }[] = [];
    const add = (text: string): void => { word = (word ?? '') + text; };
    const endWord = (): void => {
      if (word === undefined) return;
      if (redirect === undefined) command.words.push(word);
      else if (redirect === '>') command.writes.push(word);
      else if (redirect === '<<<') command.input = word;
      else if (redirect.startsWith('<<')) bodies.push({ of: command, mark: word, tabs: redirect === '<<-' });
      word = redirect = undefined;
    };
    const endCommand = (): void => {
      endWord();
      redirect = undefined;
      if (command.words.length > 0 || command.writes.length > 0) found.push(command);
      command = { words: [], writes: [] };
    };
    /** `$(…)`, `${…}`, `$((…))` or `$name`, from its `$`. */
    const dollar = (): void => {
      if (source.startsWith('$((', at)) { const to = source.indexOf('))', at); at = to < 0 ? source.length : to + 2; add('$()'); }
      else if (source[at + 1] === '(') { at += 2; list(')'); add('$()'); }
      else if (source[at + 1] === '{') { const to = source.indexOf('}', at), next = to < 0 ? source.length : to + 1; add(source.slice(at, next)); at = next; }
      else { add('$'); at += 1; }
    };
    const double = (): void => {
      add('');
      for (at += 1; at < source.length && source[at] !== '"';) {
        if (source[at] === '\\') { const next = source[at + 1] ?? ''; add(next === '\n' ? '' : '"\\$`'.includes(next) ? next : `\\${next}`); at += 2; }
        else if (source[at] === '$') dollar();
        else if (source[at] === '`') { at += 1; list('`'); add('$()'); }
        else { let to = at + 1; while (to < source.length && !'"\\$`'.includes(source[to])) to += 1; add(source.slice(at, to)); at = to; }
      }
      at += 1;
    };

    while (at < source.length) {
      const c = source[at];
      if (c === end && depth === 0) { at += 1; break; }
      if (c === '\\') { if (source[at + 1] !== '\n') add(source[at + 1] ?? ''); at += 2; }
      else if (c === '\'') { const to = source.indexOf('\'', at + 1), close = to < 0 ? source.length : to; add(source.slice(at + 1, close)); at = close + 1; }
      else if (c === '$' && source[at + 1] === '\'') { const [all, text] = /^\$'((?:\\[^]|[^'\\])*)'?/.exec(source.slice(at))!; add(text); at += all.length; }
      else if (c === '"') double();
      else if (c === '$') dollar();
      else if (c === '`') { at += 1; list('`'); add('$()'); }
      else if (c === '#' && word === undefined) { const to = source.indexOf('\n', at); at = to < 0 ? source.length : to; }
      else if (c === '<' || c === '>' || (c === '&' && source[at + 1] === '>')) {
        const mark = /^(?:&>>?|<<<|<<-|<<|<>|>>|>\||[<>])/.exec(source.slice(at, at + 3))![0];
        // `2>` is what went wrong, not what it made.
        const stream = word !== undefined && /^\d$/.test(word) ? word : undefined;
        if (stream !== undefined) word = undefined;
        endWord();
        at += mark.length;
        if (source[at] === '(' && mark.length === 1) { at += 1; list(')'); add('$()'); }
        else if (source[at] === '&') { at += 1; redirect = '&'; }
        else redirect = !mark.includes('>') || mark === '<>' ? mark : stream === undefined || stream === '1' ? '>' : '2>';
      }
      else if (c === '\n') {
        endCommand();
        at += 1;
        for (const { of, mark, tabs } of bodies) {
          const from = at;
          let to = source.length;
          while (at < source.length) {
            const stop = source.indexOf('\n', at), next = stop < 0 ? source.length : stop, line = source.slice(at, next), start = at;
            at = next + 1;
            if ((tabs ? line.replace(/^\t+/, '') : line) === mark) { to = start; break; }
          }
          of.input = source.slice(from, to);
        }
        bodies = [];
      }
      else if (c === ';' || c === '|' || c === '&') { endCommand(); at += 1; }
      else if (c === '(') {
        at += 1;
        if (word?.endsWith('=')) { const to = source.indexOf(')', at); at = to < 0 ? source.length : to + 1; add('()'); }
        // `name()` only says what a name will stand for. What it does follows.
        else if (word !== undefined && source[at] === ')') { at += 1; word = undefined; command.words = []; }
        else { endCommand(); depth += 1; }
      }
      else if (c === ')') { endCommand(); at += 1; depth = Math.max(0, depth - 1); }
      else if (/\s/.test(c)) { endWord(); at += 1; }
      else { add(c); at += 1; }
    }
    endCommand();
  }

  list();
  return found;
}

/** Programs that run the command after them, and which of their options take a value. */
const WRAPPERS = new Map<string, string>(Object.entries({
  timeout: '-k -s', gtimeout: '-k -s', env: '-u -C', nohup: '', nice: '-n', time: '', caffeinate: '-t -w', command: '', exec: '-a', sudo: '-u -g', stdbuf: '-i -o -e', noglob: '',
  xargs: '-n -P -I -L -s -d -E',
}));
const LEADS = /^(?:if|then|elif|else|do|while|until|!|\{|\}|fi|done|esac)$/;

/** The name of the program a command runs. */
export const programOf = ({ words }: Pick<ShellCommand, 'words'>): string => words[0]?.slice(words[0].lastIndexOf('/') + 1) ?? '';

/** The place in `words` of the first that isn't an option, given the options that take a value. */
export function pastOptions(words: readonly string[], at: number, valued = ''): number {
  const takes = valued.split(' ');
  while (words[at]?.startsWith('-') && words[at] !== '--') at += takes.includes(words[at]) ? 2 : 1;
  return words[at] === '--' ? at + 1 : at;
}

/** What the whole line is given to read goes to the first command in it. */
const handOn = ([first, ...rest]: ShellCommand[], input: string | undefined): ShellCommand[] => (first ? [{ ...first, input: first.input ?? input }, ...rest] : []);

/**
 * What `source` runs, in the order it is written. What only passes a command on
 * (`timeout`, `zsh -lc "…"`, `lattice run … --`, `ssh`) gives way to it, and
 * `"$L"` to what the line set it to.
 */
export function shellCommands(source: string): ShellCommand[] {
  const set = new Map<string, string>();
  function unwrapped(command: ShellCommand): ShellCommand[] {
    let { words } = command;
    for (;;) {
      const [, name, value] = /^(\w+)\+?=([^]*)$/.exec(words[0] ?? '') ?? [];
      if (name !== undefined) set.set(name, value);
      else if (!LEADS.test(words[0] ?? '')) break;
      words = words.slice(1);
    }
    const variable = /^\$\{?(\w+)\}?$/.exec(words[0] ?? '')?.[1], value = variable === undefined ? undefined : set.get(variable);
    if (value) words = [value, ...words.slice(1)];
    const own = { ...command, words }, name = programOf(own), wraps = WRAPPERS.get(name);
    if (/^(?:for|case|select|function)$/.test(name)) return [];
    if (wraps !== undefined && !(name === 'command' && /^-[vV]/.test(words[1] ?? ''))) {
      const next = pastOptions(words, 1, wraps) + (name.endsWith('timeout') ? 1 : 0);
      return next < words.length ? unwrapped({ ...own, words: words.slice(next) }) : [own];
    }
    if (/^(?:ba|z|da)?sh$/.test(name)) {
      const flag = words.findIndex((word, i) => i > 0 && /^-[a-z]*c$/.test(word)), script = flag > 0 ? words[flag + 1] : words.slice(1).every((word) => word.startsWith('-')) ? command.input : undefined;
      if (script !== undefined) return [...shellCommands(script), ...(command.writes.length > 0 ? [{ words: [], writes: command.writes }] : [])];
    }
    if (name === 'eval') return shellCommands(words.slice(1).join(' '));
    if (name === 'ssh') { const host = pastOptions(words, 1, '-p -i -o -l -J -F -L -R -D'); if (host + 1 < words.length) return handOn(shellCommands(words.slice(host + 1).join(' ')), command.input).flatMap(unwrapped); }
    if (words[1] === 'run' && /^(?:lattice|\$)/.test(name)) { const from = words.indexOf('--'); if (from > 0) return unwrapped({ ...own, words: words.slice(from + 1) }); }
    if (name === 'find') { const from = words.findIndex((word) => /^-(?:exec|ok)(?:dir)?$/.test(word)); if (from > 0) return [own, ...unwrapped({ words: words.slice(from + 1), writes: [] })]; }
    return words.length > 0 || command.writes.length > 0 ? [own] : [];
  }
  return written(source).flatMap(unwrapped);
}
