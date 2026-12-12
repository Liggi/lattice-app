/**
 * A job's state drawn as Lattice's isometric cube on a tinted tile: a cyan cube
 * with light running along its edges while it runs, amber when it stalls, a
 * solid emerald cube with a check once done, the split rose cube when it
 * failed, a dashed grey outline when stopped. Same geometry and trace as the
 * sidebar's SessionStateIcon, so the two read as one language; like it, only
 * a running job moves.
 */

import type { JSX } from 'react';
import type { JobLifecycleState } from '@/types/jobs';
import './session-state-icon/session-state-icon.css';

const OUTLINE = 'M12 3.5 L19.4 7.75 L19.4 16.25 L12 20.5 L4.6 16.25 L4.6 7.75 Z';
const INNER = 'M4.6 7.75 L12 12 L19.4 7.75 M12 12 L12 20.5';
const TOP = 'M12 3.5 L19.4 7.75 L12 12 L4.6 7.75 Z';
const LEFT = 'M4.6 7.75 L12 12 L12 20.5 L4.6 16.25 Z';
const RIGHT = 'M12 12 L19.4 7.75 L19.4 16.25 L12 20.5 Z';
// A check laid on the top face, so Done reads before any word does.
const CHECK = 'M9.2 7.7 L11.2 9.3 L14.9 6.2';

type Look = { bg: string; ring: string };

const TILE: Record<'running' | 'waiting' | 'stalled' | 'done' | 'failed' | 'stopped', Look> = {
  running: { bg: 'rgba(56, 189, 248, 0.13)', ring: 'rgba(125, 211, 252, 0.12)' },
  waiting: { bg: 'rgba(56, 189, 248, 0.09)', ring: 'rgba(125, 211, 252, 0.08)' },
  stalled: { bg: 'rgba(245, 158, 11, 0.14)', ring: 'rgba(251, 191, 36, 0.16)' },
  done: { bg: 'rgba(52, 211, 153, 0.11)', ring: 'rgba(110, 231, 183, 0.12)' },
  failed: { bg: 'rgba(244, 63, 94, 0.13)', ring: 'rgba(251, 113, 133, 0.16)' },
  stopped: { bg: 'rgba(255, 255, 255, 0.05)', ring: 'rgba(255, 255, 255, 0.06)' },
};

function lookOf(state: JobLifecycleState): keyof typeof TILE {
  switch (state) {
    case 'starting':
    case 'working': return 'running';
    case 'waiting': return 'waiting';
    case 'stalled': return 'stalled';
    case 'completed': return 'done';
    case 'failed': return 'failed';
    case 'cancelled': return 'stopped';
  }
}

const edge = { strokeWidth: 1.3, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const };

function Cube({ look }: { look: keyof typeof TILE }): JSX.Element {
  switch (look) {
    case 'running':
      return (
        <g {...edge}>
          <path d={OUTLINE} stroke="var(--c)" strokeOpacity={0.35} />
          <path d={INNER} stroke="var(--c)" strokeOpacity={0.35} />
          <path d={OUTLINE} pathLength={100} stroke="var(--c)" strokeWidth={1.9} strokeDasharray="24 76"
            style={{ animation: 'ssi-trace 3.2s linear infinite' }} />
        </g>
      );
    case 'waiting':
      return (
        <g {...edge}>
          <path d={OUTLINE} stroke="#94a3b8" strokeOpacity={0.75} />
          <path d={INNER} stroke="var(--c)" className="ssi-wait" />
        </g>
      );
    case 'stalled':
      return (
        <g stroke="var(--a)" {...edge}>
          <path d={LEFT} fill="var(--a)" fillOpacity={0.2} />
          <path d={RIGHT} fill="var(--a)" fillOpacity={0.1} />
          <path d={TOP} fill="var(--a)" fillOpacity={0.42} />
        </g>
      );
    case 'done':
      return (
        <g stroke="#6ee7b7" strokeOpacity={0.85} {...edge}>
          <path d={TOP} fill="#34d399" fillOpacity={0.28} />
          <path d={LEFT} fill="#34d399" fillOpacity={0.16} />
          <path d={RIGHT} fill="#34d399" fillOpacity={0.1} />
          <path d={CHECK} stroke="#d1fae5" strokeOpacity={1} strokeWidth={1.5} />
        </g>
      );
    case 'failed':
      return (
        <g stroke="var(--r)" {...edge}>
          <path d={TOP} />
          <path d={LEFT} />
          <path d={RIGHT} transform="translate(1.6 1.8)" fill="var(--r)" fillOpacity={0.15} />
        </g>
      );
    case 'stopped':
      return (
        <g stroke="#a8a29e" strokeOpacity={0.7} {...edge}>
          <path d={OUTLINE} strokeDasharray="1.6 2.2" />
          <path d={INNER} strokeDasharray="1.6 2.2" />
        </g>
      );
  }
}

export function JobCubeMark({ state, size = 34 }: { state: JobLifecycleState; size?: number }): JSX.Element {
  const look = lookOf(state);
  const tile = TILE[look];
  return (
    <span
      aria-hidden="true"
      data-job-cube={look}
      className="flex shrink-0 select-none items-center justify-center rounded-[8px]"
      style={{ width: size, height: size, background: tile.bg, boxShadow: `inset 0 0 0 1px ${tile.ring}` }}
    >
      <svg className="ssi" width={Math.round(size * 0.62)} height={Math.round(size * 0.62)} viewBox="0 0 24 24" fill="none">
        <Cube look={look} />
      </svg>
    </span>
  );
}
