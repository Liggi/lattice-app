import { type CSSProperties, type JSX, useId } from 'react';
import type { SessionActivityKind, WorkingLevel } from '../../../utils/session-activity';
import { CUBE_CORE, SOLIDS, type SolidShape } from './solids';
import './session-state-icon.css';

/** Projects draw as the logo's full lattice; sessions and workers as a solid. */
export type StateIconVariant = 'session' | 'project';

export interface StateIconState {
  kind: SessionActivityKind;
  level?: WorkingLevel;
  /** Needs you only: 0–1, the lid further open and warmer when higher. Full when absent. */
  strength?: number;
}

/**
 * What a session or worker is, drawn as its silhouette, so it reads before
 * colour does. The provider is the solid: Claude a cube, Codex an octahedron,
 * Gemini a prism. A worker on Fable is the cube with a lit violet core, and
 * the chief of staff is a lightbulb, there with ideas rather than to do a
 * task. Every solid takes every state the same way.
 */
export interface WorkerGlyph {
  shape: SolidShape;
  /** A lit violet sub-cube at the near corner. Drawn on the cube only. */
  core?: boolean;
}

interface SessionStateIconProps {
  state: StateIconState;
  variant: StateIconVariant;
  size?: number;
  glyph?: WorkerGlyph;
  /**
   * Context used, from 0 to 1 of the size at which the session is compacted:
   * the side faces fill from the bottom. Sessions and workers only. Absent,
   * null or zero draws no level.
   */
  context?: number | null;
}

/**
 * A sidebar row's state: what it is doing, drawn in the icon slot. One tree
 * for every state, so a change of state plays once (see the stylesheet) and
 * the icon then rests. Work is the one thing that keeps moving: a trace round
 * a solid, a wave through a project's lattice.
 */
export function SessionStateIcon({ state, variant, size = 22, glyph, context }: SessionStateIconProps): JSX.Element {
  const shared = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    'aria-hidden': true,
    'data-kind': state.kind,
    'data-level': state.kind === 'working' ? state.level ?? 1 : undefined,
  } as const;
  const fresh = { ['--ssi-fresh' as string]: state.strength ?? 1 };
  if (variant === 'project') {
    return <svg className="ssi ssi-lattice" {...shared} style={fresh}><Lattice /></svg>;
  }
  return <Solid shared={shared} fresh={fresh} glyph={glyph} context={context} />;
}

/** The level to draw for a context reading: nothing when there is none. */
export function contextLevel(context: number | null | undefined): number | undefined {
  if (typeof context !== 'number' || !Number.isFinite(context) || context <= 0) return undefined;
  return Math.min(1, context);
}

// ---------------------------------------------------------------------------
// Solid: the lattice logo's cube, or the provider's own solid. Fills, then
// edges, each with a lid that lifts and a right face that drops.
// ---------------------------------------------------------------------------

