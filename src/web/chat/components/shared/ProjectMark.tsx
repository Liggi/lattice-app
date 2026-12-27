/**
 * A project's own mark: Lattice's lattice or cube on a soft tint fixed by the project's id,
 * so rows from different projects separate before a word is read. Adapted from
 * the plugin item mark for Lattice's warm dark canvas.
 */

import type { JSX } from 'react';
import { ink } from '@liggi/agent-ui-toolkit';
import { SessionStateIcon, type StateIconState } from './session-state-icon/SessionStateIcon';

/** Six dark-canvas tints: a low-alpha fill with a light ink of the same hue. */
const TINTS = [
  { bg: 'rgba(167, 139, 250, 0.16)', fg: ink('#c4b5fd') }, // lavender
  { bg: 'rgba(56, 189, 248, 0.15)', fg: ink('#7dd3fc') }, // sky
  { bg: 'rgba(163, 190, 120, 0.17)', fg: ink('#bfd89a') }, // sage
  { bg: 'rgba(245, 180, 90, 0.15)', fg: ink('#f5c98a') }, // warm amber
  { bg: 'rgba(232, 150, 170, 0.15)', fg: ink('#f0b3c4') }, // dusty rose
  { bg: 'rgba(45, 200, 180, 0.15)', fg: ink('#7fdccc') }, // warm teal
] as const;

/** The tint a key always gets, so a project keeps its colour on every page and visit. */
export function markTint(key: string): (typeof TINTS)[number] {
  let h = 2166136261;
  for (const c of key) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return TINTS[(h >>> 0) % TINTS.length];
}

/**
 * The mark holds Lattice's own icon, the lattice for a project and the cube
 * for a session, drawn in the tint's ink when idle and in the sidebar's live
 * colours while its work runs, waits or fails.
 */
export function ProjectMark({ seed, kind = 'project', state = { kind: 'idle' }, size = 32, dim = false, bare = false }: {
  /** What fixes the tint: the project's id, never its name, which can change. */
  seed: string;
  kind?: 'project' | 'session';
  state?: StateIconState;
  size?: 14 | 20 | 22 | 28 | 32 | 36;
  /** Drawn at half strength, for a failure a rerun replaced. */
  dim?: boolean;
  /** The icon alone in the tint's ink, no tile: for inline use beside a name, as the sidebar draws it. */
  bare?: boolean;
}): JSX.Element {
  const tint = markTint(seed);
  const variant = kind === 'session' ? 'session' : 'project';
  if (bare) {
    return (
      <span aria-hidden="true" data-project-mark className={`inline-flex shrink-0 select-none ${dim ? 'opacity-60' : ''}`} style={{ color: tint.fg }}>
        <SessionStateIcon state={state} variant={variant} size={size} />
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      data-project-mark
      className={`flex shrink-0 select-none items-center justify-center ${size <= 22 ? 'rounded-[6px]' : 'rounded-[8px]'} ${dim ? 'opacity-60' : ''}`}
      style={{ width: size, height: size, background: tint.bg, color: tint.fg, boxShadow: 'inset 0 0 0 1px rgb(var(--edge-rgb) / 0.05)' }}
    >
      <SessionStateIcon state={state} variant={variant} size={Math.round(size * (size <= 22 ? 0.7 : 0.62))} />
    </span>
  );
}
