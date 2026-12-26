/**
 * Arcade engine — shared helpers used by both the rules/physics step
 * (engine.ts) and the CPU brain (ai.ts). Pure functions over ArcadeState.
 */

import {
  CONTROL_RADIUS,
  DIFFICULTY,
  HUMAN_PASS_ERROR_MULT,
  GOAL_WIDTH,
  KICK_NO_TOUCH_TICKS,
  PASS_ERROR_BEST,
  PASS_ERROR_WORST,
  PASS_SPEED_MAX,
  PASS_SPEED_MIN,
  PITCH_LENGTH,
  PITCH_WIDTH,
  SHOT_ERROR_BEST,
  SHOT_ERROR_WORST,
  AFTERTOUCH_TICKS,
  GRAVITY,
  BALL_GROUND_FRICTION,
  BALL_ROLL_DECEL,
  SPEED_MIN,
  SPEED_MAX,
  SPRINT_MULT,
  DRIBBLE_SPEED_MIN,
  DRIBBLE_SPEED_MAX,
  TIRED_SPEED_MULT,
  SHOT_SPEED_MIN,
  SHOT_SPEED_MAX,
  GK_REACT_MAX_TICKS,
  GK_REACT_MIN_TICKS,
} from './constants.js';
import { clamp, len, lerp, norm, rngNext, rotateSmall } from './math.js';
import type { ArcadeEvent, ArcadePlayer, ArcadeSide, ArcadeState } from './types.js';

export const other = (s: ArcadeSide): ArcadeSide => (s === 'home' ? 'away' : 'home');

/** +1 if `side` attacks toward x = PITCH_LENGTH in the current half, else -1. */
export function dirOf(state: ArcadeState, side: ArcadeSide): 1 | -1 {
  const homeRight = state.half === 1;
  return (side === 'home') === homeRight ? 1 : -1;
}

/** x of the goal `side` is attacking. */
export const attackGoalX = (state: ArcadeState, side: ArcadeSide): number =>
  dirOf(state, side) === 1 ? PITCH_LENGTH : 0;
/** x of the goal `side` defends. */
export const ownGoalX = (state: ArcadeState, side: ArcadeSide): number =>
  dirOf(state, side) === 1 ? 0 : PITCH_LENGTH;

export const GOAL_Y = PITCH_WIDTH / 2;
export const POST_LO = GOAL_Y - GOAL_WIDTH / 2;
export const POST_HI = GOAL_Y + GOAL_WIDTH / 2;

/** Team-relative (depth 0..1 from own goal, width 0..1) → world (x, y). */
export function toWorld(state: ArcadeState, side: ArcadeSide, depth: number, width: number): [number, number] {
  return dirOf(state, side) === 1
    ? [depth * PITCH_LENGTH, width * PITCH_WIDTH]
    : [(1 - depth) * PITCH_LENGTH, (1 - width) * PITCH_WIDTH];
}

/** World x → depth from `side`'s own goal (0..1). */
export function depthOf(state: ArcadeState, side: ArcadeSide, x: number): number {
  return dirOf(state, side) === 1 ? x / PITCH_LENGTH : 1 - x / PITCH_LENGTH;
}
export function widthOf(state: ArcadeState, side: ArcadeSide, y: number): number {
  return dirOf(state, side) === 1 ? y / PITCH_WIDTH : 1 - y / PITCH_WIDTH;
}

/** Uniform [0,1) from the match PRNG (advances state.rng). */
export function rand(state: ArcadeState): number {
  const [v, next] = rngNext(state.rng);
  state.rng = next;
  return v;
}
/** Triangular noise in (-1, 1), mean 0 — cheap bell curve. */
export const noise = (state: ArcadeState): number => rand(state) + rand(state) - 1;

export function playerById(state: ArcadeState, id: string | null): ArcadePlayer | null {
  if (!id) return null;
  for (const p of state.players) if (p.id === id) return p;
  return null;
}

export function teamOf(state: ArcadeState, side: ArcadeSide): ArcadePlayer[] {
  return state.players.filter((p) => p.side === side && !p.sentOff);
}

/** Is this side driven by a human (single-player side, or either side in live 1v1)? */
export const isHumanSide = (config: { humanSide: ArcadeSide | 'both' | null }, side: ArcadeSide): boolean =>
  config.humanSide === side || config.humanSide === 'both';

export const isHuman = (state: ArcadeState, p: ArcadePlayer): boolean =>
  isHumanSide(state.config, p.side) && state.ctl[p.side].id === p.id;

export function emit(state: ArcadeState, e: Omit<ArcadeEvent, 'tick' | 'minute'>): void {
  state.events.push({ ...e, tick: state.tick, minute: Math.max(1, matchMinute(state)) });
}

/** Can this player act (move / touch the ball)? */
export const canAct = (p: ArcadePlayer): boolean =>
  !p.sentOff && p.action !== 'down' && !(p.action === 'slide' && p.actionTicks <= 0);

