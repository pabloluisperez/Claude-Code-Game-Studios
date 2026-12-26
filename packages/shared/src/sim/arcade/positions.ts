/**
 * Positions and position ratings for the arcade pause menu (ADR-034).
 *
 * A slot's position comes from its formation coordinates; a player's rating
 * in a position is a weighted mix of the arcade attributes that matter there
 * (0-99). Pure and deterministic — used by the UI to show "who fits where".
 */
import { FORMATIONS } from './formations.js';
import type { ArcadeAttrs, ArcadeFormation } from './types.js';

export type ArcadePosition = 'POR' | 'LI' | 'DFC' | 'LD' | 'MI' | 'MCD' | 'MC' | 'MD' | 'EI' | 'DC' | 'ED';

/** Position label of formation slot `index` (0 = keeper). */
export function positionOf(formation: ArcadeFormation, index: number): ArcadePosition {
  if (index === 0) return 'POR';
  const slot = FORMATIONS[formation][index] ?? FORMATIONS[formation][1]!;
  const [depth, width] = slot.def;
  const side = width < 0.25 ? 'L' : width > 0.75 ? 'R' : 'C';
  if (depth < 0.22) return side === 'L' ? 'LI' : side === 'R' ? 'LD' : 'DFC';
  if (depth < 0.4) {
    if (side === 'L') return 'MI';
    if (side === 'R') return 'MD';
    return depth < 0.27 ? 'MCD' : 'MC';
  }
  return side === 'L' ? 'EI' : side === 'R' ? 'ED' : 'DC';
}

type W = Partial<Record<keyof ArcadeAttrs, number>>;
const WEIGHTS: Record<ArcadePosition, W> = {
  POR: { reflexes: 0.45, handling: 0.35, passing: 0.1, power: 0.1 },
  DFC: { tackling: 0.35, strength: 0.25, pace: 0.2, passing: 0.1, control: 0.1 },
  LI: { tackling: 0.3, pace: 0.3, stamina: 0.15, passing: 0.15, strength: 0.1 },
  LD: { tackling: 0.3, pace: 0.3, stamina: 0.15, passing: 0.15, strength: 0.1 },
  MCD: { tackling: 0.3, passing: 0.25, strength: 0.15, stamina: 0.15, vision: 0.15 },
  MC: { passing: 0.3, vision: 0.2, control: 0.15, stamina: 0.15, dribbling: 0.1, tackling: 0.1 },
  MI: { pace: 0.25, dribbling: 0.25, passing: 0.25, stamina: 0.15, shooting: 0.1 },
  MD: { pace: 0.25, dribbling: 0.25, passing: 0.25, stamina: 0.15, shooting: 0.1 },
  DC: { shooting: 0.35, pace: 0.2, dribbling: 0.15, strength: 0.15, control: 0.15 },
  EI: { pace: 0.3, dribbling: 0.3, shooting: 0.2, passing: 0.2 },
  ED: { pace: 0.3, dribbling: 0.3, shooting: 0.2, passing: 0.2 },
};

/** 0-99 rating of a player (arcade attributes) playing `pos`. */
export function positionRating(a: ArcadeAttrs, pos: ArcadePosition): number {
  let s = 0;
  for (const [k, w] of Object.entries(WEIGHTS[pos]) as [keyof ArcadeAttrs, number][]) s += a[k] * w;
  return Math.max(1, Math.min(99, Math.round(s * 99)));
}
