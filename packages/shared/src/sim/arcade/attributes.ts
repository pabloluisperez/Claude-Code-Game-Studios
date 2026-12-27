/**
 * Player attributes → arcade attributes (ADR-034 §Attributes).
 *
 * The DB carries four Spanish "axes" for every player (velocidad, resistencia,
 * agresividad, calidad) plus a few position-specific stats that may be null.
 * We prefer the specific stat when present and fall back to the axes, then
 * apply a small form/morale/fitness multiplier so the manager game (training,
 * morale, rotation) visibly changes how a player performs on the pitch.
 */

import { clamp } from './math.js';
import type { ArcadeAttrs, ArcadePlayerInput } from './types.js';

const n = (v: number | null | undefined, fallback: number): number =>
  clamp((v ?? fallback) / 100, 0, 1);

/** Weighted mix of present values (nulls skipped). */
function mix(...pairs: [number | null | undefined, number][]): number {
  let s = 0;
  let w = 0;
  for (const [v, wt] of pairs) {
    if (v === null || v === undefined) continue;
    s += v * wt;
    w += wt;
  }
  return w > 0 ? clamp(s / w / 100, 0, 1) : 0.5;
}

/**
 * Derive normalised attributes. `bonus` shifts everything (difficulty knob for
 * CPU teams). Result is deterministic and pure.
 */
export function deriveArcadeAttrs(p: ArcadePlayerInput, bonus = 0): ArcadeAttrs {
  // Condition: form 30-90, morale 0-100, fitness 0-100 → 0.9 .. 1.06
  const condition = clamp(
    0.9 + ((p.form - 30) / 60) * 0.08 + (p.morale / 100) * 0.04 + (p.fitness / 100) * 0.04,
    0.86,
    1.08,
  );
  const f = (v: number) => clamp(v * condition + bonus, 0.02, 1);

  const pace = mix([p.speed, 2], [p.velocidad, 3]);
  const shooting = mix([p.finishing, 3], [p.calidad, 2], [p.skill, 1]);
  const passing = mix([p.passing, 3], [p.vision, 1], [p.calidad, 2], [p.skill, 1]);
  const dribbling = mix([p.dribbling, 3], [p.calidad, 2], [p.velocidad, 1]);
  const tackling = mix([p.tackling, 3], [p.agresividad, 1], [p.skill, 1]);
  const strength = mix([p.strength, 2], [p.agresividad, 1], [p.resistencia, 1]);

  return {
    pace: f(pace),
    accel: f(mix([p.speed, 1], [p.velocidad, 2], [p.calidad, 1])),
    stamina: f(n(p.resistencia, 50)),
    control: f(mix([p.calidad, 2], [p.dribbling, 1], [p.skill, 1])),
    dribbling: f(dribbling),
    passing: f(passing),
    shooting: f(shooting),
    power: f(mix([p.kicking, 1], [p.strength, 1], [p.agresividad, 1], [p.calidad, 1])),
    tackling: f(tackling),
    strength: f(strength),
    // Aggression is a temperament, not a skill: not scaled by condition/bonus.
    aggression: n(p.agresividad, 50),
    vision: f(mix([p.vision, 2], [p.passing, 1], [p.skill, 1])),
    reflexes: f(mix([p.reflexes, 3], [p.calidad, 1], [p.skill, 1])),
    handling: f(mix([p.handling, 3], [p.calidad, 1], [p.skill, 1])),
  };
}
