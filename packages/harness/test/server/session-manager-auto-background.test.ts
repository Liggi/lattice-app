import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { SessionManager } from '../../src/server/session-manager.js'
import { FakeAdapter } from '../helpers/fake-process.js'
import { INIT_EVENT, TEXT_ASSISTANT, RESULT_SUCCESS } from '../helpers/fixtures.js'
import {
  deriveBackgroundTaskStates,
  deriveUnfinishedTasks,
  hasRunningBackgroundTasks,
} from '../../src/protocol/derive.js'

// What Claude sends for a foreground Bash that outruns its 600s timeout: the
// task, a status-less patch marking it backgrounded, then the tool_result.
const BASH_ASSISTANT = {
  type: 'assistant',
  message: {
    id: 'msg_bash', type: 'message', role: 'assistant', model: 'claude-opus-4-20250514',
    content: [{ type: 'tool_use', id: 'toolu_slow', name: 'Bash', input: { command: './export-report.sh', timeout: 600000 } }],
    stop_reason: 'tool_use', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 },
  },
  parent_tool_use_id: null,
  session_id: 'abc-123',
}
const SLOW_TASK_STARTED = {
  type: 'system', subtype: 'task_started', task_id: 'bslow0001', tool_use_id: 'toolu_slow',
  description: 'Export the report', task_type: 'local_bash', session_id: 'abc-123',
}
const SLOW_TASK_BACKGROUNDED = {
  type: 'system', subtype: 'task_updated', task_id: 'bslow0001', patch: { is_backgrounded: true }, session_id: 'abc-123',
}
const SLOW_RESULT = {
  type: 'user',
  message: {
    role: 'user',
    content: [{
      type: 'tool_result',
      tool_use_id: 'toolu_slow',
      content: 'Command did not complete within its 600s timeout and was moved to the background (ID: bslow0001). Output is being written to: /tmp/claude/tasks/bslow0001.output',
    }],
  },
  session_id: 'abc-123',
}
const SLOW_TASK_COMPLETED = {
  type: 'system', subtype: 'task_updated', task_id: 'bslow0001', patch: { status: 'completed', end_time: 1 }, session_id: 'abc-123',
}

let adapter: FakeAdapter
let manager: SessionManager

beforeEach(() => {
  vi.useFakeTimers()
  adapter = new FakeAdapter()
  manager = new SessionManager(adapter)
})

afterEach(() => {
  vi.useRealTimers()
})

async function runUntilBackgrounded() {
  await manager.start('s1', { prompt: 'run the usage query' })
  const fake = adapter.latest
  for (const line of [INIT_EVENT, BASH_ASSISTANT, SLOW_TASK_STARTED, SLOW_TASK_BACKGROUNDED, SLOW_RESULT, TEXT_ASSISTANT, RESULT_SUCCESS]) {
    fake.emitLine(JSON.stringify(line))
  }
  await vi.advanceTimersByTimeAsync(0)
  return fake
}

describe('SessionManager — a command Claude moved to the background past its timeout', () => {
  it('keeps the task running after the turn ends', async () => {
    await runUntilBackgrounded()
    const events = manager.getLog('s1')!.all()

    const synthetic = events.filter((e) => e.type === 'task:updated' && !e.meta?.rawType)
    expect(synthetic).toEqual([])
    expect(hasRunningBackgroundTasks(events)).toBe(true)
    expect(deriveUnfinishedTasks(events)).toEqual([
      { taskId: 'bslow0001', taskType: 'local_bash', description: 'Export the report' },
    ])
    expect(deriveBackgroundTaskStates(events)).toEqual({ toolu_slow: 'running' })
  })

  it('finishes the task when Claude reports its status', async () => {
    const fake = await runUntilBackgrounded()
    fake.emitLine(JSON.stringify(SLOW_TASK_COMPLETED))
    await vi.advanceTimersByTimeAsync(0)
    const events = manager.getLog('s1')!.all()

    expect(hasRunningBackgroundTasks(events)).toBe(false)
    expect(deriveUnfinishedTasks(events)).toEqual([])
    expect(deriveBackgroundTaskStates(events)).toEqual({ toolu_slow: 'finished' })
  })
})
