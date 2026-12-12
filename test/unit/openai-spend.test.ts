import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { estimateOpenAISpend, openAIRequestUsd } from '../../src/services/infrastructure/openai-spend.js';

const astra = 'gpt-6.3-astra';
const usage = { input_tokens: 100_000, cached_input_tokens: 50_000, cache_write_input_tokens: 30_000, output_tokens: 10_000 };

describe('OpenAI API prices', () => {
  it('splits the full input into new, cached and written tokens and charges output once', () => {
    expect(openAIRequestUsd(astra, usage, false)).toBeCloseTo(0.16 + 0.02 + 0.30 + 0.40);
    expect(openAIRequestUsd(astra, usage, true)).toBeCloseTo(1.76);
  });

  it('applies long-context rates to the entire request only above 272k input tokens', () => {
    expect(openAIRequestUsd(astra, { ...usage, input_tokens: 272_000 }, false)).toBeCloseTo(2.256);
    expect(openAIRequestUsd(astra, { ...usage, input_tokens: 272_001 }, false)).toBeCloseTo(4.312016, 6);
  });

  it('does not silently price unrecognised models or impossible counts', () => {
    expect(openAIRequestUsd('other', usage, false)).toBeNull();
    expect(openAIRequestUsd(astra, { ...usage, cached_input_tokens: 99_000 }, false)).toBeNull();
    expect(openAIRequestUsd(astra, { ...usage, output_tokens: -2 }, false)).toBeNull();
  });
});

describe('OpenAI spend in Lattice', () => {
  let db: Database.Database;
  let index: Database.Database;
  let home: string;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'lattice-spend-'));
    mkdirSync(join(home, 'sessions'));
    db = new Database(':memory:');
    db.exec(`CREATE TABLE conversation_segments (conversation_id TEXT, provider TEXT, provider_session_id TEXT, model TEXT);
             CREATE TABLE conversations (conversation_id TEXT, service_tier TEXT);
             INSERT INTO conversations VALUES ('standard', NULL), ('fast', 'priority');`);
    index = new Database(join(home, 'state_5.sqlite'));
    index.exec('CREATE TABLE threads (id TEXT PRIMARY KEY, model_provider TEXT, rollout_path TEXT, tokens_used INTEGER)');
  });

  afterEach(() => {
    index.close();
    db.close();
    rmSync(home, { recursive: true, force: true });
  });

  function link(id: string, conversation = 'standard') {
    db.prepare("INSERT INTO conversation_segments VALUES (?, 'codex', ?, ?)").run(conversation, id, astra);
  }

  const context = (model: string) => JSON.stringify({ type: 'turn_context', payload: { model } }) + '\n';
  const count = (running: number) => JSON.stringify({ type: 'event_msg', payload: {
    type: 'token_count', info: { total_token_usage: { total_tokens: running }, last_token_usage: usage },
  } }) + '\n';

  function receipt(id: string, provider = 'openai_api', folder = 'sessions') {
    const file = join(home, folder, `rollout-${id}.jsonl`);
    writeFileSync(file, context(astra) + count(110_000));
    index.prepare('INSERT INTO threads VALUES (?, ?, ?, ?)').run(id, provider, file, 110_000);
    return file;
  }

  it('counts each API request, not the final context, and updates before the turn ends', async () => {
    link('thread');
    link('thread');
    const file = receipt('thread');
    appendFileSync(file, count(110_000) + count(220_000));
    expect(await estimateOpenAISpend(db, home, true)).toMatchObject({ usd: 1.76, limitUsd: null, incomplete: false });
    expect(await estimateOpenAISpend(db, home, true, 250)).toMatchObject({ usd: 1.76, limitUsd: 250, incomplete: false });
    appendFileSync(file, context('gpt-6-astra') + count(330_000));
    expect((await estimateOpenAISpend(db, home, true))?.usd).toBeCloseTo(1.76 + 1.125);
  });

  it('includes the configured API provider and Fast tier but excludes ChatGPT, pending and unrelated CLI threads', async () => {
    link('platform', 'fast');
    receipt('platform', 'openai_platform');
    link('plan');
    receipt('plan', 'openai');
    link('pending-start');
    receipt('standalone');
    expect(await estimateOpenAISpend(db, home, false)).toEqual({ usd: 1.76, limitUsd: null, incomplete: false });
  });

  it('keeps previously priced requests while a new log record is only partially written', async () => {
    link('active');
    const file = receipt('active');
    const next = count(220_000);
    appendFileSync(file, next.slice(0, -10));
    expect(await estimateOpenAISpend(db, home, true)).toMatchObject({ usd: 0.88, incomplete: true });
    appendFileSync(file, next.slice(-10));
    expect(await estimateOpenAISpend(db, home, true)).toMatchObject({ usd: 1.76, incomplete: false });
  });

  it('distinguishes no spend from missing evidence and never follows paths outside the session roots', async () => {
    expect(await estimateOpenAISpend(db, home, false)).toBeUndefined();
    expect(await estimateOpenAISpend(db, home, true)).toEqual({ usd: 0, limitUsd: null, incomplete: false });
    link('missing');
    link('outside');
    receipt('outside', 'openai_api', '.');
    expect(await estimateOpenAISpend(db, home, true)).toMatchObject({ usd: null, incomplete: true });
    link('valid');
    receipt('valid');
    expect(await estimateOpenAISpend(db, home, true)).toMatchObject({ usd: 0.88, incomplete: true });
  });
});
