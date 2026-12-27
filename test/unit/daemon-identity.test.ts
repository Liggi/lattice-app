/**
 * A server keeps a running daemon only when it was started with the code and
 * Claude settings the server would start it with.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { daemonIdentity } from '../../src/process-daemon/daemon-identity.js';

function tree(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'daemon-identity-'));
  fs.mkdirSync(path.join(dir, 'daemon'));
  fs.mkdirSync(path.join(dir, 'shared'));
  fs.writeFileSync(path.join(dir, 'daemon', 'index.ts'), "import { a } from './a.js';\nimport { AppError, type Session } from '../shared/index.js';\nimport type {\n  T,\n} from '../shared/types.js';\nawait import('../shared/b.js');\nthrow new AppError(a);\n");
  fs.writeFileSync(path.join(dir, 'shared', 'types.ts'), 'export type T = 1;\n');
  fs.writeFileSync(path.join(dir, 'daemon', 'a.ts'), 'export const a = 1;\n');
  fs.writeFileSync(path.join(dir, 'shared', 'b.ts'), 'export const b = 1;\n');
  // Like src/types/index.ts: mostly types, with a class the daemon needs and the defaults it reads.
  fs.writeFileSync(path.join(dir, 'shared', 'index.ts'), "export * from './config.js';\nexport interface Session {\n  id: string;\n}\nexport class AppError extends Error {\n  constructor(public code: number) { super('failed'); }\n}\n");
  fs.writeFileSync(path.join(dir, 'shared', 'config.ts'), 'export interface Config { port: number }\nexport const DEFAULTS: Config = { port: 1 };\n');
  fs.writeFileSync(path.join(dir, 'shared', 'unrelated.ts'), 'export const c = 1;\n');
  return dir;
}

describe('daemon identity', () => {
  it('changes with any file the daemon loads and with the settings env, and nothing else', () => {
    const dir = tree();
    const entry = path.join(dir, 'daemon', 'index.ts');
    const base = daemonIdentity(entry, { A: '1' });

    fs.appendFileSync(path.join(dir, 'shared', 'unrelated.ts'), '// edit\n');
    fs.appendFileSync(path.join(dir, 'shared', 'types.ts'), 'export type U = 2;\n');
    expect(daemonIdentity(entry, { A: '1' })).toBe(base);

    expect(daemonIdentity(entry, { A: '2' })).not.toBe(base);

    fs.appendFileSync(path.join(dir, 'shared', 'b.ts'), 'export const d = 1;\n');
    expect(daemonIdentity(entry, { A: '1' })).not.toBe(base);
  });

  it('stays the same when only types or comments change in a file the daemon loads', () => {
    const dir = tree();
    const entry = path.join(dir, 'daemon', 'index.ts');
    const base = daemonIdentity(entry, {});
    const edit = (file: string, from: string, to: string) => {
      const target = path.join(dir, 'shared', file);
      const text = fs.readFileSync(target, 'utf8');
      expect(text).toContain(from);
      fs.writeFileSync(target, text.replace(from, to));
      return daemonIdentity(entry, {});
    };

    // The edit that stopped every agent on 24 Dec 2026: one optional field on an interface.
    expect(edit('index.ts', 'id: string;', 'id: string;\n  unarchived_at?: string; // when it came back')).toBe(base);
    expect(edit('config.ts', 'port: number', 'port: number; host?: string')).toBe(base);

    const changed = [
      edit('index.ts', "super('failed')", "super('failed again')"),
      edit('config.ts', '{ port: 1 }', '{ port: 2 }'),
      edit('index.ts', 'export class', "export const added = 1;\nexport class"),
    ];
    expect(new Set([base, ...changed]).size).toBe(4);
  });

  it('compares a build file by file, as it is', () => {
    const dir = tree();
    const entry = path.join(dir, 'daemon', 'index.js');
    fs.writeFileSync(entry, "import './a.js';\n");
    fs.writeFileSync(path.join(dir, 'daemon', 'a.js'), 'export const a = 1;\n');
    const base = daemonIdentity(entry, {});
    fs.writeFileSync(path.join(dir, 'daemon', 'a.js'), 'export const a = 2;\n');
    expect(daemonIdentity(entry, {})).not.toBe(base);
  });
});