/** Max running speed right now (pace, energy, dribbling). */
export function maxSpeed(p: ArcadePlayer, withBall: boolean, sprint: boolean): number {
  let v = lerp(SPEED_MIN, SPEED_MAX, p.attrs.pace);
  if (sprint && p.energy > 0.05) v *= SPRINT_MULT;
  if (withBall) v *= lerp(DRIBBLE_SPEED_MIN, DRIBBLE_SPEED_MAX, p.attrs.dribbling);
  v *= lerp(TIRED_SPEED_MULT, 1, clamp(p.energy * 1.4, 0, 1));
  return v;
}

/** Error multiplier from fatigue + pressure (nearest opponent distance). */
export function pressureFactor(state: ArcadeState, p: ArcadePlayer): number {
  let nearest = 99;
  for (const o of state.players) {
    if (o.side === p.side || o.sentOff) continue;
    const d = len(o.x - p.x, o.y - p.y);
    if (d < nearest) nearest = d;
  }
  const pressure = nearest < 3 ? (3 - nearest) / 3 : 0;
  return 1 + pressure * 0.6 + (1 - p.energy) * 0.5;
}

export function cpuErrorMult(state: ArcadeState, p: ArcadePlayer): number {
  return isHumanSide(state.config, p.side) ? 1 : DIFFICULTY[state.config.difficulty].errorMult;
}

/** Release the ball from `p` with velocity (dir * speed) + lift. */
export function kickBall(
  state: ArcadeState,
  p: ArcadePlayer,
  dx: number,
  dy: number,
  speed: number,
  vz: number,
  isShot: boolean,
): void {
  const b = state.ball;
  const [ux, uy] = norm(dx, dy);
  b.owner = null;
  b.vx = ux * speed;
  b.vy = uy * speed;
  b.vz = vz;
  b.z = Math.max(b.z, 0.05);
  b.kdx = ux;
  b.kdy = uy;
  b.aftertouchTicks = AFTERTOUCH_TICKS;
  b.shotBy = isShot ? p.side : null;
  b.humanKick = false;
  if (b.kickedBy !== p.id) b.prevKickedBy = b.kickedBy;
  b.kickedBy = p.id;
  b.lastTouch = p.id;
  b.lastTouchSide = p.side;
  p.noTouchTicks = KICK_NO_TOUCH_TICKS;
  if (dx !== 0 || dy !== 0) {
    p.fx = ux;
    p.fy = uy;
  }
  state.attackingSide = p.side;
  state.pendingPass = isShot ? null : { side: p.side, kicker: p.id, receiver: null };
  if (!isShot) state.stats[p.side].passes++;
}

/**
 * Ground distance a ball kicked at speed v rolls before stopping (approx, with
 * the engine's friction model) — used to size passes.
 */
export function rollDistance(v: number): number {
  // Integrate dv/dt = -(F v + D) numerically, coarse 0.05 s steps.
  let d = 0;
  let s = v;
  for (let i = 0; i < 400 && s > 0.2; i++) {
    d += s * 0.05;
    s -= (BALL_GROUND_FRICTION * s + BALL_ROLL_DECEL) * 0.05;
  }
  return d;
}

/** Inverse of rollDistance: speed so the ball still has `arrive` m/s at distance d. */
export function speedForDistance(d: number, arrive: number): number {
  let lo = PASS_SPEED_MIN * 0.5;
  let hi = PASS_SPEED_MAX * 1.2;
  const need = d + rollDistance(arrive);
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2;
    if (rollDistance(mid) < need) lo = mid;
    else hi = mid;
  }
  return clamp(hi, PASS_SPEED_MIN, PASS_SPEED_MAX);
}

/** Time (s) for a ground ball at speed v to travel d (approx). */
export function travelTime(v: number, d: number): number {
  let t = 0;
  let x = 0;
  let s = v;
  for (let i = 0; i < 400 && x < d; i++) {
    if (s <= 0.2) return 99;
    x += s * 0.05;
    s -= (BALL_GROUND_FRICTION * s + BALL_ROLL_DECEL) * 0.05;
    t += 0.05;
  }
  return t;
}

/**
 * Execute a pass from `p` to a point (tx, ty). Lofted passes fly over
 * defenders. Accuracy depends on passing, pressure, fatigue, distance.
 */
