import type { CSSProperties, JSX, ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import './carve/carve.css';

/** What a sidebar count means: something waits on you, or work is running. */
export type NavBadgeTone = 'attention' | 'activity';

const BADGE: Record<NavBadgeTone, { background: string; color: string }> = {
  attention: { background: '#e5484d', color: '#ffffff' },
  activity: { background: 'var(--badge-activity-bg)', color: 'var(--badge-activity-fg)' },
};

/** A count as shown in the nav: exact up to 99, then "99+". */
export function formatNavCount(n: number): string {
  return n > 99 ? '99+' : String(n);
}

/**
 * Sets the colour of the ring cut around a badge to the row behind it: the
 * sidebar, the hovered row, or the selected row. Put it on the row element.
 */
export function navRingClass(active: boolean): string {
  return active
    ? '[--nav-ring:var(--color-surface-2)]'
    : '[--nav-ring:var(--color-bg-2)] hover:[--nav-ring:var(--color-surface)]';
}

/**
 * A count on the top-right corner of a 16px sidebar icon. Place it inside a
 * `relative` wrapper around the icon. It is absolutely positioned, so the
 * row's label never moves when the count appears or gains a digit.
 */
export function NavIconBadge({ n, tone }: { n: number; tone: NavBadgeTone }): JSX.Element | null {
  if (n <= 0) return null;
  const wide = n > 99;
  // One digit sits just right of the icon's centre; two digits start a pixel left so they clear the label;
  // "99+" centres on the icon's right edge so it never reaches the label.
  const position: CSSProperties = wide
    ? { left: 'calc(100% - 1px)', transform: 'translateX(-50%)' }
    : { left: n > 9 ? '50%' : 'calc(50% + 1px)' };
  return (
    <span
      aria-hidden="true"
      data-testid="nav-icon-badge"
      className={`absolute inline-flex h-[13px] min-w-[13px] items-center justify-center rounded-full text-[9.5px] font-bold leading-none tabular-nums ${
        wide ? 'px-[2.5px] tracking-[-0.03em]' : 'px-[3px]'
      }`}
      style={{ ...BADGE[tone], ...position, top: -5, boxShadow: '0 0 0 2px var(--nav-ring, var(--color-bg-2))' }}
    >
      {formatNavCount(n)}
    </span>
  );
}

/**
 * A 16px sidebar icon with its count on the top-right corner. The icon itself
 * is cut away around the count (carve.css), so the gap between them shows
 * whatever is behind the row; where the browser cannot cut it, the count keeps
 * a ring in the row's colour (`navRingClass`).
 */
export function NavIcon({ n, tone, children }: { n: number; tone: NavBadgeTone; children: ReactNode }): JSX.Element {
  // How far in from the icon's right edge the count starts: one digit, two, or "99+" (see NavIconBadge).
  const countIn = n > 99 ? 12 : n > 9 ? 8 : 7;
  return (
    <span
      className="lattice-carve lattice-nav-icon inline-flex"
      data-carve={n > 0 ? 'top-right' : undefined}
      style={{ '--nav-count-in': `${countIn}px` } as CSSProperties}
    >
      <span className="lattice-carve__clip inline-flex">{children}</span>
      <NavIconBadge n={n} tone={tone} />
    </span>
  );
}

/** A count after a label: an Inbox tab's in coral, and in the sidebar the running jobs inside More, with the icon of what is counted. */
export function NavTabCount({ n, tone = 'attention', icon: Icon }: { n: number; tone?: NavBadgeTone; icon?: LucideIcon }): JSX.Element | null {
  if (n <= 0) return null;
  return (
    <span
      aria-hidden="true"
      data-testid="nav-tab-count"
      className="inline-flex h-[15px] min-w-[15px] shrink-0 items-center justify-center gap-[3px] rounded-full px-[4.5px] text-[10px] font-bold leading-none tabular-nums"
      style={BADGE[tone]}
    >
      {Icon && <Icon size={9} strokeWidth={2.75} />}
      {formatNavCount(n)}
    </span>
  );
}
