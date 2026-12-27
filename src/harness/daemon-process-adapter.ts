/**
 * DaemonProcessAdapter — bridges Lattice's daemon IPC to harness's ProcessAdapter interface.
 *
 * The daemon owns Claude PTY processes. This adapter translates between:
 * - Daemon IPC events (claude-message, process-closed, etc.)
 * - Harness ProcessHandle (stdout AsyncIterable, write, signal, exited)
 *
 * Key insight: the daemon's `claude-message.data.message` IS the raw Claude CLI JSON
 * (system/init, assistant, user, result types) — exactly what harness's normalizeClaude expects.
 * So we re-serialize it as a JSON line and push it through stdout.
 */

import { randomUUID } from 'crypto';
import type { ProcessAdapter, ProcessHandle, SpawnConfig, SteerOutcome, SteerRequest } from '@liggi/agent-ui-harness/server';
import type { ProcessManagerClient } from '../process-daemon/process-manager-client.js';
import type { ClaudeMessageEventData, ProcessClosedEventData } from '../process-daemon/types.js';
import type { ConversationConfig } from '../types/index.js';
import { createLogger } from '../services/infrastructure/logger.js';
import { buildUserContent, commandStartFromExtra, parseAttachmentBlocks } from './attachment-blocks.js';
import { ClaudeSteerTracker } from './claude-steer-tracker.js';

const logger = createLogger('DaemonProcessAdapter');

export class DaemonProcessAdapter implements ProcessAdapter {
  /** StreamingIds spawned by the harness — used to gate old-pathway message persistence. */
  readonly managedStreamingIds = new Set<string>();

  constructor(
    private client: ProcessManagerClient,
    private isCoordinator: (conversationId: string) => boolean = () => false,
    private claudeEffort: (conversationId: string) => string | undefined = () => undefined,
  ) {}

  async spawn(config: SpawnConfig): Promise<ProcessHandle> {
    const commandStart = commandStartFromExtra(config.extra);
    // Map harness SpawnConfig to Lattice ConversationConfig
    const daemonConfig: ConversationConfig & { resumedSessionId?: string } = {
      initialPrompt: config.prompt.slice(commandStart),
      workingDirectory: config.cwd ?? process.cwd(),
      resumedSessionId: config.resume,
      ...(config.env ? { envOverrides: config.env } : {}),
    };

    // Pass through extra args as model/permissionMode/effort if present.
    // An explicit `--effort=` (empty value) resets to CLI default instead of
    // re-reading a previous segment effort.
    const extra = config.args ?? [];
    let explicitEffortArg = false;
    for (const arg of extra) {
      if (arg.startsWith('--model=')) {
        daemonConfig.model = arg.slice('--model='.length);
      }
      if (arg.startsWith('--permission-mode=')) {
        daemonConfig.permissionMode = arg.slice('--permission-mode='.length);
      }
      if (arg.startsWith('--effort=')) {
        explicitEffortArg = true;
        const effortVal = arg.slice('--effort='.length);
        if (effortVal) daemonConfig.effort = effortVal;
      }
    }

    // Adapter-specific fields from SpawnConfig.extra
    if (config.extra?.systemPrompt) {
      daemonConfig.systemPrompt = config.extra.systemPrompt as string;
    }
    const conversationId = config.extra?.sessionId;
    if (typeof conversationId === 'string') {
      daemonConfig.conversationId = conversationId;
      if (this.isCoordinator(conversationId)) daemonConfig.coordinator = true;
      if (!explicitEffortArg) {
        const effort = this.claudeEffort(conversationId);
        if (effort) daemonConfig.effort = effort;
      }
    }
    // Spawn-time attachments reach the daemon as ConversationConfig.initialContent,
    // which process-daemon merges into the CLI's first stdin message. Callers spell
    // them either way: `initialContent` (the resume/inject routes) or `attachments`
    // (the harness-wide key the SDK adapter and input:sent event use). Server
    // text in front of a command goes the same way, as the block before it.
    const spawnAttachments = (config.extra?.initialContent ?? config.extra?.attachments) as ConversationConfig['initialContent'];
    if (spawnAttachments || commandStart) {
      daemonConfig.initialContent = [
        ...(spawnAttachments ?? []),
        ...(commandStart ? [{ type: 'text' as const, text: config.prompt.slice(0, commandStart) }] : []),
      ];
    }

    // Session-index injection intentionally disabled (2026-05-30): the
    // "Past Lattice sessions" block was a large always-on addition to every
    // system prompt, paid in cache-recreation on every (re)spawn. Summaries
    // are still generated and remain queryable on demand via the `lattice`
    // CLI / UI. Re-enable by restoring buildSystemPromptIndexBlock() here.

    const earlyMessages: ClaudeMessageEventData[] = [];
    const earlyClosed: ProcessClosedEventData[] = [];
    const earlyErrors: Array<{ streamingId: string; error: string }> = [];

    const captureMessage = (data: ClaudeMessageEventData) => {
      earlyMessages.push(data);
    };
    const captureClosed = (data: ProcessClosedEventData) => {
      earlyClosed.push(data);
    };
    const captureError = (data: { streamingId: string; error: string }) => {
      earlyErrors.push(data);
    };

    this.client.on('claude-message', captureMessage);
    this.client.on('process-closed', captureClosed);
    this.client.on('process-error', captureError);

    try {
      // Spawn optimistically — returns streamingId immediately,
      // system init arrives via events. Keep the early capture listeners
      // attached until the ProcessHandle listeners are installed so fast
      // child output cannot fall between the optimistic response and stdout
      // subscription.
      const { streamingId } = await this.client.startConversationOptimistic(daemonConfig);
      this.managedStreamingIds.add(streamingId);
      logger.info('Daemon spawn returned', { streamingId });

      return createProcessHandle(this.client, streamingId, {
        earlyMessages: earlyMessages.filter((data) => data.streamingId === streamingId),
        earlyClosed: earlyClosed.find((data) => data.streamingId === streamingId),
        earlyError: earlyErrors.find((data) => data.streamingId === streamingId),
      });
    } finally {
      this.client.removeListener('claude-message', captureMessage);
      this.client.removeListener('process-closed', captureClosed);
      this.client.removeListener('process-error', captureError);
    }
  }