export function passTo(state: ArcadeState, p: ArcadePlayer, tx: number, ty: number, lofted: boolean, powerScale = 1, receiverId: string | null = null): void {
  const dx = tx - p.x;
  const dy = ty - p.y;
  const d = len(dx, dy);
  const sigma =
    lerp(PASS_ERROR_WORST, PASS_ERROR_BEST, p.attrs.passing) *
    pressureFactor(state, p) *
    cpuErrorMult(state, p) *
    (isHumanSide(state.config, p.side) ? HUMAN_PASS_ERROR_MULT : 1) *
    (1 + d / 60);
  const [ex, ey] = rotateSmall(dx, dy, clamp(noise(state) * sigma, -0.6, 0.6));
  if (lofted) {
    // Flight time grows with distance; vz from ballistic arc, horizontal speed d / T.
    const T = clamp(0.55 + d / 28, 0.6, 2.0);
    const vz = (GRAVITY * T) / 2;
    const vh = (d / T) * (0.96 + noise(state) * sigma * 0.5) * powerScale;
    kickBall(state, p, ex, ey, vh, vz, false);
  } else {
    const v = speedForDistance(d, 7) * (1 + noise(state) * sigma * 0.4) * powerScale;
    kickBall(state, p, ex, ey, clamp(v, PASS_SPEED_MIN, PASS_SPEED_MAX), 0.6, false);
  }
  if (state.pendingPass) state.pendingPass.receiver = receiverId;
}

/**
 * Shoot from `p` toward (tx, ty) at height-ish `lift` with power 0..1.
 * Error scales with shooting attr, power, pressure, fatigue.
 */
export function shootAt(state: ArcadeState, p: ArcadePlayer, tx: number, ty: number, power: number, liftBase = 0.4): void {
  const dx = tx - p.x;
  const dy = ty - p.y;
  const sigma =
    lerp(SHOT_ERROR_WORST, SHOT_ERROR_BEST, p.attrs.shooting) *
    (0.8 + power * 0.35) *
    pressureFactor(state, p) *
    cpuErrorMult(state, p);
  const [ex, ey] = rotateSmall(dx, dy, clamp(noise(state) * sigma, -0.6, 0.6));
  const speed = lerp(SHOT_SPEED_MIN, SHOT_SPEED_MAX, power * (0.55 + 0.45 * p.attrs.power));
  const vz = liftBase + power * 2.2 + noise(state) * sigma * 6;
  kickBall(state, p, ex, ey, speed, Math.max(0.3, vz), true);
  // The defending keeper needs a reflex-dependent moment to react.
  for (const gk of state.players) {
    if (gk.side !== p.side && gk.index === 0) gk.thinkTicks = gkReactTicks(gk.attrs.reflexes);
  }
  state.stats[p.side].shots++;
  emit(state, { type: 'shot', side: p.side, playerId: p.id, x: p.x, y: p.y });
}

/** GK reaction delay for a shot (ticks), from reflexes. */
export const gkReactTicks = (reflexes: number): number => Math.round(lerp(GK_REACT_MAX_TICKS, GK_REACT_MIN_TICKS, reflexes));

/** Closest player (optionally filtered) to a point. Deterministic tie-break by array order. */
export function closestTo(
  state: ArcadeState,
  x: number,
  y: number,
  filter: (p: ArcadePlayer) => boolean,
): ArcadePlayer | null {
  let best: ArcadePlayer | null = null;
  let bd = Infinity;
  for (const p of state.players) {
    if (p.sentOff || !filter(p)) continue;
    const d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
    if (d < bd) {
      bd = d;
      best = p;
    }
  }
  return best;
}

/** Predict where `p` can meet the (loose) ball — 2 fixed-point iterations. */
export function interceptPoint(state: ArcadeState, p: ArcadePlayer, speed: number): [number, number] {
  const b = state.ball;
  let t = 0;
  let px = b.x;
  let py = b.y;
  for (let i = 0; i < 3; i++) {
    t = clamp(len(px - p.x, py - p.y) / Math.max(speed, 1), 0, 2);
    const decay = clamp(1 - BALL_GROUND_FRICTION * t * 0.5, 0.2, 1);
    px = b.x + b.vx * t * decay;
    py = b.y + b.vy * t * decay;
  }
  return [clamp(px, 0, PITCH_LENGTH), clamp(py, 0, PITCH_WIDTH)];
}

/** Distance from point P to segment AB. */
export function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const abx = bx - ax;
  const aby = by - ay;
  const l2 = abx * abx + aby * aby;
  const t = l2 > 0 ? clamp(((px - ax) * abx + (py - ay) * aby) / l2, 0, 1) : 0;
  return len(px - (ax + abx * t), py - (ay + aby * t));
}

/** Is the ball close enough to `p` to be controlled? */
export const nearBall = (state: ArcadeState, p: ArcadePlayer, r = CONTROL_RADIUS): boolean =>
  len(state.ball.x - p.x, state.ball.y - p.y) <= r;

/** Minute shown on the scoreboard (1-90). */
export function matchMinute(state: ArcadeState): number {
  const frac = clamp(state.halfTick / state.halfTicks, 0, 1);
  return (state.half - 1) * 45 + Math.min(45, Math.floor(frac * 45) + (frac > 0 ? 1 : 0));
}