function Solid({ shared, fresh, glyph, context }: {
  shared: Record<string, unknown>;
  fresh: CSSProperties;
  glyph?: WorkerGlyph;
  context?: number | null;
}): JSX.Element {
  const shape = glyph?.shape ?? 'cube';
  const solid = SOLIDS[shape];
  const level = contextLevel(context);
  // Clip ids go in url(#…), where React's own id characters are not safe.
  const id = `ssi${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const style = {
    ...fresh,
    ['--ssi-side-h' as string]: solid.sideHeight,
    ...(level === undefined ? {} : { ['--ssi-level' as string]: level }),
  };
  return (
    <svg className="ssi ssi-solid" {...shared} data-shape={shape} data-context={level === undefined ? undefined : Math.round(level * 100)} style={style}>
      {level !== undefined && (
        <defs>
          <clipPath id={`${id}l`}><path d={solid.left.face} /></clipPath>
          <clipPath id={`${id}r`}><path d={solid.right.face} /></clipPath>
        </defs>
      )}
      <g className="ssi-body">
        <path className="ssi-side ssi-side-l" d={solid.left.face} />
        {level !== undefined && <g clipPath={`url(#${id}l)`}><path className="ssi-liquid" d={solid.left.face} /></g>}
        <g className="ssi-drop">
          <path className="ssi-side ssi-side-r" d={solid.right.face} />
          {level !== undefined && <g clipPath={`url(#${id}r)`}><path className="ssi-liquid ssi-liquid-r" d={solid.right.face} /></g>}
        </g>
        <g className="ssi-lid"><path className="ssi-top" d={solid.top.face} /></g>
        {glyph?.core && shape === 'cube' && (
          <g className="ssi-core">
            <path className="ssi-core-fill" d={CUBE_CORE.outline} />
            <path d={CUBE_CORE.inner} />
          </g>
        )}
        <g className="ssi-edges">
          <path d={solid.left.edge ?? solid.left.face} />
          <g className="ssi-drop"><path d={solid.right.edge ?? solid.right.face} /></g>
          {solid.detail && <path d={solid.detail} />}
          <g className="ssi-lid"><path d={solid.top.edge ?? solid.top.face} /></g>
        </g>
        <path className="ssi-inner" d={solid.inner} />
        <path className="ssi-ghost" d={solid.outline} />
        <path className="ssi-trace" d={solid.outline} pathLength={100} />
      </g>
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Lattice: the logo's full 3×3×3 lattice, turned slightly off the isometric
// axis so no node hides behind another. Nearer nodes are larger and brighter.
// Work runs through it as a wave of nodes lighting from back to front; more
// workers, more colours and a faster wave.
// ---------------------------------------------------------------------------

interface LatticeEdge { d: string; depth: number; key: string; outer: boolean; gone: boolean }
interface LatticeNode { x: number; y: number; z: number; sx: number; sy: number; depth: number; key: string }

const LATTICE: { nodes: LatticeNode[]; edges: LatticeEdge[] } = (() => {
  const ry = (38 * Math.PI) / 180;
  const rx = (26 * Math.PI) / 180;
  const scale = 5.2;
  const raw = [-1, 0, 1].flatMap(x => [-1, 0, 1].flatMap(y => [-1, 0, 1].map(z => {
    const x1 = x * Math.cos(ry) + z * Math.sin(ry);
    const z1 = -x * Math.sin(ry) + z * Math.cos(ry);
    const y1 = y * Math.cos(rx) - z1 * Math.sin(rx);
    const d = y * Math.sin(rx) + z1 * Math.cos(rx);
    return { x, y, z, sx: 12 + x1 * scale, sy: 12 - y1 * scale, d, key: `${x}${y}${z}` };
  })));
  const min = Math.min(...raw.map(n => n.d));
  const max = Math.max(...raw.map(n => n.d));
  const nodes = raw
    .map(({ d, ...n }) => ({ ...n, depth: (d - min) / (max - min) }))
    .sort((a, b) => a.depth - b.depth);
  const byKey = new Map(nodes.map(n => [n.key, n]));
  const edges: LatticeEdge[] = [];
  for (const n of nodes) {
    for (const [dx, dy, dz] of [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) {
      const m = byKey.get(`${n.x + dx}${n.y + dy}${n.z + dz}`);
      if (m) {
        edges.push({
          d: `M${n.sx.toFixed(2)} ${n.sy.toFixed(2)} L${m.sx.toFixed(2)} ${m.sy.toFixed(2)}`,
          depth: (n.depth + m.depth) / 2,
          key: `${n.key}-${m.key}`,
          // On the lattice's outer frame: the two coordinates that do not
          // change along the edge are both at the boundary.
          outer: [n.x, n.y, n.z].filter((c, k) => [dx, dy, dz][k] === 0).every(c => Math.abs(c) === 1),
          // The edges a failed lattice has lost.
          gone: `${n.key}-${m.key}`.startsWith('1') || `${n.key}-${m.key}`.includes('-1'),
        });
      }
    }
  }
  edges.sort((a, b) => a.depth - b.depth);
  return { nodes, edges };
})();

// Node size and brightness by nearness, so the lattice reads as a solid.
const nodeRadius = (n: LatticeNode) => 0.55 + 0.6 * n.depth;
const nodeOpacity = (n: LatticeNode) => 0.35 + 0.65 * n.depth;
const edgeOpacity = (e: LatticeEdge) => 0.3 + 0.7 * e.depth;
const fromCore = (n: LatticeNode) => Math.abs(n.x) + Math.abs(n.y) + Math.abs(n.z);
const touchesCore = (e: LatticeEdge) => e.key.includes('000');

function Lattice(): JSX.Element {
  return (
    <g className="ssi-lat-body">
      <g className="ssi-lat-edges">
        {LATTICE.edges.map(e => (
          <path
            key={e.key}
            className="ssi-lat-edge"
            d={e.d}
            strokeOpacity={edgeOpacity(e)}
            data-outer={e.outer ? '' : undefined}
            data-core={touchesCore(e) ? '' : undefined}
            data-gone={e.gone ? '' : undefined}
          />
        ))}
      </g>
      {LATTICE.nodes.map(n => (
        <circle
          key={n.key}
          className="ssi-lat-node"
          cx={n.sx}
          cy={n.sy}
          r={nodeRadius(n)}
          fillOpacity={nodeOpacity(n)}
          data-layer={n.y}
          data-corner={fromCore(n) === 3 ? '' : undefined}
          data-core={n.key === '000' ? '' : undefined}
          data-gone={n.x === 1 ? '' : undefined}
          style={{
            ['--ssi-dx' as string]: `${((12 - n.sx) * 0.6).toFixed(2)}px`,
            ['--ssi-dy' as string]: `${((12 - n.sy) * 0.6).toFixed(2)}px`,
            ['--ssi-wait' as string]: `${fromCore(n) * 60}ms`,
            ['--ssi-depth' as string]: n.depth.toFixed(3),
          }}
        />
      ))}
      <g className="ssi-lat-core" stroke="var(--c)" strokeLinecap="round">
        {LATTICE.edges.filter(touchesCore).map(e => (
          <path key={e.key} d={e.d} strokeOpacity={Math.min(1, 1.4 * edgeOpacity(e))} />
        ))}
        <circle cx={12} cy={12} r={1.5} fill="var(--c)" stroke="none" />
      </g>
    </g>
  );
}
