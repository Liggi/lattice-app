/**
 * Keeps Codex from reading a quoted command, or a message nobody wrote to ask
 * for anything, as a request for a skill.
 *
 * Codex loads a skill for every `$name` it finds in a message that starts a
 * turn, inside code blocks too (codex-rs/skills/src/mentions.rs). On
 * 2026-12-24 a permission request quoting a shell loop over `$x` loaded a skill
 * named `x`, and the coordinator took it for an instruction. A worker's report
 * about it, with the name in the middle of a sentence, then loaded it again.
 *
 * A name asks for its skill when the user, a brief or another agent's message
 * says it outside a code block. The server knows who wrote each part of an
 * input and names those skills in `extra` (`SKILL_REQUESTS_EXTRA_KEY`); without
 * that, the whole input counts as its author's.
 *
 * Codex matches no `$name` that the same input also names in a `skill` item,
 * whether or not the item's path leads to a skill. So each other name gets one
 * that leads nowhere, and the text goes as it is. A link to a skill's file,
 * `[$name](…/SKILL.md)`, is matched by its path, which nothing here can stop.
 */

import type { CodexSkillUserInput } from '../services/process/codex-app-server-types.js';

/** Nothing can exist under /dev/null, so this is never a skill. */
export const NOT_A_SKILL_PATH = '/dev/null/not-a-request';

/** A name as Codex reads it. */
const MENTION = /\$([A-Za-z0-9_:-]+)/g;

function mentions(text: string): string[] {
  return Array.from(text.matchAll(MENTION), (match) => match[1]);
}

/** The text without its Markdown code blocks. One that is never closed stays: what follows it may be a request. */
function outsideCodeBlocks(text: string): string {
  const outside: string[] = [];
  let block: { fence: string; lines: string[] } | null = null;
  for (const line of text.split('\n')) {
    const [, fence, rest] = /^ {0,3}(`{3,}|~{3,})(.*)$/s.exec(line) ?? [];
    if (block) {
      block.lines.push(line);
      if (fence?.startsWith(block.fence) && rest.trim() === '') block = null;
    } else if (fence && !(fence.startsWith('`') && rest.includes('`'))) {
      block = { fence, lines: [line] };
    } else {
      outside.push(line);
    }
  }
  return [...outside, ...(block?.lines ?? [])].join('\n');
}

/** The names these texts ask for. Each is one author's, so a code block left open in one does not reach into the next. */
export function skillsAskedFor(texts: readonly string[]): string[] {
  return [...new Set(texts.flatMap((text) => mentions(outsideCodeBlocks(text))))];
}

/** The items that stop Codex loading a skill for a `$name` in these texts that nobody asked for. */
export function unaskedSkillItems(texts: readonly string[], asked: readonly string[]): CodexSkillUserInput[] {
  const unasked = new Set(texts.flatMap(mentions).filter((name) => !asked.includes(name)));
  return Array.from(unasked, (name) => ({ type: 'skill', name, path: NOT_A_SKILL_PATH }));
}
