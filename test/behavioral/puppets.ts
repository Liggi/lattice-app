/**
 * Agents that do only what a test tells them to, in the lines the real Claude
 * CLI writes. Start the server with TEST_AGENTS=puppets, then
 * `POST /api/test/act/:sessionId` has one take a step.
 */
import type { ProcessAdapter, ProcessHandle, SpawnConfig, SteerOutcome, SteerRequest } from '@liggi/agent-ui-harness/server';

const MODEL = 'claude-opus-5-6';
const USAGE = { input_tokens: 900, output_tokens: 40, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };

/** One step: taking in what it was sent, a tool call, some words, the end of the turn, or several of those in that order. */
export interface PuppetStep {
  /** Takes in the messages sent to it during its turn, which wait above the composer until then. */
  read?: boolean;
  /** Turns away what it is sent from now on, during its turn or after it, with this as the reason. */
  refuse?: string;
  tool?: string;
  input?: unknown;
  /** Leaves the tool call running until a step with `back`. */
  open?: boolean;
  back?: boolean;
  /** What the calls it finishes with came to. */
  output?: string;
  say?: string;
  /** What it says next goes on from this, in the same message, as Codex's words arrive. */
  more?: boolean;
  end?: boolean;
}

export const puppets = new Map<string, Puppet>();
let made = 0;

class Puppet implements ProcessHandle {
  alive = true;
  readonly pid = undefined;
  /** What it was started with, all of it: the preamble and the first message. */
  readonly told: string;
  /** Everything sent to it since, as it reached it. */
  readonly heard: string[] = [];
  readonly processId = `puppet-${Date.now()}-${made++}`;
  private readonly session: string;
  private readonly lines: string[] = [];
  private readonly running: string[] = [];
  private readonly unread: SteerRequest[] = [];
  private wake: (() => void) | null = null;
  private refusal: string | undefined;
  private count = 0;
  private going = false;
  private finish!: (exit: { code: number; signal?: string }) => void;
  readonly exited = new Promise<{ code: number; signal?: string }>((resolve) => { this.finish = resolve; });

  constructor({ prompt, extra, cwd, resume }: SpawnConfig) {
    this.told = prompt;
    this.session = resume && !resume.startsWith('pending-') ? resume : `puppet-session-${made}`;
    puppets.set(String(extra?.sessionId), this);
    this.line({ type: 'system', subtype: 'init', cwd, tools: ['Read', 'Edit', 'Bash', 'Grep'], mcp_servers: [], model: MODEL, permissionMode: 'bypassPermissions' });
  }

  readonly stdout: AsyncIterable<string> = {
    [Symbol.asyncIterator]: () => ({
      next: async (): Promise<IteratorResult<string>> => {
        while (this.lines.length === 0 && this.alive) await new Promise<void>((resolve) => { this.wake = resolve; });
        const value = this.lines.shift();
        return value === undefined ? { value: undefined as never, done: true } : { value, done: false };
      },
    }),
  };

  act({ read, refuse, tool, input, open, back, output, say, more, end }: PuppetStep): void {
    if (read) for (const message of this.unread.splice(0)) message.onStage?.({ kind: 'incorporated', where: 'mid-turn', evidence: 'the test had it read' });
    if (refuse) this.refusal = refuse;
    if (tool) this.call(tool, input ?? {});
    if (back || (tool && !open)) this.answerCalls(output);
    if (say) this.message([{ type: 'text', text: say }], 'end_turn', more);
    if (end) this.line({ type: 'result', subtype: 'success', is_error: false, duration_ms: 1000, duration_api_ms: 900, num_turns: 1, result: '', usage: USAGE });
  }

  private line(event: Record<string, unknown>): void {
    this.lines.push(JSON.stringify({ session_id: this.session, ...event }));
    this.wake?.();
  }

  private message(content: unknown[], stopReason: string, more = false): void {
    if (!this.going) this.count++;
    this.going = more;
    this.line({ type: 'assistant', message: { id: `msg_${this.processId}_${this.count}`, type: 'message', role: 'assistant', model: MODEL, content, stop_reason: stopReason, stop_sequence: null, usage: USAGE } });
  }

  private call(name: string, input: unknown): void {
    const id = `toolu_${this.processId}_${this.count}`;
    this.running.push(id);
    this.message([{ type: 'tool_use', id, name, input }], 'tool_use');
  }

  private answerCalls(output = 'Done'): void {
    for (const id of this.running.splice(0)) {
      this.line({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: output }] } });
    }
  }

  /** It hears nothing: the test decides what it does next. */
  write(input: string): void {
    if (this.refusal) throw new Error(this.refusal);
    this.heard.push(input.trimEnd());
  }

  async steer(request: SteerRequest): Promise<SteerOutcome> {
    if (this.refusal) return { status: 'rejected', reason: this.refusal };
    request.onStage?.({ kind: 'handed-over' });
    request.onStage?.({ kind: 'accepted', late: false });
    this.heard.push(request.input.trimEnd());
    this.unread.push(request);
    return { status: 'accepted' };
  }

  signal(sig: NodeJS.Signals): void {
    if (!this.alive) return;
    if (sig === 'SIGINT') { this.act({ end: true }); return; }
    this.alive = false;
    this.wake?.();
    this.finish({ code: sig === 'SIGKILL' ? 1 : 0, signal: sig });
  }
}

export class PuppetAdapter implements ProcessAdapter {
  async spawn(config: SpawnConfig): Promise<ProcessHandle> { return new Puppet(config); }
}
