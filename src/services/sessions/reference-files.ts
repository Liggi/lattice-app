/**
 * The files behind what a character knows (types/character.ts): where one is
 * for whoever is reading, whether it is still what they saw, and which are
 * never to be kept.
 *
 * Checkouts come and go with the work, so a file in a git repository is known
 * by the repository and its path in it. It is looked for in the reader's own
 * checkout first, then where it was seen, then in the main one.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { configDirNow } from '../../utils/constants.js';

export interface Repo { root: string; common: string }
export interface FileReference { path: string; repo: string | null; within: string | null }

const real = (at: string): string => { try { return fs.realpathSync(at); } catch { return at; } };
const repos = new Map<string, Repo | null>();

/** The git repository a folder is in. All its worktrees have the same `common`. */
export function repoOf(folder: string): Repo | null {
  const known = repos.get(folder);
  if (known && fs.existsSync(known.root)) return known;
  let found: Repo | null = null;
  for (let at = real(folder); ; at = path.dirname(at)) {
    const git = path.join(at, '.git');
    try {
      if (fs.statSync(git).isDirectory()) { found = { root: at, common: real(git) }; break; }
      const dir = path.resolve(at, /^gitdir:\s*(.+)$/m.exec(fs.readFileSync(git, 'utf8'))![1].trim());
      let common = dir;
      try { common = path.resolve(dir, fs.readFileSync(path.join(dir, 'commondir'), 'utf8').trim()); } catch { /* a submodule is its own repository */ }
      found = { root: at, common: real(common) };
      break;
    } catch { /* not here */ }
    if (path.dirname(at) === at) break;
  }
  if (found) repos.set(folder, found);
  return found;
}

/** `given` as an agent wrote it, from its own working directory. */
export function referenceTo(given: string, workingDirectory: string): FileReference {
  const expanded = given.startsWith('~/') ? path.join(os.homedir(), given.slice(2)) : given;
  const at = path.resolve(workingDirectory, expanded);
  const isFolder = fs.statSync(at, { throwIfNoEntry: false })?.isDirectory() === true;
  const repo = repoOf(isFolder ? at : path.dirname(at));
  // The folder is made real as the root is, but not a link to the file itself, which is how a skill is often installed.
  const place = path.join(real(path.dirname(at)), path.basename(at));
  return { path: at, repo: repo?.common ?? null, within: repo ? path.relative(repo.root, place) : null };
}

/** Where the file is for somebody working in `workingDirectory`, or null when it is gone. */
export function whereIs(reference: FileReference, workingDirectory: string): string | null {
  const { repo, within } = reference, places: string[] = [];
  if (repo && within !== null) {
    const own = repoOf(workingDirectory);
    if (own?.common === repo) places.push(path.join(own.root, within));
  }
  places.push(reference.path);
  if (repo && within !== null && path.basename(repo) === '.git') places.push(path.join(path.dirname(repo), within));
  return places.find((place) => fs.existsSync(place)) ?? null;
}

/** Above this only the two ends and the size are read: it is done while the server waits. */
const WHOLE_BYTES = 8 * 1024 * 1024, END_BYTES = 1024 * 1024;
const prints = new Map<string, { stamp: string; print: string }>();

/** What a file or folder holds, as something to compare. A folder's is its names and sizes. Null when it can't be read. */
export function fingerprint(at: string): string | null {
  try {
    const stat = fs.statSync(at), stamp = `${stat.mtimeMs} ${stat.ctimeMs} ${stat.size}`, known = prints.get(at);
    const hash = createHash('sha256');
    if (stat.isDirectory()) {
      for (const name of fs.readdirSync(at).sort()) if (!name.startsWith('.')) hash.update(`${name}\0${fs.statSync(path.join(at, name), { throwIfNoEntry: false })?.size ?? ''}\0`);
      return hash.digest('hex');
    }
    if (known?.stamp === stamp) return known.print;
    if (stat.size <= WHOLE_BYTES) hash.update(fs.readFileSync(at));
    else {
      const file = fs.openSync(at, 'r'), end = Buffer.alloc(END_BYTES);
      try {
        for (const from of [0, stat.size - END_BYTES]) hash.update(end.subarray(0, fs.readSync(file, end, 0, END_BYTES, from)));
      } finally { fs.closeSync(file); }
      hash.update(String(stat.size));
    }
    const print = hash.digest('hex');
    prints.set(at, { stamp, print });
    return print;
  } catch {
    return null;
  }
}

/** The kinds `/api/images` serves. */
export const isPicture = (at: string): boolean => /\.(png|jpe?g|gif|webp)$/i.test(at);

/** A skill is called by its folder. */
export function titleOf(at: string): string {
  const name = path.basename(at);
  return name === 'SKILL.md' ? path.basename(path.dirname(at)) : name;
}

const GUIDANCE = ['.claude/skills', '.codex/skills', '.agents/skills', '.claude/kb'];
/** The user's own skills and guidance, which any session on this machine is already given or pointed to. */
export function isGuidance(at: string): boolean {
  return GUIDANCE.some((folder) => at.startsWith(path.join(os.homedir(), folder) + path.sep));
}

const SECRET_FILES = /(^|\/)(\.env(\.(?!example$|sample$|template$)[^/]*)?|\.netrc|\.npmrc|\.pypirc|\.pgpass|id_(rsa|dsa|ecdsa|ed25519)|credentials(\.json)?|secrets?\.[^/]+|[^/]+\.(pem|key|p12|pfx|keychain-db|kdbx))$|\/(\.ssh|\.aws|\.gnupg|\.kube|gcloud)\//i;
export const isSecretFile = (at: string): boolean => SECRET_FILES.test(at) || SECRET_FILES.test(real(at));

const SECRETS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY/, /\b(sk|pk|rk)[-_](ant-|live[-_]|test[-_]|proj-|or-)?[A-Za-z0-9_-]{20,}/, /\b(gh[pousr]_|github_pat_|glpat-|xox[abeoprs]-|npm_|hf_)[A-Za-z0-9_-]{16,}/,
  /\bAKIA[0-9A-Z]{16}\b/, /\bAIza[0-9A-Za-z_-]{30,}/, /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\./, /\b(bearer|authorization:?)\s+[A-Za-z0-9._~+/-]{20,}/i,
  /\b(password|passwd|secret|api[_ -]?key|access[_ -]?token|token)\b["']?\s*[:=]\s*["']?[^\s"']{8,}/i, /:\/\/[^\s/:@]+:[^\s/@]+@/,
];
export const hasSecret = (text: string): boolean => SECRETS.some((secret) => secret.test(text));

export const picturesFolder = (): string => path.join(configDirNow(), 'character-pictures');
/** What a temp folder holds goes when the machine restarts, so a picture in one is kept as a copy, here. Anything else is left where it is. */
export function keptAt(at: string): string {
  const temp = ['/tmp', os.tmpdir()].map(real);
  if (!isPicture(at) || !temp.some((folder) => real(at).startsWith(folder + path.sep)) || at.startsWith(picturesFolder() + path.sep)) return at;
  const print = fingerprint(at);
  return print ? path.join(picturesFolder(), print.slice(0, 16), path.basename(at)) : at;
}
export function keepPicture(from: string, to: string): void {
  if (from === to) return;
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
}
/** Deletes a copy `keepPicture` made. Anything else is somebody's own file, and stays. */
export function discardPicture(at: string): void {
  if (path.resolve(at).startsWith(picturesFolder() + path.sep)) fs.rmSync(path.dirname(at), { recursive: true, force: true });
}
