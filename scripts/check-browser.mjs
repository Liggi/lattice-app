#!/usr/bin/env node
/**
 * Builds the client as it is now and runs browser checks on it. One browser, one
 * screen size and one scene unless told otherwise; `--all` runs every one.
 *
 * Tests take turns with those of every other checkout on this machine
 * (test/browser/turns.ts). A run that is exactly what another is already doing
 * follows that one and ends as it does.
 * How to write a check: test/browser/README.md.
 */
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tellJob, Turns } from '../test/browser/turns.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const USAGE = `pnpm check:browser <file or folder> [options] [Playwright options]

  --all             Chromium and WebKit, desktop and phone, both scenes
  --webkit          WebKit instead of Chromium
  --phone           a phone-sized touch screen instead of a desktop
  --world <name>    harbour (the default), moon or rome
  --alone           one test at a time, for measuring speed or frame rates
  --dist <folder>   check this client build instead of building one
  --session <conv>  run as a job of this Lattice session and return at once;
                    the session gets a message with the result

Everything else goes to Playwright, such as -g "part of a name", -x or --repeat-each 5.`;

const args = process.argv.slice(2);
const flag = (name) => {
  const at = args.indexOf(name);
  if (at >= 0) args.splice(at, 1);
  return at >= 0;
};
const option = (name) => {
  const at = args.indexOf(name);
  if (at < 0) return undefined;
  const [, value] = args.splice(at, 2);
  if (!value) fail(`${name} needs a value`);
  return value;
};
function fail(message) {
  console.error(`${message}\n\n${USAGE}`);
  process.exit(1);
}

if (flag('--help') || flag('-h')) {
  console.log(USAGE);
  process.exit(0);
}
const session = option('--session');
const asked = [...args];
const all = flag('--all');
const webkit = flag('--webkit');
const phone = flag('--phone');
const alone = flag('--alone');
const world = option('--world');
const given = option('--dist');
if (all && (webkit || phone || world)) fail('--all already includes every browser, size and scene');

const checkArg = args[0] && !args[0].startsWith('-') ? args.shift() : undefined;
const target = checkArg && path.resolve(process.env.INIT_CWD ?? process.cwd(), checkArg);
if (!target) fail('Which check?');
if (!fs.existsSync(target)) fail(`There is no ${target}`);
const isFolder = fs.statSync(target).isDirectory();

const broad = all || isFolder;

if (session) {
  const views = [all && 'every view', webkit && 'WebKit', phone && 'phone', world].filter(Boolean).join(', ');
  const job = spawn(process.env.LATTICE_CLI ?? 'lattice', [
    'run', '--session', session, '--background', `Browser checks: ${path.basename(target)}${views && ` (${views})`}`.slice(0, 80),
    '--why', `In ${ROOT}: ${asked.join(' ')}`,
    '--', process.execPath, fileURLToPath(import.meta.url), target, ...asked.filter((_, at) => at !== asked.indexOf(checkArg)),
  ], { stdio: 'inherit' });
  job.once('error', (error) => { fail(`Could not start Lattice's own command: ${error.message}`); });
  process.exit(await new Promise((resolve) => { job.once('exit', (code) => { resolve(code ?? 1); }); }));
}

const turns = new Turns();
const id = randomUUID();
const log = turns.log(id);
const output = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-check-run-'));
const dist = given ? path.resolve(process.env.INIT_CWD ?? process.cwd(), given) : path.join(output, 'client');
turns.startRun({ id, checkout: ROOT, what: `${path.basename(target)}${all ? ' --all' : ''}`, broad });

/** Prints, and keeps it for runs that follow this one. */
function say(text) {
  process.stdout.write(text);
  fs.appendFileSync(log, text);
}

let child;
function stop(signal) {
  const end = () => {
    turns.endRun(id, null);
    process.exit(signal === 'SIGINT' ? 130 : 143);
  };
  if (!child) end();
  child.once('exit', end);
  // Playwright closes its browsers and servers on this one. A job's Stop reaches it too, and it takes the second as a wish to go at once.
  child.kill('SIGINT');
  setTimeout(() => { child.kill('SIGKILL'); }, 10_000).unref();
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, () => { stop(signal); });

