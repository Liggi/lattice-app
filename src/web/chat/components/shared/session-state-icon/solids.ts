/**
 * The solids a session or worker is drawn as, in the 24-unit box the icons
 * share. Each has the same parts (a lid, a left and a right side face, an
 * outline) so every state plays the same way on every solid: the lid lifts,
 * the right face drops, the outline carries the working trace, and the side
 * faces fill with the context the session has used.
 */

export type SolidShape = 'cube' | 'octa' | 'prism' | 'bulb';

interface SolidPart {
  /** The closed face, which is filled. */
  face: string;
  /** The face's drawn edges, when they are not simply the face's own border. */
  edge?: string;
}

export interface Solid {
  /** The silhouette, which the working trace runs along. */
  outline: string;
  /** The lid: the part that lifts when the session needs you. */
  top: SolidPart;
  left: SolidPart;
  right: SolidPart;
  /** Edges that belong to no face and never move: the bulb's filament and base. */
  detail?: string;
  /** The edges inside the silhouette, lit while the session waits. */
  inner: string;
  /** Height of the side faces: how far the context level travels from empty to full. */
  sideHeight: number;
}

// The lattice logo's isometric cube.
const CUBE: Solid = {
  outline: 'M12 3.5 L19.4 7.75 L19.4 16.25 L12 20.5 L4.6 16.25 L4.6 7.75 Z',
  top: { face: 'M12 3.5 L19.4 7.75 L12 12 L4.6 7.75 Z' },
  left: { face: 'M4.6 7.75 L12 12 L12 20.5 L4.6 16.25 Z' },
  right: { face: 'M12 12 L19.4 7.75 L19.4 16.25 L12 20.5 Z' },
  inner: 'M4.6 7.75 L12 12 L19.4 7.75 M12 12 L12 20.5',
  sideHeight: 8.5,
};

// An octahedron seen from just above its equator: the upper pyramid is the lid.
const OCTA: Solid = {
  outline: 'M12 2.6 L19.6 11.6 L12 21.4 L4.4 11.6 Z',
  top: { face: 'M12 2.6 L19.6 11.6 L12 14.4 L4.4 11.6 Z', edge: 'M12 2.6 L19.6 11.6 L12 14.4 L4.4 11.6 Z M12 2.6 L12 14.4' },
  left: { face: 'M4.4 11.6 L12 14.4 L12 21.4 Z' },
  right: { face: 'M12 14.4 L19.6 11.6 L12 21.4 Z' },
  inner: 'M4.4 11.6 L12 14.4 L19.6 11.6 M12 2.6 L12 21.4',
  sideHeight: 9.8,
};

// A triangular prism standing on end, one edge towards you, at the cube's own
// isometric angle: its top is a full triangle with a flat far edge, where the
// cube's comes to a point.
const PRISM: Solid = {
  outline: 'M4.6 4.6 L19.4 4.6 L19.4 12 L12 19.4 L4.6 12 Z',
  top: { face: 'M4.6 4.6 L19.4 4.6 L12 12 Z' },
  left: { face: 'M4.6 4.6 L12 12 L12 19.4 L4.6 12 Z' },
  right: { face: 'M12 12 L19.4 4.6 L19.4 12 L12 19.4 Z' },
  inner: 'M4.6 4.6 L12 12 L19.4 4.6 M12 12 L12 19.4',
  sideHeight: 7.4,
};

// A lightbulb: the glass above its widest point is the lid, the two lower
// halves of the glass are the sides, and the filament and base never move.
const BULB: Solid = {
  outline: 'M8.6 16.4 V14.5 A6.3 6.3 0 1 1 15.4 14.5 V16.4 Z',
  top: { face: 'M5.7 9.2 A6.3 6.3 0 0 1 18.3 9.2 Z', edge: 'M5.7 9.2 A6.3 6.3 0 0 1 18.3 9.2' },
  left: { face: 'M5.7 9.2 A6.3 6.3 0 0 0 8.6 14.5 V16.4 H12 V9.2 Z', edge: 'M5.7 9.2 A6.3 6.3 0 0 0 8.6 14.5 V16.4 H12' },
  right: { face: 'M18.3 9.2 A6.3 6.3 0 0 1 15.4 14.5 V16.4 H12 V9.2 Z', edge: 'M18.3 9.2 A6.3 6.3 0 0 1 15.4 14.5 V16.4 H12' },
  detail: 'M9.4 19 H14.6 M10.5 21.3 H13.5 M12 16.4 V11.6 M10.3 10.2 L12 11.6 L13.7 10.2',
  inner: 'M9.4 19 H14.6 M10.5 21.3 H13.5 M12 16.4 V11.6 M10.3 10.2 L12 11.6 L13.7 10.2',
  sideHeight: 7.2,
};

export const SOLIDS: Record<SolidShape, Solid> = { cube: CUBE, octa: OCTA, prism: PRISM, bulb: BULB };

/**
 * A lit sub-cube at the cube's near corner (the cube scaled 0.46 about its
 * centre vertex): the mark of a worker on Fable.
 */
export const CUBE_CORE = {
  outline: 'M12 8.09 L15.4 10.05 L15.4 13.96 L12 15.91 L8.6 13.96 L8.6 10.05 Z',
  inner: 'M8.6 10.05 L12 12 L15.4 10.05 M12 12 L12 15.91',
};
