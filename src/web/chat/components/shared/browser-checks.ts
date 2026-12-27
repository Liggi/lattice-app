/**
 * Jobs of `pnpm check:browser --session` (scripts/check-browser.mjs), read for people.
 * Their label, reason and wait name files, options and checkouts, which is
 * what an agent needs to tell one run from another. A row says it in words.
 * Anything not in exactly that form is left as it is.
 */

const words = (file: string): string => file.replaceAll('-', ' ');

/** "Browser checks: study-hint.check.ts (every view)" as "Browser checks: study hint (every view)". */
export function readableCheckName(label: string): string {
  const match = /^Browser checks: ([\w-]+)\.check\.ts( \([^)]+\))?$/.exec(label);
  return match ? `Browser checks: ${words(match[1])}${match[2] ?? ''}` : label;
}

export interface CheckAhead { name: string; checkout: string }

/** The checks named in "its turn after study-hint.check.ts --all in a-checkout, …". Null for any other wait. */
export function checksAhead(wait: string): CheckAhead[] | null {
  const list = /^its turn after (.+)$/.exec(wait.trim())?.[1].split(', ');
  if (!list) return null;
  const found = list.map((each) => /^(\S+?)(\.check\.ts)?( --all)? in ([^\s,]+)$/.exec(each));
  if (!found.every((each) => each !== null)) return null;
  return found.map(([, file, , all, checkout]) => ({ name: `${capital(words(file))}${all ? ' (every view)' : ''}`, checkout }));
}

/** Whether a reason only says where the run was started and with what. */
export const isCheckCommand = (why: string): boolean => /^In \/.+?: .*(?:\.check\.ts|test\/browser)/.test(why);

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