function run(command, commandArgs, env = {}) {
  return new Promise((resolve) => {
    child = spawn(command, commandArgs, {
      cwd: ROOT,
      stdio: ['inherit', 'pipe', 'pipe'],
      env: { ...process.env, ...(process.stdout.isTTY && { FORCE_COLOR: '1' }), ...env },
    });
    child.stdout.on('data', say);
    child.stderr.on('data', say);
    child.once('error', (error) => { say(`${error.message}\n`); resolve(1); });
    child.once('close', (code) => { resolve(code ?? 1); });
    child.once('exit', (code) => {
      child = undefined;
      // Something a check left running can hold its output open for good.
      setTimeout(() => { resolve(code ?? 1); }, 1_000).unref();
    });
  });
}
/** Ends this process once everything it said is out, and never resolves. */
function exit(status) {
  return new Promise(() => { process.stdout.write('', () => { process.exit(status); }); });
}
async function build(...how) {
  const giveBack = await turns.take({ id, broad });
  const status = await run(...how);
  giveBack();
  if (status !== 0) await finish(status, false);
}
async function finish(status, sound) {
  turns.endRun(id, sound ? status : null);
  // What is left is what the checks saved: screenshots of failures, and anything written with testInfo.outputPath().
  if (!given) fs.rmSync(dist, { recursive: true, force: true });
  const results = path.join(output, 'results');
  fs.rmSync(path.join(results, '.last-run.json'), { force: true });
  if (!fs.existsSync(results) || fs.readdirSync(results).length === 0) fs.rmSync(output, { recursive: true, force: true });
  await exit(status);
}

const newest = (folder) => Math.max(0, ...fs.readdirSync(folder, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => fs.statSync(path.join(entry.parentPath, entry.name)).mtimeMs));

// The server loads the packages' built files, so an edit to their source needs a build first.
for (const name of ['harness', 'toolkit']) {
  const folder = path.join(ROOT, 'packages', name);
  const built = path.join(folder, 'dist');
  if (!fs.existsSync(built) || newest(path.join(folder, 'src')) > newest(built)) await build('pnpm', ['--dir', folder, 'run', 'build']);
}

/**
 * Everything that decides how this run ends, as one hash; null when that can't
 * be known, and then it is not shared. A check outside the checkout can import
 * from anywhere, `--alone` measures this run and no other, and an option that
 * is not listed here may write files or open a window.
 */
