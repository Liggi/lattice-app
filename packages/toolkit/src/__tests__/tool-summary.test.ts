import { describe, expect, it } from 'vitest';
import { emptyToolCallCounts, summariseToolCalls, tallyToolCall, toolCallHint, toolCallKind } from '../utils/tool-summary';

describe('tool summary', () => {
  it('sorts calls by tool name', () => {
    expect(toolCallKind('Bash')).toBe('command');
    expect(toolCallKind('exec_command')).toBe('command');
    expect(toolCallKind('Grep')).toBe('read');
    expect(toolCallKind('ApplyPatch')).toBe('edit');
    expect(toolCallKind('mcp__x__y')).toBe('other');
  });

  it('summarises a run of calls in one line', () => {
    const counts = emptyToolCallCounts();
    for (const name of ['Bash', 'Bash', 'Read', 'Edit', 'Agent']) tallyToolCall(counts, name);
    expect(summariseToolCalls(counts)).toBe('Ran 2 commands, read 1 file, edited 1 file, 1 other tool call');
  });

  it('says reasoning for thinking alone, and worked for nothing', () => {
    expect(summariseToolCalls({ ...emptyToolCallCounts(), thinking: 2 })).toBe('Reasoning');
    expect(summariseToolCalls(emptyToolCallCounts())).toBe('Worked');
  });

  it('gives a command its first line, inside a login-shell wrapper', () => {
    expect(toolCallHint('Bash', { command: 'git status\ngit log' })).toBe('git status');
    expect(toolCallHint('exec_command', { command: ['/bin/zsh', '-lc', "'pnpm test'"] })).toBe('pnpm test');
    expect(toolCallHint('Bash', {})).toBe('Bash');
  });

  it('gives other calls their path or pattern', () => {
    expect(toolCallHint('Read', { file_path: '/a/b.ts' })).toBe('Read /a/b.ts');
    expect(toolCallHint('Grep', { pattern: 'foo' })).toBe('Grep foo');
    expect(toolCallHint('Agent', undefined)).toBe('Agent');
  });
});
