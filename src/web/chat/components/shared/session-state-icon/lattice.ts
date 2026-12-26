/**
 * The project icon's geometry, in the 24-unit box the icons share: the logo's
 * full 3×3×3 lattice, turned slightly off the isometric axis so no node hides
 * behind another. Nearer nodes are larger and brighter.
 */

export interface LatticeEdge { d: string; depth: number; key: string; outer: boolean; gone: boolean }
export interface LatticeNode { x: number; y: number; z: number; sx: number; sy: number; depth: number; key: string }

export const LATTICE: { nodes: LatticeNode[]; edges: LatticeEdge[] } = (() => {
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
export const nodeRadius = (n: LatticeNode): number => 0.55 + 0.6 * n.depth;
export const nodeOpacity = (n: LatticeNode): number => 0.35 + 0.65 * n.depth;
export const edgeOpacity = (e: LatticeEdge): number => 0.3 + 0.7 * e.depth;
export const fromCore = (n: LatticeNode): number => Math.abs(n.x) + Math.abs(n.y) + Math.abs(n.z);
export const touchesCore = (e: LatticeEdge): boolean => e.key.includes('000');
