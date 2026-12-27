import type { JobProgress } from '@/services/sessions/job-progress';
import type { ProjectOpenThread } from '@/types/project-state';
import { threadOfWorkerAt } from '@/types/state-of-play';
import { workerIsWorking, workerWaitingOn, type WorkerCardState } from '@/types/worker-events';
import type { ProjectModel } from '../../project/model';
import type { HeldUp } from '../../project/held-up';
import { lineKey, type Entry, type History, type Line } from '../../project/history';

type WorkSource = Pick<ProjectModel, 'record' | 'workers' | 'jobs' | 'id' | 'agent' | 'running' | 'isProject' | 'waitingFor' | 'questions'>;

export interface Work {
  key: string;
  name: string;
  note?: string | null;
  worker?: string;
  jobs: JobProgress[];
  waiting?: boolean;
}

/**
 * A job can outlive the assignment it was started for. It is then with that
 * task when the record says which, and otherwise in a row of its own.
 * What waits on the user is in a list of its own, so only what is held up by
 * somebody else is here, with why.
 */
export function currentWork(project: WorkSource, held: readonly HeldUp[]): Work[] {
  const { workers, record, questions } = project;
  const open = new Map(record?.open.filter((thread) => !thread.parked).map((thread) => [thread.seq, thread]));
  const taken = new Set(questions.map(({ asked }) => asked.thread));
  const holds = new Map(held.map((each) => [each.key, each]));
  const jobs = new Map<string, JobProgress[]>();
  for (const job of project.jobs) {
    if (job.finishedAt || job.stopped) continue;
    const list = jobs.get(job.session) ?? [];
    list.push(job);
    jobs.set(job.session, list);
  }
  const work: Work[] = [];
  for (const person of workers) {
    const { worker, task, thread, activity } = person;
    const assignment = thread == null ? undefined : open.get(thread);
    const doing = workerIsWorking(person);
    const waiting = workerWaitingOn(person);
    // An older server says that somebody moved on, and not when.
    const moved = person.movedOn ? person.earlier?.at(-1)?.until ?? Infinity : 0;
    const attached = (jobs.get(worker) ?? []).filter((job) => job.startedAt >= moved);
    if (!attached.length && ((!doing && !waiting && person.phase !== 'asked') || (person.archived && !assignment))) continue;
    if (thread != null) taken.add(thread);
    const name = assignment?.name ?? task;
    const note = waiting ? `Waiting for ${person.waitPhrase || waiting}`
      : person.phase === 'asked' ? 'Waiting for the coordinator'
      : doing ? activity ?? (name !== task ? task : null) : null;
    work.push({ key: worker, name, note, worker, jobs: attached, waiting: !!waiting || person.phase === 'asked' });
    if (attached.length) jobs.set(worker, jobs.get(worker)!.filter((job) => !attached.includes(job)));
  }
  const threads = [...record?.open ?? [], ...record?.closed ?? []], people = new Map(workers.map((each) => [each.worker, each]));
  for (const [session, left] of jobs) {
    const own = session === project.id, person = people.get(session), rows = new Map<string, Work>();
    for (const job of left) {
      const seq = person ? threadOfWorkerAt(person, job.startedAt, record?.open ?? []) : null, thread = threads.find((each) => each.seq === seq);
      const key = `jobs-${session}-${thread?.seq ?? ''}`, row = rows.get(key);
      if (row) row.jobs.push(job);
      else rows.set(key, { key, name: own ? project.agent : thread ? thread.name ?? thread.text : 'Other jobs', worker: own ? undefined : session, jobs: [job] });
      if (thread) taken.add(thread.seq);
    }
    work.push(...rows.values());
  }
  if (!jobs.has(project.id) && ((project.running && (record?.now || !project.isProject)) || project.waitingFor)) {
    work.push({ key: project.id, name: project.agent, note: project.waitingFor ?? record?.now ?? 'Working', jobs: [], waiting: !!project.waitingFor });
    if (record?.nowThread != null) taken.add(record.nowThread);
  }
  for (const [seq, thread] of open) {
    if (taken.has(seq) || thread.owner?.kind === 'user') continue;
    const wait = thread.waitingOn, hold = holds.get(`thread-${seq}`);
    if (hold?.yours) continue;
    work.push({
      key: `thread-${seq}`, name: thread.name ?? thread.text,
      note: hold?.why ?? (wait ? `Waiting for ${wait.text}` : null) ?? thread.label ?? thread.nextAction ?? thread.summary,
      worker: thread.owner?.kind === 'worker' ? thread.owner.worker : undefined, waiting: !!wait || !!hold,
      jobs: [],
    });
  }
  return work;
}

export interface Change {
  key: string;
  title?: string;
  latest: Line;
  entry: Entry;
  answer?: { line: Line; entry: Entry };
  reports: { line: Line; entry: Entry }[];
}

/**
 * Start at the last message the user typed. A decision answer is part of what
 * happened afterwards. Look up reports by the event on the thread, even if
 * the worker has moved since. A reply has no such link, so each stays separate.
 */
export function recentChanges(record: ProjectModel['record'], workers: readonly WorkerCardState[], history: Pick<History, 'entries' | 'lines' | 'decisions'>): Change[] {
  let since = history.entries.length - 1;
  while (since >= 0 && !history.entries[since].typed) since--;
  const entries = new Map(history.entries.slice(since + 1).map((entry) => [entry.id, entry]));
  const threads = new Map<number, ProjectOpenThread>();
  const reports = new Map<number, ProjectOpenThread>();
  const agents = new Map(workers.map((worker) => [worker.worker, worker]));
  for (const thread of [...(record?.open ?? []), ...(record?.closed ?? [])]) {
    threads.set(thread.seq, thread);
    for (const event of thread.events) if (event.kind === 'report') reports.set(event.seq, thread);
  }
  const changes = new Map<string, Change>();
  for (const line of history.lines) {
    const entry = entries.get(line.id);
    if (!entry || line.kind === 'you') continue;
    const answer = entry.message.decisionAnswer;
    const question = answer && history.decisions.byId.get(answer.decisionId)?.asked;
    const thread = question?.thread != null ? threads.get(question.thread) : reports.get(entry.seq);
    const agent = line.kind === 'worker' && line.worker ? agents.get(line.worker) : undefined;
    const key = thread ? `thread-${thread.seq}` : agent && !agent.movedOn ? agent.worker : lineKey(line);
    const previous = changes.get(key);
    const title = thread?.name ?? question?.title ?? previous?.title ?? (agent && !agent.movedOn ? agent.task : undefined);
    const sources = previous?.reports ?? [];
    if (line.kind === 'worker') sources.push({ line, entry });
    changes.set(key, {
      key, title, latest: line, entry,
      answer: answer ? { line, entry } : previous?.answer,
      reports: sources,
    });
  }
  return [...changes.values()].sort((a, b) => b.latest.at - a.latest.at);
}
