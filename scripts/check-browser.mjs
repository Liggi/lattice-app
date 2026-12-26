#!/usr/bin/env node
/**
 * Builds the client as it is now and runs browser checks on it. One browser, one
 * screen size and one scene unless told otherwise; `--all` runs every one.
 * How to write a check: test/browser/README.md.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const USAGE = `pnpm check:browser <file or folder> [options] [Playwright options]

  --all             Chromium and WebKit, desktop and phone, both scenes
  --webkit          WebKit instead of Chromium
  --phone           a phone-sized touch screen instead of a desktop
  --world <name>    harbour (the default) or moon
  --alone           one test at a time, for measuring speed or frame rates
  --dist <folder>   check this client build instead of building one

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
function run(command, commandArgs, env = {}) {
  return spawnSync(command, commandArgs, { cwd: ROOT, stdio: 'inherit', env: { ...process.env, ...env } }).status ?? 1;
}
function build(...how) {
  const status = run(...how);
  if (status !== 0) process.exit(status);
}

if (flag('--help') || flag('-h')) {
  console.log(USAGE);
  process.exit(0);
}
const all = flag('--all');
const webkit = flag('--webkit');
const phone = flag('--phone');
const alone = flag('--alone');
const world = option('--world');
const given = option('--dist');
if (all && (webkit || phone || world)) fail('--all already includes every browser, size and scene');

const target = args[0] && !args[0].startsWith('-') ? path.resolve(process.env.INIT_CWD ?? process.cwd(), args.shift()) : undefined;
if (!target) fail('Which check?');
if (!fs.existsSync(target)) fail(`There is no ${target}`);
const isFolder = fs.statSync(target).isDirectory();

const output = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-check-run-'));
const dist = given ? path.resolve(process.env.INIT_CWD ?? process.cwd(), given) : path.join(output, 'client');
const newest = (folder) => Math.max(0, ...fs.readdirSync(folder, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => fs.statSync(path.join(entry.parentPath, entry.name)).mtimeMs));

// The server loads the packages' built files, so an edit to their source needs a build first.
for (const name of ['harness', 'toolkit']) {
  const folder = path.join(ROOT, 'packages', name);
  const built = path.join(folder, 'dist');
  if (!fs.existsSync(built) || newest(path.join(folder, 'src')) > newest(built)) build('pnpm', ['--dir', folder, 'run', 'build']);
}
if (!given) {
  build('pnpm', ['exec', 'vite', 'build', '--outDir', dist, '--emptyOutDir', '--logLevel', 'error'], { NODE_ENV: 'production' });
}

const projects = all
  ? ['chromium-desktop', 'chromium-phone', 'webkit-desktop', 'webkit-phone']
  : [`${webkit ? 'webkit' : 'chromium'}-${phone ? 'phone' : 'desktop'}`];
const status = run('pnpm', [
  'exec', 'playwright', 'test',
  '--config', 'test/browser/playwright.config.ts',
  ...projects.map((name) => `--project=${name}`),
  ...(alone ? ['--workers', '1'] : []),
  ...args,
], {
  CHECK_DIR: isFolder ? target : path.dirname(target),
  ...(!isFolder && { CHECK_FILE: target }),
  CHECK_OUTPUT: output,
  CHECK_WORLDS: all ? 'harbour,moon' : world ?? 'harbour',
  TEST_DIST: dist,
  // The client was built a moment ago, or chosen on purpose.
  BEHAVIORAL_ALLOW_STALE_DIST: '1',
});

// What is left is what the checks saved: screenshots of failures, and anything written with testInfo.outputPath().
if (!given) fs.rmSync(dist, { recursive: true, force: true });
const results = path.join(output, 'results');
fs.rmSync(path.join(results, '.last-run.json'), { force: true });
if (fs.existsSync(results) && fs.readdirSync(results).length > 0) console.log(`Saved in ${results}`);
else fs.rmSync(output, { recursive: true, force: true });
process.exit(status);
