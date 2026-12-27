/** Counts a run's tests as they end, for Jobs in Lattice and for the other runs on this machine, and says when it is only waiting for a turn. */
import type { FullConfig, Reporter, Suite, TestCase } from '@playwright/test/reporter';
import { tellJob, Turns } from './turns';

const LOOK_MS = 2_000;

export default class Progress implements Reporter {
  private readonly turns = new Turns();
  private readonly id = process.env.CHECK_RUN!;
  private readonly ended = new Set<string>();
  private readonly failed = new Set<string>();
  private total = 0;
  private waiting = false;
  private timer: NodeJS.Timeout | undefined;

  printsToStdio(): boolean { return false; }

  onBegin(_config: FullConfig, suite: Suite): void {
    this.total = suite.allTests().length;
    this.count();
    this.timer = setInterval(() => { this.look(); }, LOOK_MS);
    this.timer.unref();
  }

  onTestEnd(test: TestCase): void {
    this.ended.add(test.id);
    if (test.outcome() === 'unexpected') this.failed.add(test.id);
    else this.failed.delete(test.id);
    this.count();
  }

  onEnd(): void { clearInterval(this.timer); }

  private count(): void {
    const counts = { done: this.ended.size, total: this.total, failed: this.failed.size };
    this.turns.count(this.id, counts);
    tellJob(counts);
  }

  private look(): void {
    // Whoever started this was killed outright and could not stop it: end it, so that its turns go to others.
    if (this.turns.hasGone(this.id)) {
      clearInterval(this.timer);
      process.kill(process.pid, 'SIGINT');
      return;
    }
    const others = this.turns.waitingFor(this.id);
    if ((others !== null) === this.waiting) return;
    this.waiting = others !== null;
    tellJob({ waiting: others === null ? '' : `its turn after ${others}` });
    if (others !== null) console.log(`Waiting for a turn. Running now: ${others}`);
  }
}
