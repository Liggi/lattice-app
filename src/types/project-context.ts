/**
 * Where an item's project stands, shared by Jobs and Inbox so both pages
 * orient the same way: which project, what it is for, its Track, and the open
 * thread the item serves. The server builds it (`job-orientation.ts`,
 * `projectContextOf`); `ProjectPositionHeader` draws it.
 */

export interface ProjectRef {
  /** Owning Lattice conversation id (project coordinator or standalone session). */
  id: string;
  /** Plain human name shown in the UI. */
  name: string;
  /** Whether the owning conversation is a project coordinator or standalone session. */
  kind?: 'project' | 'session';
  /** Nothing has named it yet (`name` is the placeholder): show what its item is doing instead where there is something. */
  untitled?: boolean;
}

/** One step of the project's Track, as the Project panel draws it. */
export interface ProjectTrackStep {
  seq: number;
  label: string;
  state: 'done' | 'progress' | 'waiting' | 'todo';
}

export interface ProjectContext {
  /** The project coordinator's conversation id. */
  id: string;
  /** The project's name, whole. */
  title: string;
  /** The project's Track; empty when the project has no named open threads. */
  track: ProjectTrackStep[];
  /** The open thread the item serves, when one can be named. */
  thread: {
    seq: number;
    name: string;
    /** Where the thread has got to, in a few words. */
    label: string | null;
    nextAction: string | null;
    /** The thread's own account of what has happened so far. */
    summary?: string | null;
  } | null;
  /** The `Now:` line of the project's own account of where it stands. */
  now: string | null;
  /** What the project is for, in its own words; null when unset. */
  outcome?: string | null;
}
