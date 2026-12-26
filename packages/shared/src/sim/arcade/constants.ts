/**
 * Arcade engine tuning knobs (ADR-034). Gameplay values live here, never
 * inline in the engine, so balancing is a one-file job. See the GDD
 * `design/gdd/arcade-match.md` §Tuning Knobs for rationale.
 */

import type { ArcadeDifficulty } from './types.js';

export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;

// Pitch (metres)
export const PITCH_LENGTH = 105;
export const PITCH_WIDTH = 68;
export const GOAL_WIDTH = 7.32;
export const GOAL_HEIGHT = 2.44;
export const GOAL_DEPTH = 2;
export const BOX_DEPTH = 16.5;
export const BOX_WIDTH = 40.3;
export const SIX_DEPTH = 5.5;
export const POST_RADIUS = 0.12;

// Movement — attribute 0..1 maps linearly into [MIN, MAX]
export const SPEED_MIN = 5.6;
export const SPEED_MAX = 8.2;
export const SPRINT_MULT = 1.16;
export const ACCEL_MIN = 14;
export const ACCEL_MAX = 26;
/** Speed multiplier while dribbling, by dribbling attr [MIN, MAX]. */
export const DRIBBLE_SPEED_MIN = 0.8;
export const DRIBBLE_SPEED_MAX = 0.96;
/** Speed multiplier at zero energy. */
export const TIRED_SPEED_MULT = 0.78;
/** Energy drain per second sprinting / running, scaled by (1.4 - stamina). */
export const ENERGY_DRAIN_SPRINT = 0.018;
export const ENERGY_DRAIN_RUN = 0.0035;
export const ENERGY_RECOVER = 0.006;

// Ball physics
export const GRAVITY = 9.81;
export const BALL_GROUND_FRICTION = 0.9; // velocity fraction lost per second rolling
export const BALL_ROLL_DECEL = 1.6; // m/s² constant rolling resistance
export const BALL_AIR_DRAG = 0.08;
export const BALL_BOUNCE = 0.5;
export const BALL_RADIUS = 0.11;
/** Lateral aftertouch acceleration (m/s²) and duration. */
export const AFTERTOUCH_ACCEL = 9;
export const AFTERTOUCH_LIFT = 4;
export const AFTERTOUCH_TICKS = 32;

// Possession / control
export const CONTROL_RADIUS = 0.75;
export const DRIBBLE_OFFSET = 0.55;
export const KICK_NO_TOUCH_TICKS = 14;
/** Max ball speed a player can trap cleanly, by control attr [MIN, MAX]. */
export const TRAP_SPEED_MIN = 13;
export const TRAP_SPEED_MAX = 24;
export const TRAP_HEIGHT = 1.7;
export const HEADER_HEIGHT = 2.3;

// Passing
export const PASS_SPEED_MIN = 9;
export const PASS_SPEED_MAX = 25;
export const PASS_HOLD_TICKS_MAX = 30;
export const PASS_TAP_TICKS = 8;
/** Angular error σ (radians) for the worst / best passer. */
export const PASS_ERROR_WORST = 0.2;
export const PASS_ERROR_BEST = 0.025;
export const PASS_ASSIST_COS = 0.6; // cone ≈ ±53°

// Shooting
export const SHOT_SPEED_MIN = 15;
export const SHOT_SPEED_MAX = 33;
export const SHOT_CHARGE_TICKS = 36;
export const SHOT_ERROR_WORST = 0.17;
export const SHOT_ERROR_BEST = 0.03;
/** Blend of the shot direction toward the goal centre (aim assist). */
export const SHOT_AIM_ASSIST = 0.55;

// Tackling
export const SLIDE_SPEED = 9.5;
export const SLIDE_TICKS = 22;
export const SLIDE_RECOVER_TICKS = 34;
export const DOWN_TICKS = 40;
export const SLIDE_REACH = 1.05;
export const STANDING_TACKLE_REACH = 0.95;
export const STANDING_TACKLE_EVERY = 14;
export const FOUL_YELLOW_BASE = 0.12;

// Goalkeeping
export const GK_REACT_MIN_TICKS = 3;
export const GK_REACT_MAX_TICKS = 16;
export const GK_DIVE_REACH_MIN = 2.0;
export const GK_DIVE_REACH_MAX = 3.6;
export const GK_DIVE_TICKS = 30;
export const GK_HOLD_TICKS = 70;

// Rules / flow
export const RESTART_WAIT_TICKS = 50;
export const RESTART_HUMAN_TIMEOUT = 300;
export const GOAL_CELEBRATION_TICKS = 180;
export const HALFTIME_TICKS = 120;
export const DEFAULT_HALF_SECONDS = 180;

export interface DifficultyProfile {
  /** CPU reaction delay (ticks) between decisions. */
  readonly reactTicks: number;
  /** Multiplier on CPU pass/shot error. */
  readonly errorMult: number;
  /** Probability per decision that the CPU picks a sub-optimal option. */
  readonly blunder: number;
  /** CPU pressing intensity (how many players chase). */
  readonly pressers: number;
  /** Attribute bonus applied to CPU players (the "retante" knob). */
  readonly attrBonus: number;
}

export const DIFFICULTY: Record<ArcadeDifficulty, DifficultyProfile> = {
  facil: { reactTicks: 20, errorMult: 1.6, blunder: 0.3, pressers: 1, attrBonus: -0.08 },
  normal: { reactTicks: 12, errorMult: 1.15, blunder: 0.14, pressers: 1, attrBonus: 0 },
  dificil: { reactTicks: 7, errorMult: 0.9, blunder: 0.06, pressers: 2, attrBonus: 0.04 },
  leyenda: { reactTicks: 3, errorMult: 0.7, blunder: 0.02, pressers: 2, attrBonus: 0.08 },
};
