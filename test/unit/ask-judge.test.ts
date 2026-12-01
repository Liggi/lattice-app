/**
 * The cold-read judge on an open-ended card (`--kind info` or `access`, no
 * options): S2 and S3 are about options, so they may be n/a; every other
 * item is still judged.
 */

import { describe, expect, it } from 'vitest';
import type Anthropic from '@anthropic-ai/sdk';
import { judgeCard, judgeSchema, renderJudgeCard, type JudgeCard } from '../../src/services/sessions/ask-judge.js';

const openEnded: JudgeCard = {
  question: 'Which address should signup email come from?',
  options: [],
  meta: { requestKind: 'info', context: ['Signup emails start going out next week.'] },
};

type ItemSchema = { properties: { answer: { enum: string[] } } };
const enumOf = (openEndedCard: boolean, id: string) => ((judgeSchema(openEndedCard).properties as Record<string, ItemSchema>)[id]).properties.answer.enum;

describe('ask judge on an open-ended card', () => {
  it('allows n/a on S2 and S3 only when the card has no options', () => {
    expect(enumOf(true, 'S2')).toEqual(['yes', 'no', 'n/a']);
    expect(enumOf(true, 'S3')).toEqual(['yes', 'no', 'n/a']);
    expect(enumOf(false, 'S2')).toEqual(['yes', 'no']);
    expect(enumOf(false, 'S3')).toEqual(['yes', 'no']);
    for (const id of ['O1', 'O2', 'O3', 'A1', 'A3', 'S1']) expect(enumOf(true, id)).toEqual(['yes', 'no']);
    expect(judgeSchema(true).required).toContain('cold_readable');
  });

  it('shows the judge that the card has no options and tells it how to answer', async () => {
    expect(renderJudgeCard(openEnded)).toContain('Options: none (an open-ended request: the reader answers in their own words)');
    let request: { messages: Array<{ content: Array<{ type: string; text?: string }> }>; output_config: { format: { schema: unknown } } } | null = null;
    const answers = Object.fromEntries(['O1', 'O2', 'O3', 'A1', 'A2', 'A3', 'S1', 'S2', 'S3'].map((id) => [id, {
      evidence: id, answer: id === 'A1' ? 'no' : id === 'A2' || id === 'S2' || id === 'S3' ? 'n/a' : 'yes',
    }]));
    const client = { messages: { create: async (body: typeof request) => {
      request = body;
      return {
        content: [{ type: 'text', text: JSON.stringify({ knowledge_needed: { what: 'little', level: 'low' }, ...answers, cold_readable: 'yes' }) }],
        stop_reason: 'end_turn',
        usage: { input_tokens: 10, output_tokens: 10 },
      };
    } } } as unknown as Anthropic;
    const verdict = await judgeCard(client, openEnded);
    expect(request!.messages[0].content[0].text).toContain('Answer n/a for S2 and S3, and judge every other item as usual.');
    expect(request!.output_config.format.schema).toEqual(judgeSchema(true));
    expect(verdict).toMatchObject({ pass: true, items: { S2: 'n/a', S3: 'n/a', O1: 'yes', S1: 'yes' } });
  });
});
