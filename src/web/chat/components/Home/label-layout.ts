import type { Place } from '../Landscape/art/types';

/** A name over the picture, measured. Lengths are CSS pixels; heights are from the top of the pane. */
export interface MeasuredLabel {
  place: Place;
  /** Where on the land it points, from the land's left end. */
  at: number;
  top: number;
  width: number;
  height: number;
  /** Its name at the edge, and the height that waits at if not the label's own. */
  edge: { width: number; height: number; top?: number };
}

export interface LabelSpot {
  place: Place;
  /** The label's middle, from the land's left end. */
  left: number;
  /** How far its tip leans from the middle, to stay over the place it names. */
  tip: number;
  /** How much lower than its own height it is, to clear what is over the picture there. */
  down: number;
  /** Some of it is out of view, so its name waits at the edge. */
  cut: boolean;
  /** The edge it waits at, and how far down. */
  west: boolean;
  edgeTop: number;
}

interface Box { left: number; top: number; right: number; bottom: number }

const MARGIN = 8;
const APART = 10;

/**
 * A label shows in full when all of it fits in the part of the map in view.
 * Otherwise its name waits at the nearest edge, at the same height or one of its
 * own, with an arrow towards it. Where names would cover one another, they move to the
 * nearest clear height.
 */
export function layOutLabels(
  labels: MeasuredLabel[],
  view: { land: number; from: number; width: number; height: number },
  blocked: Box[] = [],
): LabelSpot[] {
  const taken = [...blocked];
  const spots = labels.map((label) => {
    const half = label.width / 2;
    const left = Math.max(half + MARGIN, Math.min(view.land - half - MARGIN, label.at));
    const cut = left - half < view.from + 3 || left + half > view.from + view.width - 3;
    const over = blocked.filter((box) => left - half - view.from < box.right && left + half - view.from > box.left && label.top < box.bottom && label.top + label.height > box.top);
    const down = cut ? 0 : Math.max(0, ...over.map((box) => box.bottom + 4 - label.top));
    if (!cut) taken.push({ left: left - half - view.from, top: label.top + down, right: left + half - view.from, bottom: label.top + down + label.height });
    return { label, spot: { place: label.place, left, tip: label.at - left, down, cut, west: label.at < view.from + view.width / 2, edgeTop: label.edge.top ?? label.top } };
  });
  // Lowest first, so crowding moves names up into the hills and not down onto the places.
  const waiting = spots.filter(({ spot }) => spot.cut).sort((a, b) => b.spot.edgeTop - a.spot.edgeTop);
  for (const { label, spot } of waiting) {
    const { width, height } = label.edge;
    const own = spot.edgeTop;
    const left = spot.west ? 0 : view.width - width;
    const near = taken.filter((box) => left < box.right + 6 && left + width > box.left - 6);
    const clear = (top: number): boolean => top >= MARGIN && top + height <= view.height - MARGIN
      && near.every((box) => top >= box.bottom + APART || top + height <= box.top - APART);
    const heights = [own, ...near.flatMap((box) => [box.top - APART - height, box.bottom + APART])].filter(clear);
    spot.edgeTop = heights.sort((a, b) => Math.abs(a - own) - Math.abs(b - own))[0] ?? own;
    taken.push({ left, top: spot.edgeTop, right: left + width, bottom: spot.edgeTop + height });
  }
  return spots.map(({ spot }) => spot);
}