  /**
   * A handle on a process a previous server spawned, which the daemon kept
   * running. Its listeners are in place before the attach request goes out,
   * so the events it missed, which the daemon sends after its answer, reach
   * the handle in order; take the handle over in the same tick. A failed
   * attach ends the handle as a failed process.
   */
  attach(streamingId: string): { handle: AttachableHandle; attached: Promise<void> } {
    const handle = createProcessHandle(this.client, streamingId);
    this.managedStreamingIds.add(streamingId);
    const attached = this.client.attach(streamingId).then(({ replayed, dropped }) => {
      logger.info('Attached to a process a previous server ran', { streamingId, replayed, dropped });
    }, (err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      logger.error('Could not attach to a process a previous server ran', new Error(message), { streamingId });
      handle.fail(message);
    });
    return { handle, attached };
  }
}

type AttachableHandle = ProcessHandle & {
  fail(error: string): void;
  /** What the process's system/init advertised, as a previous server stored it. */
  learnCapabilities(capabilities: string[]): void;
};

function createProcessHandle(
  client: ProcessManagerClient,
  streamingId: string,
  initial?: {
    earlyMessages?: ClaudeMessageEventData[];
    earlyClosed?: ProcessClosedEventData;
    earlyError?: { streamingId: string; error: string };
  },
): AttachableHandle {
  let alive = true;
  // Reads the CLI's receipts for steered messages off the same frames the
  // harness parses; every frame, buffered or live, passes through it first.
  const tracker = new ClaudeSteerTracker(streamingId);

  const exitResolvers: {
    resolve: (value: { code: number; signal?: string; lost?: boolean }) => void;
  }[] = [];

  const exited = new Promise<{ code: number; signal?: string; lost?: boolean }>((resolve) => {
    exitResolvers.push({ resolve });
  });

  // stdout: yields JSON lines from daemon claude-message events
  const stdout = createStdoutIterable(
    client,
    streamingId,
    () => !alive,
    (message) => tracker.observe(message),
    initial?.earlyMessages?.map((data) => data.message),
  );

  // Listen for process-closed to mark dead and resolve exited
  const onProcessClosed = (data: ProcessClosedEventData) => {
    if (data.streamingId !== streamingId) return;
    alive = false;
    tracker.close();
    const unsaved = transcriptNotSaved(data);
    if (unsaved) stdout.push(unsaved);
    stdout.terminate();
    client.removeListener('process-closed', onProcessClosed);
    client.removeListener('process-error', onProcessError);
    client.removeListener('daemon-disconnected', onDaemonDisconnected);
    void stdout.drained.then(() => {
      for (const r of exitResolvers) r.resolve({ code: data.code ?? 1 });
    });
  };

  const onProcessError = (data: { streamingId: string; error: string }) => {
    if (data.streamingId !== streamingId) return;
    alive = false;
    tracker.close();
    stdout.terminate();
    client.removeListener('process-closed', onProcessClosed);
    client.removeListener('process-error', onProcessError);
    client.removeListener('daemon-disconnected', onDaemonDisconnected);
    void stdout.drained.then(() => {
      for (const r of exitResolvers) r.resolve({ code: 1 });
    });
  };

  // The daemon went away, and this process with it; no process-closed will
  // come. Without this the session keeps writing to a process nobody runs.
  const onDaemonDisconnected = () => {
    if (!alive) return;
    alive = false;
    tracker.close();
    stdout.terminate();
    client.removeListener('process-closed', onProcessClosed);
    client.removeListener('process-error', onProcessError);
    client.removeListener('daemon-disconnected', onDaemonDisconnected);
    void stdout.drained.then(() => {
      for (const r of exitResolvers) r.resolve({ code: 1, lost: true });
    });
  };

  client.on('process-closed', onProcessClosed);
  client.on('process-error', onProcessError);
  client.on('daemon-disconnected', onDaemonDisconnected);

  if (initial?.earlyClosed) {
    onProcessClosed(initial.earlyClosed);
  } else if (initial?.earlyError) {
    onProcessError(initial.earlyError);
  }

  return {
    stdout,
    write(input: string, extra?: Record<string, unknown>) {
      if (!alive) return;
      // Input arrives with trailing \n from SessionManager.send(), strip it for daemon
      const trimmed = input.endsWith('\n') ? input.slice(0, -1) : input;
      // Composer attachments ride the same `extra` bag the SDK adapter reads.
      // The CLI's stdin format is the same Anthropic message shape the SDK
      // sends, so image/document blocks go over the wire unchanged.
      const parsed = parseAttachmentBlocks(extra?.attachments);
      if (!parsed.ok) {
        logger.error('Dropping malformed attachments on daemon write', new Error(parsed.error), { streamingId });
      }
      const attachments = parsed.ok ? parsed.blocks : [];
      // Claude CLI expects --input-format stream-json: each stdin line must be
      // a valid JSON object matching the Anthropic message format.
      const stdinMessage = JSON.stringify({
        type: 'user',
        message: {
          role: 'user',
          content: buildUserContent(trimmed, attachments, commandStartFromExtra(extra)),
        },
      });
      client.sendStdinMessage(streamingId, stdinMessage).catch((err) => {
        logger.error('Failed to write to daemon', { streamingId, error: String(err) });
      });
    },
    /**
     * Into the running turn, at the CLI's next input point, without touching
     * the tool it is in. The daemon acknowledging the stdin write is not the
     * CLI acknowledging receipt: only its `command_lifecycle` frame is, and
     * the tracker waits for that. A failed or lost daemon write after the
     * hand-off is `uncertain`, never a licence to send again.
     */
    steer(request: SteerRequest): Promise<SteerOutcome> {
      if (!alive) return Promise.resolve({ status: 'rejected', reason: 'Claude session is not running' });
      return tracker.steer(request, (message) => {
        client.sendStdinMessage(streamingId, JSON.stringify(message)).then((ok) => {
          if (!ok) logger.warn('Daemon refused the steered write; awaiting the CLI receipt decides', { streamingId, deliveryId: request.deliveryId });
        }).catch((err) => {
          logger.error('Failed to write steered message to daemon', { streamingId, deliveryId: request.deliveryId, error: String(err) });
        });
      });
    },
    signal(sig: NodeJS.Signals) {
      if (!alive) return;
      switch (sig) {
        case 'SIGINT':
          // "Cancel this turn" is the CLI's stdin interrupt request, not a
          // signal: CLI 2.1.282 ends the turn on SIGINT and then exits, so a
          // message written after the cancelled turn was lost (2026-09-25).
          // An unanswered request still escalates to SIGTERM in stop().
          client.sendStdinMessage(streamingId, JSON.stringify({
            type: 'control_request',
            request_id: `interrupt-${randomUUID()}`,
            request: { subtype: 'interrupt' },
          })).then((ok) => {
            if (!ok) logger.warn('Daemon refused the interrupt request', { streamingId });
          }).catch((err) => {
            logger.warn('Interrupt failed', { streamingId, error: String(err) });
          });
          break;
        case 'SIGTERM':
          client.stopConversation(streamingId).catch((err) => {
            logger.warn('Stop failed', { streamingId, error: String(err) });
          });
          break;
        case 'SIGKILL':
          client.forceKillConversation(streamingId).catch((err) => {
            logger.warn('Force kill failed', { streamingId, error: String(err) });
          });
          break;
        default:
          logger.warn('Unsupported signal', { sig, streamingId });
      }
    },
    exited,
    /** End the handle as if the process had failed; for a process that turned out not to be there. */
    fail(error: string) {
      onProcessError({ streamingId, error });
    },
    learnCapabilities(capabilities: string[]) {
      tracker.learnCapabilities(capabilities);
    },
    get alive() {
      return alive;
    },
    pid: undefined,
    processId: streamingId,
  };
}