function everythingItDependsOn() {
  const inCheckout = path.relative(ROOT, target);
  const known = /^(-g|--grep|--grep-invert|-x|--max-failures|--repeat-each|--retries|--timeout|--workers|-j)(=|$)/;
  if (inCheckout.startsWith('..') || path.isAbsolute(inCheckout) || alone || args.some((arg) => arg.startsWith('-') && !known.test(arg))) return null;
  const hash = createHash('sha256');
  const add = (file, name) => {
    if (!fs.existsSync(file)) return;
    hash.update(`\0${name}\0`).update(fs.lstatSync(file).isSymbolicLink() ? fs.readlinkSync(file) : fs.readFileSync(file));
  };
  const addFolder = (folder, name) => {
    for (const file of fs.readdirSync(folder, { recursive: true }).sort()) {
      if (fs.statSync(path.join(folder, file)).isFile()) add(path.join(folder, file), `${name}/${file}`);
    }
  };
  const git = (...how) => execFileSync('git', how, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  // The commit is in the client, and the checks run with this program and this shell's settings.
  hash.update(JSON.stringify([inCheckout, all, webkit, phone, world ?? 'harbour', args, git('rev-parse', 'HEAD'), process.version]));
  for (const file of [...new Set(git('ls-files', '-coz', '--exclude-standard').split('\0'))].filter(Boolean).sort()) {
    // A folder is another repository inside this one.
    if (!fs.statSync(path.join(ROOT, file), { throwIfNoEntry: false })?.isDirectory()) add(path.join(ROOT, file), file);
  }
  for (const name of ['harness', 'toolkit']) addFolder(path.join(ROOT, 'packages', name, 'dist'), name);
  add(path.join(ROOT, 'node_modules/.pnpm/lock.yaml'), 'installed');
  if (given) addFolder(dist, 'client');
  // All of them but those that only say who is asking and from where, so that an unknown one costs a second run, not a wrong answer.
  const whoAsks = /^(LATTICE_(JOB_\w+|CLI|SESSION)|CLAUDE\w*|CODEX\w*|AI_AGENT|npm_\w+|PNPM_\w+|INIT_CWD|PWD|OLDPWD|PATH|SHLVL|_|TERM\w*|COLORTERM|TMUX\w*|SSH_\w+|TSX_TSCONFIG_PATH|LOGNAME|SHELL)$/;
  hash.update(JSON.stringify(Object.entries(process.env).filter(([name]) => !whoAsks.test(name)).sort()));
  return hash.digest('hex');
}

/** Prints what another run prints and ends as it does. Returns only if that one can't stand for this one. */
async function follow(leader) {
  console.log(`${path.basename(leader.checkout)} is already running exactly this, on the same files. Following it.\n`);
  const from = fs.openSync(turns.log(leader.id), 'r');
  const next = Buffer.alloc(64 * 1024);
  const copy = () => { for (let read; (read = fs.readSync(from, next)) > 0;) process.stdout.write(next.subarray(0, read)); };
  let counted = '';
  for (;;) {
    const now = turns.run(leader.id);
    copy();
    if (now && now.total > 0) {
      const { done, total, failed } = now;
      const counts = JSON.stringify({ done, total, failed });
      if (counts !== counted) tellJob({ done, total, failed });
      counted = counts;
    }
    if (!turns.isRunning(now)) {
      copy();
      fs.closeSync(from);
      if (now?.ended && now.result !== null) {
        await finish(now.result, false);
      }
      console.log('\nThat run was stopped, or its files changed under it, so this one starts now.\n');
      return;
    }
    await new Promise((again) => { setTimeout(again, 500); });
  }
}

fs.writeFileSync(log, '');
const key = everythingItDependsOn();
for (let leader; key && (leader = turns.shareOrLead(id, key));) await follow(leader);

if (!given) {
  await build('pnpm', ['exec', 'vite', 'build', '--outDir', dist, '--emptyOutDir', '--logLevel', 'error'], { NODE_ENV: 'production' });
}

const projects = all
  ? ['chromium-desktop', 'chromium-phone', 'webkit-desktop', 'webkit-phone']
  : [`${webkit ? 'webkit' : 'chromium'}-${phone ? 'phone' : 'desktop'}`];
const status = await run(process.execPath, [
  'node_modules/@playwright/test/cli.js', 'test',
  '--config', 'test/browser/playwright.config.ts',
  ...projects.map((name) => `--project=${name}`),
  ...(alone ? ['--workers', '1'] : []),
  ...args,
], {
  CHECK_DIR: isFolder ? target : path.dirname(target),
  ...(!isFolder && { CHECK_FILE: target }),
  CHECK_OUTPUT: output,
  CHECK_WORLDS: all ? 'harbour,moon' : world ?? 'harbour',
  CHECK_RUN: id,
  CHECK_BROAD: broad ? '1' : '0',
  TEST_DIST: dist,
  // The client was built a moment ago, or chosen on purpose.
  BEHAVIORAL_ALLOW_STALE_DIST: '1',
});

const results = path.join(output, 'results');
if (fs.existsSync(results) && fs.readdirSync(results).some((name) => name !== '.last-run.json')) say(`Saved in ${results}\n`);
const same = key === null || everythingItDependsOn() === key;
if (!same) say('Files in this checkout changed while it ran, so some tests may have had the old ones and some the new.\n');
await finish(status, same);
