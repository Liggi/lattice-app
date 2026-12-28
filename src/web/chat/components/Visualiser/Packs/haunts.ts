/** Where people go in the course of their work in each world of its own, as haunts.ts has it for the harbour. */
import type { Haunt } from '../Together/haunts';

export const ROME: Record<'desktop' | 'phone', readonly Haunt[]> = {
  desktop: [
    { name: 'scroll shelves', at: [34, 133], deed: 'shelve', face: 'left', away: true },
    { name: 'fountain', at: [246, 124], deed: 'dip', face: 'right', away: true },
    { name: 'fountain end', at: [318, 124], deed: 'dip', face: 'right', away: true },
    { name: 'roses', at: [124, 204], deed: 'tend', face: 'right', away: true },
    { name: 'far roses', at: [368, 168], deed: 'tend', face: 'left', away: true },
    { name: 'wares', at: [452, 200], deed: 'rummage', face: 'right' },
    { name: 'plans', at: [436, 170], deed: 'hang', face: 'right', away: true },
    { name: 'crane', at: [167, 141], deed: 'mend', face: 'right' },
    { name: 'landing', at: [298, 284], deed: 'spy', face: 'right' },
    { name: 'quay', at: [398, 266], deed: 'spy', face: 'right' },
    { name: 'quay wall', at: [176, 256], deed: 'spy', face: 'left' },
  ],
  phone: [
    { name: 'scroll shelves', at: [20, 116], deed: 'shelve', face: 'left', away: true },
    { name: 'fountain', at: [118, 107], deed: 'dip', face: 'right', away: true },
    { name: 'plans', at: [172, 194], deed: 'hang', face: 'right', away: true },
    { name: 'landing', at: [134, 266], deed: 'spy', face: 'right' },
    { name: 'quay wall', at: [186, 250], deed: 'spy', face: 'right' },
    { name: 'wares', at: [178, 216], deed: 'rummage', face: 'right' },
  ],
};
