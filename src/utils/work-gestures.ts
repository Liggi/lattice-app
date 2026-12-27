/**
 * What somebody can be seen doing with their hands in the scenes: a search of
 * the web or of Slack, or a look through a pull request's changes. The page
 * reads them from its own conversation's log and the server from its workers',
 * so both use this. Only which of them it was, and when, ever leaves here.
 * Whatever isn't plainly one of these is not. The scenes can also draw work
 * being handed on and answered (`Sent`), which no tool here is read as yet.
 */
import type { SessionEvent } from '@liggi/agent-ui-harness/protocol';
import { programOf, shellCommands, type ShellCommand } from './shell-commands.js';

export const GESTURES = ['web', 'slack', 'pr', 'handoff', 'reply'] as const;
export type Gesture = typeof GESTURES[number];
export type Sent = Extract<Gesture, 'handoff' | 'reply'>;
/** `at` is the time in the log, which also tells one from the next. */
export interface Gestured { kind: Gesture; at: number }

export interface Block { type: string; id?: string; tool_use_id?: string; name?: string; input?: unknown; content?: unknown }

export const isGesture = (kind: string | undefined): kind is Gesture => (GESTURES as readonly (string | undefined)[]).includes(kind);
export const isSent = (kind: Gesture): kind is Sent => kind === 'handoff' || kind === 'reply';

const asksForHelp = ({ words }: ShellCommand): boolean => words.some((word) => word === '--help' || word === '-h');
const READS_FILES = /^\/?repos\/[^/]+\/[^/]+\/pulls\/\d+\/files(?:\?|$)/;
/** With any of these `gh api` writes, unless it is told to GET. */
const GIVES = /^(?:-f|-F|--field|--raw-field|--input)(?:=|$)/;

/** `gh pr diff`, or the same list of changes from GitHub's API. A list of names shows no changes. */
function reviews(command: ShellCommand): boolean {
  const { words } = command;
  if (programOf(command) !== 'gh' || asksForHelp(command)) return false;
  if (words[1] === 'pr') return words[2] === 'diff' && !words.includes('--name-only');
  if (words[1] !== 'api' || !words.some((word) => READS_FILES.test(word))) return false;
  const flag = words.findIndex((word) => /^(?:-X|--method)/.test(word)), method = flag < 0 ? undefined : /^(?:-X|--method=)(.+)$/.exec(words[flag])?.[1] ?? words[flag + 1];
  return method === undefined ? !words.some((word) => GIVES.test(word)) : method.toUpperCase() === 'GET';
}

const has = (input: unknown, keys: readonly string[]): boolean => input !== null && typeof input === 'object' && keys.some((key) => Boolean((input as Record<string, unknown>)[key]));

/** What a step can be seen as, if anything. */
export function meantBy(name: string, input: unknown): Gesture | undefined {
  if (name === 'Bash') {
    const command = (input as { command?: unknown } | null)?.command;
    // Working out what a command runs is the slow part, and hardly any has to do with these.
    if (typeof command !== 'string' || !/\bgh\b/.test(command)) return undefined;
    return shellCommands(command).some(reviews) ? 'pr' : undefined;
  }
  if (name === 'WebSearch') return 'web';
  // It opens pages with the same tool, which is no search.
  if (/search_service[._]+web_run$/.test(name)) return has(input, ['system2_search_query', 'search_query', 'image_query']) ? 'web' : undefined;
  const [, server, tool] = /^mcp__(.+?)(?:__|\.)(\w+)$/.exec(name) ?? [];
  if (!tool) return undefined;
  // Messages, and not its people, channels or emoji.
  if (/slack/i.test(server) && /search_(?:messages|public|public_and_private)$/.test(tool)) return 'slack';
  if (/github/i.test(server)) {
    if (/^get_pull_request_(?:diff|files)$/.test(tool)) return 'pr';
    if (tool === 'pull_request_read' && /^get_(?:diff|files)$/.test(String((input as { method?: unknown } | null)?.method))) return 'pr';
  }
  return undefined;
}

/** The tool calls and results of its own in an event. A subagent's are not. */
export function blocksOf({ type, data }: Pick<SessionEvent, 'type' | 'data'>): readonly Block[] {
  if (type !== 'content' && type !== 'result') return [];
  const { blocks, parentToolUseId } = data as { blocks?: Block[]; parentToolUseId?: string | null };
  return parentToolUseId ? [] : blocks ?? [];
}
