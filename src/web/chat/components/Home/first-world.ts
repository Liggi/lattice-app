import { usePixels } from '../../utils/pixels';
import { usePickedDefault } from '../../views/choice';
import { useHomeScene } from '../Landscape/home-scene';
import { useClassic } from '../Visualiser/Scenes/classic';
import { isPack } from '../Visualiser/Packs/pack';
import type { World } from '../Visualiser/Scenes/scene';

/**
 * Where the first conversation is had: at a camp, unless this browser has been
 * set to another view, or to keep what is said to the transcript. Null then, for
 * the question to be asked over the landscape and the answer to open as set.
 */
export function useFirstWorld(): World | null {
  const home = useHomeScene(), classic = useClassic(), pixels = usePixels(), picked = usePickedDefault('pixel-art');
  if (classic || !pixels || (picked.view !== null && picked.view !== 'pixel-art')) return null;
  const world = picked.variant as World | null;
  // There is no camp in a world of its own.
  return world && !isPack(world) ? world : (home === 'moon' ? 'moon' : 'harbour');
}
