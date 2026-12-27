/**
 * A server started on copied session data runs none of it. The copy carries
 * its unread inbox with it, and on 2026-12-24 a private test server delivered
 * a copied worker's inbox to a real agent, once per restart.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Database from 'better-sqlite3';
import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseProvider } from '../../src/services/infrastructure/database-provider.js';
import { SessionInfoService } from '../../src/services/sessions/session-info-service.js';
import { ConversationService } from '../../src/services/sessions/conversation-service.js';
import { CONFIG_DIR_NAME } from '../../src/utils/constants.js';
import { __resetTurnAdmissionForTests } from '../../src/services/sessions/turn-admission.js';

vi.mock('../../src/harness/setup.js', () => ({ getHarnessSessionManager: () => null }));
vi.mock('../../src/services/infrastructure/config-service.js', () => ({
  ConfigService: { getInstance: () => ({ getConfig: () => ({ server: { host: '127.0.0.1', port: 3999 } }) }) },
}));

const inbox = await import('../../src/services/sessions/session-inbox.js');

let root: string;
let sent: string[];

const databaseIn = (dir: string) => join(dir, CONFIG_DIR_NAME, 'session-info.db');

function closeStore(): void {
  ConversationService.resetInstance();
  DatabaseProvider.resetInstance();
}

/** What a server start does with the store in `dir`: open it, then deliver what is unread. */
async function startOn(dir: string): Promise<void> {
  closeStore();
  mkdirSync(join(dir, CONFIG_DIR_NAME), { recursive: true });
  await new SessionInfoService(dir).initialize();
  await inbox.drainAllInboxes();
}

function newConversation(): string {
  return ConversationService.getInstance().createConversation({
    workingDirectory: '/tmp', provider: 'claude', providerSessionId: 'made-up',
  }).conversationId;
}

const queue = (sessionId: string) => inbox.enqueueInboxItem({ sessionId, source: 'agent', text: 'made-up message' });

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'copied-store-')));
  sent = [];
  __resetTurnAdmissionForTests();
  vi.stubGlobal('fetch', async (url: string) => {
    sent.push(url.split('/').at(-2)!);
    return new Response(JSON.stringify({ ok: true, readSeq: 1 }), { status: 200 });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  closeStore();
  rmSync(root, { recursive: true, force: true });
});

describe('a server started on copied session data', () => {
  const at = (name: string) => join(root, name);
  const owner = (id: string) => ConversationService.getInstance().otherDataFolder(id);

  async function conversationWithUnread(): Promise<string> {
    await startOn(at('original'));
    const id = newConversation();
    queue(id);
    return id;
  }

  async function copyDatabase(from: string, to: string): Promise<void> {
    closeStore();
    mkdirSync(join(at(to), CONFIG_DIR_NAME), { recursive: true });
    const db = new Database(databaseIn(at(from)));
    await db.backup(databaseIn(at(to)));
    db.close();
  }

  it('leaves a copied inbox unread at every start, and still runs its own conversations', async () => {
    const copied = await conversationWithUnread();
    await copyDatabase('original', 'copy');

    await startOn(at('copy'));
    await startOn(at('copy'));
    expect(sent).toEqual([]);
    expect(inbox.unreadInboxItems(copied)).toMatchObject([{ attempts: 0, last_error: null }]);
    expect(owner(copied)).toBe(join(at('original'), CONFIG_DIR_NAME));

    const own = newConversation();
    queue(own);
    await startOn(at('copy'));
    expect(sent).toEqual([own]);

    sent.length = 0;
    await startOn(at('original'));
    expect(sent).toEqual([copied]);
  });

  it('does the same for rows copied into a store of its own, whatever is queued for them there', async () => {
    const copied = await conversationWithUnread();
    const row = DatabaseProvider.getInstance().getDb()
      .prepare('SELECT * FROM conversations WHERE conversation_id = ?').get(copied) as Record<string, unknown>;
    await startOn(at('copy'));
    const columns = Object.keys(row);
    DatabaseProvider.getInstance().getDb()
      .prepare(`INSERT INTO conversations (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`)
      .run(...Object.values(row));
    queue(copied);

    await startOn(at('copy'));
    expect(sent).toEqual([]);
  });

  it('follows a renamed folder, and runs neither a copy made before the rename nor one made after', async () => {
    const id = await conversationWithUnread();
    await copyDatabase('original', 'copied-before');
    renameSync(at('original'), at('renamed'));

    await startOn(at('renamed'));
    expect(sent).toEqual([id]);
    queue(id);
    await copyDatabase('renamed', 'copied-after');

    sent.length = 0;
    await startOn(at('copied-before'));
    await startOn(at('copied-after'));
    expect(sent).toEqual([]);
    expect(owner(id)).toBe(join(at('renamed'), CONFIG_DIR_NAME));
    await startOn(at('renamed'));
    expect(sent).toEqual([id]);
  });

  it('takes over data moved from another disk only when told, and not while the original is there', async () => {
    const id = await conversationWithUnread();
    await copyDatabase('original', 'other-disk');
    await startOn(at('other-disk'));
    expect(() => ConversationService.getInstance().claimMovedData()).toThrow('their data folder is still at');

    closeStore();
    rmSync(at('original'), { recursive: true });
    await startOn(at('other-disk'));
    expect(sent).toEqual([]);

    ConversationService.getInstance().claimMovedData();
    await startOn(at('other-disk'));
    expect(sent).toEqual([id]);
  });

  it('carries on after its folder is restored in place, and with conversations from before the record', async () => {
    const id = await conversationWithUnread();
    await copyDatabase('original', 'backup');
    rmSync(at('original'), { recursive: true });
    renameSync(at('backup'), at('original'));
    await startOn(at('original'));
    expect(sent).toEqual([id]);

    queue(id);
    closeStore();
    const db = new Database(databaseIn(at('original')));
    db.exec('ALTER TABLE conversations DROP COLUMN data_folder; ALTER TABLE conversations DROP COLUMN data_folder_id');
    db.close();
    await startOn(at('original'));
    expect(sent).toEqual([id, id]);
  });
});