/**
 * Claude's `session_writes_lost` frame, made from its error output. It sends
 * the frame itself only when it exits with 0 and the disk was full; after a
 * failed turn, or when it may not write to its folder, it says so only there
 * (2.1.353). When both come, SessionManager records the first.
 */
function transcriptNotSaved({ stderr, sessionId }: ProcessClosedEventData): Record<string, unknown> | null {
  const said = stderr && /^(?:Error|Warning): Claude Code (?:could not|couldn't) save [^\n]*this session's transcript[^\n]*/m.exec(stderr);
  if (!said) return null;
  return {
    type: 'system',
    subtype: 'session_writes_lost',
    error_code: /\((?:[^()]*, )?(E[A-Z]+)\)/.exec(said[0])?.[1],
    lost: ['transcript'],
    session_id: sessionId,
  };
}

/**
 * Creates an AsyncIterable<string> from daemon claude-message events.
 * Each yielded string is a JSON line (the raw CLI event re-serialized).
 */
function createStdoutIterable(
  client: ProcessManagerClient,
  streamingId: string,
  isDead: () => boolean,
  observe: (message: unknown) => void,
  initialMessages: unknown[] = [],
): AsyncIterable<string> & { push: (message: unknown) => void; terminate: () => void; drained: Promise<void> } {
  const queue: string[] = [];
  let waiter: (() => void) | null = null;
  let terminated = false;
  // Resolves once the reader has taken every frame that arrived before
  // terminate(), or stopped reading. The handle's `exited` waits for it, so
  // the harness records a run's end after the run's last output, not among it.
  let markDrained!: () => void;
  const drained = new Promise<void>((resolve) => { markDrained = resolve; });

  const push = (message: unknown): void => {
    observe(message);
    // Re-serialize the raw CLI JSON event as a line for the harness parser
    queue.push(JSON.stringify(message));
  };
  for (const message of initialMessages) push(message);

  const handler = (data: ClaudeMessageEventData) => {
    if (data.streamingId !== streamingId) return;
    push(data.message);
    if (waiter) {
      const w = waiter;
      waiter = null;
      w();
    }
  };

  client.on('claude-message', handler);

  const terminate = () => {
    if (terminated) return;
    terminated = true;
    client.removeListener('claude-message', handler);
    if (queue.length === 0) markDrained();
    if (waiter) {
      const w = waiter;
      waiter = null;
      w();
    }
  };

  const iterable: AsyncIterable<string> & { push: (message: unknown) => void; terminate: () => void; drained: Promise<void> } = {
    push,
    terminate,
    drained,
    [Symbol.asyncIterator]() {
      return {
        async next(): Promise<IteratorResult<string>> {
          while (queue.length === 0 && !terminated && !isDead()) {
            await new Promise<void>((resolve) => {
              waiter = resolve;
            });
          }
          if (queue.length > 0) {
            return { value: queue.shift()!, done: false };
          }
          markDrained();
          return { value: undefined as unknown as string, done: true };
        },
        async return(): Promise<IteratorResult<string>> {
          queue.length = 0;
          markDrained();
          return { value: undefined as unknown as string, done: true };
        },
      };
    },
  };

  return iterable;
}
