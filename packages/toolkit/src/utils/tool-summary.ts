/**
 * One-line summaries of a run of tool calls ("Ran 3 commands, read 2 files")
 * and the detail line for a single call. Pure: an app decides which calls to
 * fold together and passes each one's name and input here.
 */

export type ToolCallKind = 'command' | 'read' | 'edit' | 'other';

export interface ToolCallCounts { commands: number; reads: number; edits: number; other: number; thinking: number }

const READ_TOOLS = new Set(['Read', 'Glob', 'Grep', 'LS', 'WebFetch', 'WebSearch', 'ToolSearch', 'ListMcpResourcesTool', 'ReadMcpResourceTool']);
const EDIT_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'ApplyPatch']);
const SHELL_TOOLS = new Set(['Bash', 'shell', 'exec_command']);

/** Which count a tool call adds to, by tool name. */
export function toolCallKind(name: string): ToolCallKind {
  if (SHELL_TOOLS.has(name)) return 'command';
  if (READ_TOOLS.has(name)) return 'read';
  if (EDIT_TOOLS.has(name)) return 'edit';
  return 'other';
}

export function emptyToolCallCounts(): ToolCallCounts {
  return { commands: 0, reads: 0, edits: 0, other: 0, thinking: 0 };
}

/** Adds one tool call, by name, to `counts`. */
export function tallyToolCall(counts: ToolCallCounts, name: string): void {
  const kind = toolCallKind(name);
  if (kind === 'command') counts.commands += 1;
  else if (kind === 'read') counts.reads += 1;
  else if (kind === 'edit') counts.edits += 1;
  else counts.other += 1;
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * What a finished run of calls did, in the past tense, so only for work that
 * has ended. Thinking alone reads "Reasoning"; nothing at all reads "Worked".
 */
export function summariseToolCalls(counts: ToolCallCounts): string {
  const parts: string[] = [];
  if (counts.commands > 0) parts.push(`ran ${plural(counts.commands, 'command')}`);
  if (counts.reads > 0) parts.push(`read ${plural(counts.reads, 'file')}`);
  if (counts.edits > 0) parts.push(`edited ${plural(counts.edits, 'file')}`);
  if (counts.other > 0) parts.push(`${plural(counts.other, 'other tool call')}`);
  if (parts.length === 0 && counts.thinking > 0) parts.push('reasoning');
  const text = parts.join(', ') || 'worked';
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function commandOf(input: Record<string, unknown>): string | null {
  const command = input.command;
  if (typeof command === 'string') return command;
  if (Array.isArray(command)) return command.map(String).join(' ');
  return null;
}

/**
 * The detail line for one call: a command's first line (inside a login-shell
 * wrapper, if any), or the tool name with its path or pattern.
 */
export function toolCallHint(name: string, input: Record<string, unknown> | undefined): string {
  const args = input ?? {};
  if (SHELL_TOOLS.has(name)) {
    const command = commandOf(args) ?? '';
    // A login-shell wrapper (`/bin/zsh -lc '…'`) is how Codex runs everything; show the command inside it.
    const inner = command.match(/^\S*\/(?:zsh|bash|sh)\s+-l?c\s+(?:'([\s\S]*)'|"([\s\S]*)"|([\s\S]*))$/);
    const shown = (inner ? (inner[1] ?? inner[2] ?? inner[3]) : command).trim();
    return shown.split('\n')[0] || name;
  }
  const path = typeof args.file_path === 'string' ? args.file_path : typeof args.path === 'string' ? args.path : null;
  const pattern = typeof args.pattern === 'string' ? args.pattern : typeof args.query === 'string' ? args.query : null;
  return [name, path ?? pattern].filter(Boolean).join(' ');
}
