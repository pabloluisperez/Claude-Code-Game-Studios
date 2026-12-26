/**
 * Formation shapes for the arcade engine.
 *
 * Each slot is (depth, width) in [0,1]: depth 0 = own goal line, 1 = opponent
 * goal line; width 0 = left touchline, 1 = right (from the team's perspective,
 * attacking "up" the pitch). Slot 0 is always the goalkeeper.
 * `def` is the shape without the ball, `att` with it; the team AI blends the
 * two and shifts the block with the ball.
 */

import type { ArcadeFormation } from './types.js';

export interface Slot {
  readonly def: readonly [number, number];
  readonly att: readonly [number, number];
}

const GK: Slot = { def: [0.03, 0.5], att: [0.05, 0.5] };

export const FORMATIONS: Record<ArcadeFormation, readonly Slot[]> = {
  '4-4-2': [
    GK,
    { def: [0.17, 0.12], att: [0.42, 0.08] },
    { def: [0.15, 0.37], att: [0.33, 0.36] },
    { def: [0.15, 0.63], att: [0.33, 0.64] },
    { def: [0.17, 0.88], att: [0.42, 0.92] },
    { def: [0.33, 0.14], att: [0.66, 0.1] },
    { def: [0.31, 0.4], att: [0.55, 0.4] },
    { def: [0.31, 0.6], att: [0.55, 0.6] },
    { def: [0.33, 0.86], att: [0.66, 0.9] },
    { def: [0.46, 0.4], att: [0.84, 0.38] },
    { def: [0.46, 0.6], att: [0.84, 0.62] },
  ],
  '4-3-3': [
    GK,
    { def: [0.17, 0.12], att: [0.42, 0.08] },
    { def: [0.15, 0.37], att: [0.33, 0.36] },
    { def: [0.15, 0.63], att: [0.33, 0.64] },
    { def: [0.17, 0.88], att: [0.42, 0.92] },
    { def: [0.3, 0.3], att: [0.56, 0.3] },
    { def: [0.27, 0.5], att: [0.5, 0.5] },
    { def: [0.3, 0.7], att: [0.56, 0.7] },
    { def: [0.44, 0.16], att: [0.82, 0.14] },
    { def: [0.47, 0.5], att: [0.87, 0.5] },
    { def: [0.44, 0.84], att: [0.82, 0.86] },
  ],
  '3-5-2': [
    GK,
    { def: [0.15, 0.25], att: [0.34, 0.24] },
    { def: [0.14, 0.5], att: [0.3, 0.5] },
    { def: [0.15, 0.75], att: [0.34, 0.76] },
    { def: [0.3, 0.08], att: [0.66, 0.06] },
    { def: [0.29, 0.33], att: [0.56, 0.34] },
    { def: [0.26, 0.5], att: [0.5, 0.5] },
    { def: [0.29, 0.67], att: [0.56, 0.66] },
    { def: [0.3, 0.92], att: [0.66, 0.94] },
    { def: [0.46, 0.4], att: [0.85, 0.4] },
    { def: [0.46, 0.6], att: [0.85, 0.6] },
  ],
  '5-3-2': [
    GK,
    { def: [0.2, 0.08], att: [0.5, 0.06] },
    { def: [0.14, 0.3], att: [0.3, 0.3] },
    { def: [0.13, 0.5], att: [0.28, 0.5] },
    { def: [0.14, 0.7], att: [0.3, 0.7] },
    { def: [0.2, 0.92], att: [0.5, 0.94] },
    { def: [0.3, 0.3], att: [0.55, 0.3] },
    { def: [0.28, 0.5], att: [0.5, 0.5] },
    { def: [0.3, 0.7], att: [0.55, 0.7] },
    { def: [0.45, 0.4], att: [0.83, 0.4] },
    { def: [0.45, 0.6], att: [0.83, 0.6] },
  ],
};
