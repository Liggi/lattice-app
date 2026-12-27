/**
 * What every place in a land has in common, painted once for all of them. The
 * far woods of some lands take longer to paint than all the rest of a place.
 * The painter that works ahead hands over the ones it has painted, so that the
 * scene being watched never waits for them.
 */
import { surface } from '../Quayside/surface';
import type { Place } from '@/utils/project-places';

/** As many places as are painted ahead (`Scenes/use-place.ts`), so that going back to any of them is quick. One takes about 8 MB on a desktop and a third of that on a phone. */
export const KEPT = 12;
/** Six lands, each with and without the water. */
const LANDS = 12;

export const landOf = (phone: boolean, dry: boolean, place?: Place): string => `${phone} ${dry} ${place?.country} ${place?.near !== undefined}`;

/** One of them on its way from one painter to the other. */
export interface Land { layer: string; key: string; picture: ImageBitmap }
type Paint = (phone: boolean, dry: boolean, place?: Place) => OffscreenCanvas;
const layers = new Map<string, Map<string, OffscreenCanvas>>();

function keep(kept: Map<string, OffscreenCanvas>, key: string, it: OffscreenCanvas): void {
  kept.delete(key);
  kept.set(key, it);
  if (kept.size > LANDS) kept.delete(kept.keys().next().value!);
}

/** Paints one layer of a land, or has it from before. `dry` is without the water, to find where the water shows. */
export function createLands(layer: string, paint: Paint): Paint {
  const kept = new Map<string, OffscreenCanvas>();
  layers.set(layer, kept);
  return (phone, dry, place) => {
    const key = landOf(phone, dry, place), it = kept.get(key) ?? paint(phone, dry, place);
    keep(kept, key, it);
    return it;
  };
}

/** Copies of those that aren't in `sent` yet, which has them from then on. */
export function landsToSend(sent: Set<string>): Land[] {
  return [...layers].flatMap(([layer, kept]) => [...kept].flatMap(([key, canvas]) => {
    const name = `${layer} ${key}`;
    if (sent.has(name)) return [];
    sent.add(name);
    const copy = new OffscreenCanvas(canvas.width, canvas.height);
    copy.getContext('2d')!.drawImage(canvas, 0, 0);
    return [{ layer, key, picture: copy.transferToImageBitmap() }];
  }));
}
export function adoptLands(lands: readonly Land[]): void {
  for (const { layer, key, picture } of lands) {
    const kept = layers.get(layer);
    if (kept && !kept.has(key)) {
      const { canvas, g } = surface(picture.width, picture.height);
      g.drawImage(picture, 0, 0);
      keep(kept, key, canvas);
    }
    picture.close();
  }
}
