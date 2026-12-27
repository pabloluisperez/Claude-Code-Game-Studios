/**
 * Arcade engine tuning knobs (ADR-034). Gameplay values live here, never
 * inline in the engine, so balancing is a one-file job. See the GDD
 * `design/gdd/arcade-match.md` §Tuning Knobs for rationale.
 */

import type { ArcadeDifficulty } from './types.js';

/**
 * Bump whenever engine behaviour changes what an input log replays to.
 * Stored in each session's config; replays from another version are not
 * re-simulated (the viewer falls back to re-enacted goal clips).
 */
export const ARCADE_ENGINE_VERSION = 5;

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
export const ENERGY_DRAIN_SPRINT = 0.022;
export const ENERGY_DRAIN_RUN = 0.005;
export const ENERGY_RECOVER = 0.006;

// Ball physics
export const GRAVITY = 9.81;
export const BALL_GROUND_FRICTION = 0.9; // velocity fraction lost per second rolling
export const BALL_ROLL_DECEL = 1.6; // m/s² constant rolling resistance
export const BALL_AIR_DRAG = 0.08;
export const BALL_BOUNCE = 0.5;
export const BALL_RADIUS = 0.11;
/** Worn pitch (wear 0..1): extra rolling resistance (fraction) and bad-touch chance. */
export const PITCH_WEAR_ROLL = 0.6;
export const PITCH_WEAR_BAD_TOUCH = 0.18;
export const DEFAULT_PITCH_QUALITY = 0.8;
export const DEFAULT_CROWD = 0.7;
/** Lateral aftertouch acceleration (m/s²) and duration. */
export const AFTERTOUCH_ACCEL = 9;
export const AFTERTOUCH_LIFT = 4;
export const AFTERTOUCH_TICKS = 32;

// Possession / control
export const CONTROL_RADIUS = 0.75;
export const DRIBBLE_OFFSET = 0.55;
/** Per-tick easing of the ball toward the dribble point (1 = glued). */
export const DRIBBLE_BALL_EASE = 0.3;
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
/** Teammates closer than this are not pass targets (m). */
export const MIN_PASS_DIST = 2.2;
/** Receiver keeps the human's stick only if it points within ~±72° of the ball. */
export const RECEIVE_STICK_COS = 0.3;
/** Fallback assist cone when nobody is in the narrow one (≈ ±80°). */
export const PASS_ASSIST_WIDE_COS = 0.17;
/** Human passing is assisted: error multiplier vs the raw passer error. */
export const HUMAN_PASS_ERROR_MULT = 0.7;
/** Held pass from here (depth fraction, metres off the centre line) is a cross. */
export const CROSS_MIN_DEPTH = 0.72;
export const CROSS_MIN_WIDTH = 14;
/** Through ball: metres ahead of the receiver, by charge. */
export const THROUGH_LEAD_MIN = 5;
export const THROUGH_LEAD_MAX = 13;

// Shooting
export const SHOT_SPEED_MIN = 15;
export const SHOT_SPEED_MAX = 33;
export const SHOT_CHARGE_TICKS = 36;
/** Power of a tapped (uncharged) human shot; full charge = 1. Taps must still be shots, not toe-pokes. */
export const SHOT_TAP_POWER = 0.5;
export const SHOT_ERROR_WORST = 0.17;
export const SHOT_ERROR_BEST = 0.03;
/** Human aim assist: distance inside the post the shot aims at, by shooting attr. */
export const SHOT_POST_INSET_WORST = 1.25;
export const SHOT_POST_INSET_BEST = 0.6;

// Tackling
export const SLIDE_SPEED = 9.5;
export const SLIDE_TICKS = 22;
export const SLIDE_RECOVER_TICKS = 34;
export const DOWN_TICKS = 40;
export const SLIDE_REACH = 1.05;
export const STANDING_TACKLE_REACH = 0.95;
export const STANDING_TACKLE_EVERY = 14;
export const FOUL_YELLOW_BASE = 0.12;
/** Human SHOOT next to the carrier = standing tackle: reach (m), base win chance, miss recovery ticks. */
export const HUMAN_POKE_REACH = 2.4;
export const HUMAN_POKE_BASE = 0.55;
export const HUMAN_POKE_MISS_TICKS = 16;
/** Extra win chance for automatic standing challenges by the human-controlled defender. */
export const HUMAN_AUTO_TACKLE_BONUS = 0.12;
/** Defensive assist speed (fraction of max) when the human leaves the stick idle. */
export const DEFEND_ASSIST_SPEED = 0.85;
/** Auto-switch on defence when another player is this many metres closer. */
export const HUMAN_SWITCH_MARGIN = 3;

// Goalkeeping
export const GK_REACT_MIN_TICKS = 4;
export const GK_REACT_MAX_TICKS = 20;
export const GK_DIVE_REACH_MIN = 1.3;
export const GK_DIVE_REACH_MAX = 3.4;
export const GK_DIVE_TICKS = 30;
export const GK_HOLD_TICKS = 70;
/** Chance a shot beats a keeper who touches it: (speed - BEAT_SPEED)·PER_MS − reflexes·REFLEX ± DIVE (stretching vs set). */
export const GK_BEAT_SPEED = 16;
export const GK_BEAT_PER_MS = 0.05;
export const GK_BEAT_REFLEX = 0.42;
export const GK_BEAT_DIVE = 0.09;

// Rules / flow
export const RESTART_WAIT_TICKS = 50;
export const RESTART_HUMAN_TIMEOUT = 300;
export const GOAL_CELEBRATION_TICKS = 130;
/** Restart walk-in: ball-boy return speed (m/s) and max walk-in before stragglers are placed. */
export const RESTART_BALL_RETURN_SPEED = 18;
export const RESTART_SETUP_MAX_TICKS = 150;
export const HALFTIME_TICKS = 120;
export const DEFAULT_HALF_SECONDS = 180;
/** Substitutions allowed per team in an arcade match. */
export const MAX_SUBS = 5;
/** CPU subs outfielders below this energy (2nd half, two checkpoints). */
export const CPU_SUB_ENERGY = 0.55;
/** Team-shape depth shift by mentality (fraction of pitch length). */
export const MENTALITY_SHIFT = { defensive: -0.07, balanced: 0, attacking: 0.07 } as const;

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
  facil: { reactTicks: 24, errorMult: 1.8, blunder: 0.35, pressers: 1, attrBonus: -0.14 },
  normal: { reactTicks: 18, errorMult: 1.35, blunder: 0.22, pressers: 1, attrBonus: -0.07 },
  dificil: { reactTicks: 14, errorMult: 1.15, blunder: 0.13, pressers: 1, attrBonus: -0.01 },
  leyenda: { reactTicks: 9, errorMult: 0.95, blunder: 0.08, pressers: 2, attrBonus: 0.03 },
};
