/**
 * Arcade match engine — rules + physics step (ADR-034).
 *
 *   const s = createArcadeMatch(config);
 *   while (s.phase !== 'fulltime') stepArcade(s, humanMask);
 *
 * `stepArcade` mutates the state in place (60 ticks/s, allocation-light) and
 * is fully deterministic: the only randomness is the mulberry32 stream stored
 * in `state.rng`. Feed the same masks and you get the same match.
 */

import {
  ACCEL_MAX,
  ACCEL_MIN,
  AFTERTOUCH_ACCEL,
  AFTERTOUCH_LIFT,
  BALL_AIR_DRAG,
  BALL_BOUNCE,
  BALL_GROUND_FRICTION,
  BALL_RADIUS,
  BALL_ROLL_DECEL,
  CONTROL_RADIUS,
  DIFFICULTY,
  DOWN_TICKS,
  DRIBBLE_OFFSET,
  DRIBBLE_BALL_EASE,
  DT,
  ENERGY_DRAIN_RUN,
  ENERGY_DRAIN_SPRINT,
  ENERGY_RECOVER,
  FOUL_YELLOW_BASE,
  GK_HOLD_TICKS,
  GK_REACT_MAX_TICKS,
  GK_REACT_MIN_TICKS,
  GOAL_CELEBRATION_TICKS,
  GOAL_DEPTH,
  GOAL_HEIGHT,
  GRAVITY,
  HALFTIME_TICKS,
  HEADER_HEIGHT,
  PASS_ASSIST_COS,
  PASS_HOLD_TICKS_MAX,
  PASS_TAP_TICKS,
  PITCH_LENGTH,
  PITCH_WIDTH,
  POST_RADIUS,
  RESTART_HUMAN_TIMEOUT,
  RESTART_WAIT_TICKS,
  RECEIVE_STICK_COS,
  HUMAN_SWITCH_MARGIN,
  HUMAN_AUTO_TACKLE_BONUS,
  DEFEND_ASSIST_SPEED,
  PASS_ASSIST_WIDE_COS,
  CROSS_MIN_DEPTH,
  CROSS_MIN_WIDTH,
  THROUGH_LEAD_MIN,
  THROUGH_LEAD_MAX,
  MAX_SUBS,
  PITCH_WEAR_ROLL,
  PITCH_WEAR_BAD_TOUCH,
  DEFAULT_PITCH_QUALITY,
  DEFAULT_HALF_SECONDS,
  CPU_SUB_ENERGY,
  HUMAN_POKE_REACH,
  HUMAN_POKE_BASE,
  HUMAN_POKE_MISS_TICKS,
  RESTART_BALL_RETURN_SPEED,
  RESTART_SETUP_MAX_TICKS,
  SHOT_POST_INSET_BEST,
  SHOT_TAP_POWER,
  GK_BEAT_SPEED,
  GK_BEAT_PER_MS,
  GK_BEAT_REFLEX,
  GK_BEAT_DIVE,
  SHOT_POST_INSET_WORST,
  GOAL_WIDTH,
  SHOT_CHARGE_TICKS,
  SIX_DEPTH,
  SLIDE_REACH,
  SLIDE_RECOVER_TICKS,
  SLIDE_SPEED,
  SLIDE_TICKS,
  STANDING_TACKLE_EVERY,
  STANDING_TACKLE_REACH,
  TICK_RATE,
  TRAP_HEIGHT,
  TRAP_SPEED_MAX,
  TRAP_SPEED_MIN,
  BOX_DEPTH,
  BOX_WIDTH,
} from './constants.js';
import { attackGoalX, canAct, closestTo, depthOf, dirOf, emit, GOAL_Y, kickBall, maxSpeed, other, ownGoalX, passTo, playerById, POST_HI, POST_LO, rand, shootAt, toWorld, noise, isHumanSide } from './core.js';
import { bestPass, buildTeamCtx, cpuIntent, cpuShoot, cpuTakeRestart, reactTicksFor, type Intent } from './ai.js';
import { deriveArcadeAttrs } from './attributes.js';
import { FORMATIONS } from './formations.js';
import { clamp, hashSeed, len, lerp, norm } from './math.js';
import { INPUT, type ArcadeCommand, type ArcadeConfig, type ArcadeHumanCtl, type ArcadePlayer, type ArcadeRestart, type ArcadeSide, type ArcadeState, type ArcadeStats, type RestartKind } from './types.js';

const emptyStats = (): ArcadeStats => ({
  shots: 0,
  onTarget: 0,
  possessionTicks: 0,
  passes: 0,
  passesCompleted: 0,
  tackles: 0,
  fouls: 0,
  corners: 0,
});

const newCtl = (): ArcadeHumanCtl => ({ id: null, passHold: 0, shootHold: 0, prevMask: 0, switchCooldown: 0 });

/** Create a fresh match ready for kick-off (home kicks off). */
export function createArcadeMatch(config: ArcadeConfig): ArcadeState {
  for (const t of [config.home, config.away]) {
    if (t.players.length !== 11) throw new Error(`arcade: ${t.name} needs 11 starters (got ${t.players.length})`);
  }
  const players: ArcadePlayer[] = [];
  for (const side of ['home', 'away'] as const) {
    const team = side === 'home' ? config.home : config.away;
    const bonus = config.humanSide && !isHumanSide(config, side) ? DIFFICULTY[config.difficulty].attrBonus : 0;
    team.players.forEach((pi, index) => {
      players.push({
        id: pi.id,
        name: pi.name,
        number: pi.number,
        role: index === 0 ? 'GK' : pi.role === 'GK' ? 'DEF' : pi.role,
        side,
        index,
        attrs: deriveArcadeAttrs(pi, bonus),
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        fx: 1,
        fy: 0,
        energy: 1,
        action: 'run',
        actionTicks: 0,
        ax: 0,
        ay: 0,
        sentOff: false,
        yellow: 0,
        noTouchTicks: 0,
        thinkTicks: 0,
        tx: 0,
        ty: 0,
      });
    });
  }
  const state: ArcadeState = {
    config,
    tick: 0,
    half: 1,
    halfTick: 0,
    halfTicks: Math.max(60, Math.round(config.halfSeconds * TICK_RATE)),
    phase: 'restart',
    phaseTicks: 0,
    score: { home: 0, away: 0 },
    players,
    ball: {
      x: PITCH_LENGTH / 2,
      y: PITCH_WIDTH / 2,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      owner: null,
      lastTouch: null,
      lastTouchSide: null,
      aftertouchTicks: 0,
      kdx: 1,
      kdy: 0,
      shotBy: null,
      kickedBy: null,
      prevKickedBy: null,
      humanKick: false,
    },
    restart: null,
    ctl: { home: newCtl(), away: newCtl() },
    rng: hashSeed(config.seed),
    events: [],
    stats: { home: emptyStats(), away: emptyStats() },
    attackingSide: 'home',
    pendingPass: null,
    tactics: {
      home: { formation: config.home.formation, mentality: 'balanced' },
      away: { formation: config.away.formation, mentality: 'balanced' },
    },
    subs: { home: [], away: [] },
  };
  setupKickoff(state, 'home', true);
  emit(state, { type: 'kickoff', side: 'home', playerId: null });
  return state;
}

// ── Restarts ─────────────────────────────────────────────────────────────────

function setupKickoff(state: ArcadeState, side: ArcadeSide, instant = false): void {
  const targets: number[] = [];
  for (const p of state.players) {
    const f = state.tactics[p.side].formation;
    const slot = FORMATIONS[f][p.index] ?? FORMATIONS[f][1]!;
    const depth = Math.min(slot.def[0] * 1.05, 0.46);
    const [x, y] = toWorld(state, p.side, depth, slot.def[1]);
    targets.push(x, y);
    if (p.sentOff) continue;
    p.action = 'run';
    p.actionTicks = 0;
    if (instant) {
      p.x = x;
      p.y = y;
      p.vx = p.vy = 0;
      p.fx = dirOf(state, p.side);
      p.fy = 0;
    }
  }
  // Taker: the most advanced forward of the kicking side (by formation slot).
  const mates = state.players.filter((p) => p.side === side && !p.sentOff && p.index !== 0);
  const tx = (p: ArcadePlayer) => depthOf(state, side, targets[p.index * 2 + (p.side === 'home' ? 0 : 22)]!);
  const taker = mates.reduce((a, b) => (tx(b) > tx(a) ? b : a));
  startRestart(state, 'kickoff', side, PITCH_LENGTH / 2, PITCH_WIDTH / 2, taker, instant);
  if (!instant && state.restart) state.restart.targets = targets;
}

function startRestart(state: ArcadeState, kind: RestartKind, side: ArcadeSide, x: number, y: number, taker: ArcadePlayer, instant = kind === 'gk_hold' || kind === 'penalty'): void {
  const b = state.ball;
  const sx = clamp(x, 0, PITCH_LENGTH);
  const sy = clamp(y, 0, PITCH_WIDTH);
  b.z = 0;
  b.vx = b.vy = b.vz = 0;
  b.owner = null;
  b.aftertouchTicks = 0;
  b.shotBy = null;
  b.humanKick = false;
  taker.action = 'run';
  taker.actionTicks = 0;
  const isHumanTaker = humanTakes(state, kind, side, taker);
  if (isHumanTaker) state.ctl[side].id = taker.id;
  // A human keeper may release quickly; the CPU keeper holds a moment.
  const wait = kind === 'gk_hold' ? (isHumanTaker ? 20 : GK_HOLD_TICKS) : kind === 'penalty' ? 90 : kind === 'kickoff' ? 30 : RESTART_WAIT_TICKS;
  state.restart = { kind, side, takerId: taker.id, x: sx, y: sy, wait, timeout: RESTART_HUMAN_TIMEOUT, setup: true, setupTicks: 0, targets: null };
  if (instant) {
    b.x = sx;
    b.y = sy;
    finishSetup(state, taker);
  }
  state.phase = 'restart';
  state.phaseTicks = 0;
  for (const c of [state.ctl.home, state.ctl.away]) c.passHold = c.shootHold = 0;
  state.attackingSide = side;
  state.pendingPass = null;
  if (kind === 'penalty') {
    // Everyone except taker + defending keeper leaves the box.
    const dir = dirOf(state, side);
    const gx = attackGoalX(state, side);
    for (const p of state.players) {
      if (p.sentOff || p === taker) continue;
      if (p.side !== side && p.index === 0) {
        p.x = gx - dir * 0.3;
        p.y = GOAL_Y;
        p.vx = p.vy = 0;
        p.thinkTicks = 0;
        continue;
      }
      if (Math.abs(p.x - gx) < BOX_DEPTH + 2 && Math.abs(p.y - GOAL_Y) < BOX_WIDTH / 2 + 1) {
        p.x = gx - dir * (BOX_DEPTH + 3 + (p.index % 4));
      }
    }
  }
  if (kind === 'corner' || kind === 'throw_in' || kind === 'goal_kick' || kind === 'penalty') {
    emit(state, { type: kind, side, playerId: taker.id, x: b.x, y: b.y });
  }
  if (kind === 'corner') state.stats[side].corners++;
}

/** Restarts the human takes: everything an outfielder takes, plus goal kicks and keeper distribution. */
function humanTakes(state: ArcadeState, kind: RestartKind, side: ArcadeSide, taker: ArcadePlayer): boolean {
  return isHumanSide(state.config, side) && (taker.index !== 0 || kind === 'goal_kick' || kind === 'gk_hold');
}

/** Where the taker stands for a restart at the spot (behind the ball, facing play). */
function takerSpot(state: ArcadeState, r: ArcadeRestart): [number, number, number, number] {
  if (r.kind === 'kickoff') return [r.x - dirOf(state, r.side) * 0.6, r.y, dirOf(state, r.side), 0];
  if (r.kind === 'throw_in') {
    const uy = r.y < 1 ? 1 : -1;
    return [r.x, r.y - uy * 0.3, 0, uy];
  }
  const [ux, uy] = norm(attackGoalX(state, r.side) - r.x, GOAL_Y - r.y);
  return [r.x - ux * 0.6, r.y - uy * 0.6, ux, uy];
}

/** Walk-in finished: taker on the ball, restart countdown starts. */
function finishSetup(state: ArcadeState, taker: ArcadePlayer): void {
  const r = state.restart!;
  const b = state.ball;
  const [tx, ty, fx, fy] = takerSpot(state, r);
  taker.x = tx;
  taker.y = ty;
  taker.vx = taker.vy = 0;
  taker.fx = fx;
  taker.fy = fy;
  b.x = r.x;
  b.y = r.y;
  b.z = b.vx = b.vy = b.vz = 0;
  b.owner = taker.id;
  if (r.targets) {
    // Stragglers still far away after the walk-back limit are placed.
    for (const p of state.players) {
      if (p.sentOff || p === taker) continue;
      const x = r.targets[p.index * 2 + (p.side === 'home' ? 0 : 22)]!;
      const y = r.targets[p.index * 2 + 1 + (p.side === 'home' ? 0 : 22)]!;
      if (len(p.x - x, p.y - y) > 1.5) {
        p.x = x;
        p.y = y;
      }
      p.vx = p.vy = 0;
      p.fx = dirOf(state, p.side);
      p.fy = 0;
    }
  }
  r.setup = false;
}

/**
 * Walk-in tick: the ball rolls back to the spot (ball-boy), the taker jogs
 * onto it and, on kick-offs, everyone heads back to position. Overrides the
 * intents of the players involved.
 */
function stepSetup(state: ArcadeState, intents: Intent[]): void {
  const r = state.restart!;
  const b = state.ball;
  r.setupTicks++;
  const bd = len(r.x - b.x, r.y - b.y);
  const step = RESTART_BALL_RETURN_SPEED * DT;
  if (bd <= step) {
    b.x = r.x;
    b.y = r.y;
  } else {
    b.x += ((r.x - b.x) / bd) * step;
    b.y += ((r.y - b.y) / bd) * step;
  }
  b.z = Math.max(0, b.z - 0.1);
  b.vx = b.vy = b.vz = 0;
  const go = (p: ArcadePlayer, it: Intent, x: number, y: number): number => {
    const d = len(x - p.x, y - p.y);
    const [ux, uy] = norm(x - p.x, y - p.y);
    it.mx = ux;
    it.my = uy;
    it.speed = clamp(d / 2.5, 0, 1);
    it.sprint = d > 6;
    return d;
  };
  const taker = playerById(state, r.takerId)!;
  const [tx, ty] = takerSpot(state, r);
  let done = go(taker, intents[state.players.indexOf(taker)]!, tx, ty) < 0.35 && bd < 0.05;
  if (r.targets) {
    for (let i = 0; i < state.players.length; i++) {
      const p = state.players[i]!;
      if (p.sentOff || p === taker) continue;
      const off = p.index * 2 + (p.side === 'home' ? 0 : 22);
      if (go(p, intents[i]!, r.targets[off]!, r.targets[off + 1]!) > 1.5) done = false;
    }
  }
  if (done || r.setupTicks >= RESTART_SETUP_MAX_TICKS) finishSetup(state, taker);
}

/** Restart taken: back to open play. */
function endRestart(state: ArcadeState): void {
  state.restart = null;
  state.phase = 'play';
  state.phaseTicks = 0;
}

function awardOut(state: ArcadeState): void {
  const b = state.ball;
  const last = b.lastTouchSide ?? 'home';
  if (b.y < 0 || b.y > PITCH_WIDTH) {
    const side = other(last);
    const y = b.y < 0 ? 0.2 : PITCH_WIDTH - 0.2;
    const x = clamp(b.x, 1, PITCH_LENGTH - 1);
    const taker = closestTo(state, x, y, (p) => p.side === side && p.index !== 0 && canAct(p)) ?? closestTo(state, x, y, (p) => p.side === side)!;
    startRestart(state, 'throw_in', side, x, y, taker);
    return;
  }
  // Over a goal line, not a goal.
  const atX = b.x < 0 ? 0 : PITCH_LENGTH;
  const defending: ArcadeSide = ownGoalX(state, 'home') === atX ? 'home' : 'away';
  if (last === defending) {
    const side = other(defending);
    const y = b.y < GOAL_Y ? 0.4 : PITCH_WIDTH - 0.4;
    const x = atX === 0 ? 0.4 : PITCH_LENGTH - 0.4;
    const taker = closestTo(state, x, y, (p) => p.side === side && p.index !== 0 && canAct(p))!;
    startRestart(state, 'corner', side, x, y, taker);
  } else {
    const gk = state.players.find((p) => p.side === defending && p.index === 0)!;
    const x = atX === 0 ? SIX_DEPTH : PITCH_LENGTH - SIX_DEPTH;
    const y = b.y < GOAL_Y ? GOAL_Y - 4 : GOAL_Y + 4;
    startRestart(state, 'goal_kick', defending, x, y, gk);
  }
}

function scoreGoal(state: ArcadeState, scoringSide: ArcadeSide): void {
  const b = state.ball;
  state.score[scoringSide]++;
  const scorer = playerById(state, b.lastTouch);
  const ownGoal = scorer ? scorer.side !== scoringSide : false;
  const assist = !ownGoal && b.prevKickedBy && b.prevKickedBy !== b.lastTouch ? playerById(state, b.prevKickedBy) : null;
  emit(state, {
    type: 'goal',
    side: scoringSide,
    playerId: scorer?.id ?? null,
    assistId: assist && assist.side === scoringSide ? assist.id : null,
    x: b.x,
    y: b.y,
  });
  if (b.shotBy === scoringSide) state.stats[scoringSide].onTarget++;
  if (scorer && !ownGoal) {
    scorer.action = 'celebrate';
    scorer.actionTicks = GOAL_CELEBRATION_TICKS;
  }
  b.owner = null;
  state.phase = 'goal';
  state.phaseTicks = 0;
  state.restart = null;
}

function foul(state: ArcadeState, offender: ArcadePlayer, victim: ArcadePlayer, fromBehind: boolean): void {
  emit(state, { type: 'foul', side: offender.side, playerId: offender.id, x: victim.x, y: victim.y });
  state.stats[offender.side].fouls++;
  victim.action = 'down';
  victim.actionTicks = DOWN_TICKS;
  // Discipline — aggression + reckless (from behind) raise the odds.
  const straightRed = fromBehind && rand(state) < 0.04 + offender.attrs.aggression * 0.06;
  const yellow = rand(state) < FOUL_YELLOW_BASE + offender.attrs.aggression * 0.15 + (fromBehind ? 0.25 : 0);
  if (straightRed || (yellow && offender.yellow >= 1)) {
    if (yellow) offender.yellow++;
    offender.sentOff = true;
    offender.x = -10;
    offender.y = -10;
    emit(state, { type: 'red_card', side: offender.side, playerId: offender.id });
    if (state.ctl[offender.side].id === offender.id) state.ctl[offender.side].id = null;
  } else if (yellow) {
    offender.yellow++;
    emit(state, { type: 'yellow_card', side: offender.side, playerId: offender.id });
  }
  const side = victim.side;
  const gx = attackGoalX(state, side);
  const inBox = Math.abs(victim.x - gx) < BOX_DEPTH && Math.abs(victim.y - GOAL_Y) < BOX_WIDTH / 2;
  if (inBox) {
    const shooter = state.players
      .filter((p) => p.side === side && !p.sentOff && p.index !== 0)
      .reduce((a, c) => (c.attrs.shooting > a.attrs.shooting ? c : a));
    startRestart(state, 'penalty', side, gx - dirOf(state, side) * 11, GOAL_Y, shooter);
  } else {
    startRestart(state, 'free_kick', side, victim.x, victim.y, victim.action === 'down' ? nearestFit(state, victim) : victim);
  }
}

function nearestFit(state: ArcadeState, victim: ArcadePlayer): ArcadePlayer {
  return closestTo(state, victim.x, victim.y, (p) => p.side === victim.side && p.index !== 0 && p.id !== victim.id && canAct(p)) ?? victim;
}

// ── Human input ──────────────────────────────────────────────────────────────

function inputDir(mask: number): [number, number] {
  let x = 0;
  let y = 0;
  if (mask & INPUT.LEFT) x -= 1;
  if (mask & INPUT.RIGHT) x += 1;
  if (mask & INPUT.UP) y -= 1;
  if (mask & INPUT.DOWN) y += 1;
  return norm(x, y);
}

function pickControlled(state: ArcadeState, side: ArcadeSide, exclude: string | null): ArcadePlayer | null {
  const b = state.ball;
  return closestTo(state, b.x + b.vx * 0.25, b.y + b.vy * 0.25, (p) => p.side === side && p.index !== 0 && canAct(p) && p.id !== exclude);
}

/**
 * Human pass. Tap = pass to feet (lofted automatically when the lane is
 * blocked and it is long). Hold = through ball into the receiver's run, or a
 * cross into the box from a wide attacking position. Goal kicks: tap = short
 * to a defender, hold = long ball. Assist picks the teammate nearest the stick
 * direction (narrow cone first, then a wide one) and control follows the pass.
 */
/** Receiver a human pass in direction (cx, cy) goes to (pure: no RNG). */
function humanPassTarget(state: ArcadeState, p: ArcadePlayer, cx: number, cy: number) {
  return bestPass(state, p, cx, cy, PASS_ASSIST_COS, false) ?? bestPass(state, p, cx, cy, PASS_ASSIST_WIDE_COS, false);
}

/**
 * Who would receive a pass from the controlled carrier right now with this
 * input mask (null if the human is not on the ball). Pure — safe to call from
 * the UI every frame for the receiver marker.
 */
export function previewHumanPass(state: ArcadeState, mask: number, side: ArcadeSide = state.config.humanSide === 'away' ? 'away' : 'home'): string | null {
  const p = playerById(state, state.ctl[side].id);
  if (!p || state.ball.owner !== p.id || !isHumanSide(state.config, side) || p.side !== side) return null;
  let [cx, cy] = inputDir(mask);
  if (cx === 0 && cy === 0) {
    cx = p.fx;
    cy = p.fy;
  }
  return humanPassTarget(state, p, cx, cy)?.target.id ?? null;
}

function humanPass(state: ArcadeState, p: ArcadePlayer, mask: number, hold: number, restart: RestartKind | null = null): void {
  let [cx, cy] = inputDir(mask);
  if (cx === 0 && cy === 0) {
    cx = p.fx;
    cy = p.fy;
  }
  const tap = hold <= PASS_TAP_TICKS || restart === 'throw_in';
  const power = clamp(hold / PASS_HOLD_TICKS_MAX, 0, 1);
  const opt = humanPassTarget(state, p, cx, cy);
  let receiver: string | null = opt?.target.id ?? null;
  if (tap) {
    if (opt) passTo(state, p, opt.x, opt.y, opt.lofted && restart !== 'throw_in', 1, receiver);
    else passTo(state, p, p.x + cx * 14, p.y + cy * 14, false);
  } else if (restart === 'goal_kick' || restart === 'gk_hold') {
    if (opt) passTo(state, p, opt.x, opt.y, true, lerp(0.9, 1.15, power), receiver);
    else passTo(state, p, p.x + cx * (30 + 20 * power), p.y + cy * (30 + 20 * power), true);
  } else {
    const dir = dirOf(state, p.side);
    const gx = attackGoalX(state, p.side);
    const wide = depthOf(state, p.side, p.x) > CROSS_MIN_DEPTH && Math.abs(p.y - GOAL_Y) > CROSS_MIN_WIDTH;
    if (wide) {
      // Cross: the most open teammate in the box, else the far side of the penalty spot.
      let best: ArcadePlayer | null = null;
      let bestOpen = -1;
      for (const t of state.players) {
        if (t.side !== p.side || t === p || t.sentOff || t.index === 0) continue;
        if (Math.abs(t.x - gx) > BOX_DEPTH || Math.abs(t.y - GOAL_Y) > 12) continue;
        let open = 9;
        for (const o of state.players) if (o.side !== p.side && !o.sentOff) open = Math.min(open, len(o.x - t.x, o.y - t.y));
        if (open > bestOpen) { bestOpen = open; best = t; }
      }
      const far = p.y < GOAL_Y ? 1 : -1;
      const tx = best ? best.x + best.vx * 0.6 : gx - dir * 9;
      const ty = best ? best.y + best.vy * 0.6 : GOAL_Y + far * 3;
      receiver = best?.id ?? null;
      passTo(state, p, tx, ty, true, lerp(0.95, 1.08, power), receiver);
    } else if (opt) {
      // Through ball: into space ahead of the receiver's run, along the ground.
      const t = opt.target;
      const sp = len(t.vx, t.vy);
      const [rx, ry] = norm(dir * 0.7 + (sp > 1 ? (t.vx / sp) * 0.3 : 0), sp > 1 ? (t.vy / sp) * 0.3 : 0);
      const lead = lerp(THROUGH_LEAD_MIN, THROUGH_LEAD_MAX, power);
      passTo(state, p, clamp(t.x + rx * lead, 1, PITCH_LENGTH - 1), clamp(t.y + ry * lead, 1, PITCH_WIDTH - 1), false, 1.05, receiver);
    } else {
      const d = 20 + 15 * power;
      passTo(state, p, p.x + cx * d, p.y + cy * d, false);
    }
  }
  if (receiver) state.ctl[p.side].id = receiver; // Sensible-style: control follows the pass
  state.ball.humanKick = true;
}

function humanShoot(state: ArcadeState, p: ArcadePlayer, mask: number, power: number): void {
  let [dx, dy] = inputDir(mask);
  if (dx === 0 && dy === 0) {
    dx = p.fx;
    dy = p.fy;
  }
  const gx = attackGoalX(state, p.side);
  const toGoalX = gx - p.x;
  const [gux, guy] = norm(toGoalX, GOAL_Y - p.y);
  if (dx * gux + dy * guy > 0.25) {
    // Aim assist picks a corner: stick lateral → that post, straight → open side.
    // Better finishers aim tighter to the post (harder to save, same error cone).
    let side = Math.sign(dy);
    if (Math.abs(dy) <= 0.3) {
      // No lateral input: open side of the keeper (far post if he's centred).
      const gk = state.players.find((q) => q.side !== p.side && q.index === 0 && !q.sentOff);
      const gap = gk ? gk.y - GOAL_Y : 0;
      side = Math.abs(gap) > 0.4 ? -Math.sign(gap) : p.y < GOAL_Y ? 1 : -1;
    }
    const inset = lerp(SHOT_POST_INSET_WORST, SHOT_POST_INSET_BEST, p.attrs.shooting);
    shootAt(state, p, gx, GOAL_Y + side * (GOAL_WIDTH / 2 - inset), power);
  } else {
    shootAt(state, p, p.x + dx * 30, p.y + dy * 30, power);
  }
  state.ball.humanKick = true;
}

/**
 * Human control. Returns the intent for the controlled player (or null if the
 * CPU should drive everyone this tick).
 */
function processHuman(state: ArcadeState, side: ArcadeSide, mask: number, it: Intent): ArcadePlayer | null {
  const c = state.ctl[side];
  const b = state.ball;
  const prev = c.prevMask;
  c.prevMask = mask;
  const pressed = (bit: number) => (mask & bit) !== 0 && (prev & bit) === 0;
  const released = (bit: number) => (mask & bit) === 0 && (prev & bit) !== 0;

  let p = playerById(state, c.id);
  const keeperTaking = !!p && state.restart?.takerId === p.id && (state.restart.kind === 'goal_kick' || state.restart.kind === 'gk_hold');
  if (!p || p.sentOff || p.side !== side || (p.index === 0 && !keeperTaking)) {
    p = pickControlled(state, side, null);
    c.id = p?.id ?? null;
  }
  if (!p) return null;
  const owner = playerById(state, b.owner);

  // Auto-switch: possession gained by a teammate → control the carrier.
  if (owner && owner.side === side && owner.index !== 0 && owner.id !== p.id && !state.restart) {
    p = owner;
    c.id = owner.id;
  }
  if (c.switchCooldown > 0) c.switchCooldown--;
  const defending = !owner ? state.pendingPass?.side !== side : owner.side !== side;
  if (defending && c.switchCooldown === 0 && !state.restart) {
    const best = pickControlled(state, side, null);
    if (best && best.id !== p.id) {
      const dBest = len(best.x - b.x, best.y - b.y);
      const dCur = len(p.x - b.x, p.y - b.y);
      if (dCur > dBest + HUMAN_SWITCH_MARGIN) {
        p = best;
        c.id = best.id;
        c.switchCooldown = 30;
      }
    }
  }

  const [dx, dy] = inputDir(mask);
  it.mx = dx;
  it.my = dy;
  it.speed = dx !== 0 || dy !== 0 ? 1 : 0;
  it.sprint = (mask & INPUT.SPRINT) !== 0;

  // Aftertouch on our own kick.
  if (b.humanKick && b.aftertouchTicks > 0 && !b.owner) {
    const perp = dx * -b.kdy + dy * b.kdx;
    const along = dx * b.kdx + dy * b.kdy;
    b.vx += -b.kdy * perp * AFTERTOUCH_ACCEL * DT;
    b.vy += b.kdx * perp * AFTERTOUCH_ACCEL * DT;
    if (b.z > 0.05) b.vz += -along * AFTERTOUCH_LIFT * DT;
  }

  // Restart taken by the human.
  const r = state.restart;
  if (r && r.takerId === p.id) {
    if (r.setup) return p; // walking onto the ball
    it.speed = 0;
    if (dx !== 0 || dy !== 0) {
      p.fx = dx;
      p.fy = dy;
    }
    if (r.wait > 0) {
      c.passHold = c.shootHold = 0;
      return p;
    }
    if (mask & INPUT.PASS) c.passHold++;
    if (mask & INPUT.SHOOT) c.shootHold++;
    const passGo = released(INPUT.PASS) || c.passHold >= PASS_HOLD_TICKS_MAX;
    const shootGo = r.kind !== 'throw_in' && (released(INPUT.SHOOT) || c.shootHold >= SHOT_CHARGE_TICKS);
    if (passGo && c.passHold > 0) {
      humanPass(state, p, mask, c.passHold, r.kind);
      endRestart(state);
    } else if (shootGo && c.shootHold > 0) {
      humanShoot(state, p, mask, lerp(SHOT_TAP_POWER, 1, clamp(c.shootHold / SHOT_CHARGE_TICKS, 0, 1)));
      endRestart(state);
    } else if (r.timeout <= 0) {
      cpuTakeRestart(state, p);
      endRestart(state);
    }
    if (!state.restart) c.passHold = c.shootHold = 0;
    return p;
  }
  if (state.restart) return p;

  if (owner === p) {
    if (mask & INPUT.PASS) c.passHold++;
    if (mask & INPUT.SHOOT) c.shootHold++;
    if ((released(INPUT.PASS) || c.passHold >= PASS_HOLD_TICKS_MAX) && c.passHold > 0) {
      humanPass(state, p, mask, c.passHold);
      c.passHold = c.shootHold = 0;
    } else if ((released(INPUT.SHOOT) || c.shootHold >= SHOT_CHARGE_TICKS) && c.shootHold > 0) {
      humanShoot(state, p, mask, lerp(SHOT_TAP_POWER, 1, clamp(c.shootHold / SHOT_CHARGE_TICKS, 0, 1)));
      c.passHold = c.shootHold = 0;
    }
    return p;
  }

  c.passHold = (mask & INPUT.PASS) !== 0 ? c.passHold + 1 : 0;
  c.shootHold = (mask & INPUT.SHOOT) !== 0 ? c.shootHold + 1 : 0;
  if (owner && owner.side === side && owner.index !== 0) {
    // Teammate (keeper excluded) has the ball: PASS = "¡pásala!" call.
    if (pressed(INPUT.PASS) && owner.id !== p.id) {
      passTo(state, owner, p.x + p.vx * 0.4, p.y + p.vy * 0.4, len(owner.x - p.x, owner.y - p.y) > 22, 1, p.id);
    }
    return p;
  }
  if (pressed(INPUT.PASS) && defending) {
    const nxt = pickControlled(state, side, p.id);
    if (nxt) {
      p = nxt;
      c.id = nxt.id;
      c.switchCooldown = 20;
    }
    return p;
  }
  if (pressed(INPUT.SHOOT) && owner && owner.side !== side && p.action === 'run' && p.noTouchTicks === 0 &&
      len(b.x - p.x, b.y - p.y) <= HUMAN_POKE_REACH) {
    // Close to the carrier: quick standing tackle (easy to use, no slide risk).
    const pWin = clamp(HUMAN_POKE_BASE + 0.45 * (p.attrs.tackling - owner.attrs.dribbling) + 0.2 * (p.attrs.strength - owner.attrs.strength), 0.15, 0.85);
    if (rand(state) < pWin) {
      owner.noTouchTicks = 22;
      state.stats[side].tackles++;
      emit(state, { type: 'tackle', side, playerId: p.id, x: owner.x, y: owner.y });
      gainPossession(state, p);
    } else {
      p.noTouchTicks = HUMAN_POKE_MISS_TICKS; // lunged and missed: beaten for a moment
      const [ux, uy] = norm(owner.x - p.x, owner.y - p.y);
      const fromBehind = ux * owner.fx + uy * owner.fy > 0.55;
      if (rand(state) < (fromBehind ? 0.3 : 0.08) + p.attrs.aggression * 0.1) foul(state, p, owner, fromBehind);
    }
    return p;
  }
  if (pressed(INPUT.SHOOT) && (owner ? owner.side !== side : defending) && p.action === 'run') {
    const [sx, sy] = dx !== 0 || dy !== 0 ? [dx, dy] : [p.fx, p.fy];
    p.action = 'slide';
    p.actionTicks = SLIDE_TICKS;
    p.ax = sx;
    p.ay = sy;
  }
  // Defensive assist: no stick input while they have the ball → close the
  // carrier down (goal side), so pressing does not need perfect steering.
  if (it.speed === 0 && owner && owner.side !== side && p.action === 'run') {
    const og = ownGoalX(state, side);
    const [gx, gy] = norm(og - owner.x, GOAL_Y - owner.y);
    const tx = owner.x + owner.vx * 0.3 + gx * 0.8;
    const ty = owner.y + owner.vy * 0.3 + gy * 0.8;
    const [ux, uy] = norm(tx - p.x, ty - p.y);
    it.mx = ux;
    it.my = uy;
    it.speed = len(tx - p.x, ty - p.y) > 0.5 ? DEFEND_ASSIST_SPEED : 0;
  }
  // Receiving our pass: keep going for the ball unless the stick already
  // points at it — holding the direction you passed in must not make the
  // receiver run away from his own pass.
  if (!owner && state.pendingPass?.side === side && state.pendingPass.receiver === p.id && it.speed > 0) {
    const [bx, by] = norm(b.x - p.x, b.y - p.y);
    if (it.mx * bx + it.my * by < RECEIVE_STICK_COS) it.speed = 0;
  }
  // Assist: no stick input while our pass is coming → run onto it.
  if (it.speed === 0 && !owner && state.pendingPass?.side === side) {
    const t = len(b.x - p.x, b.y - p.y) / 7;
    const [ux, uy] = norm(b.x + b.vx * t * 0.5 - p.x, b.y + b.vy * t * 0.5 - p.y);
    it.mx = ux;
    it.my = uy;
    it.speed = 0.9;
  }
  return p;
}

// ── Movement ─────────────────────────────────────────────────────────────────

function movePlayer(state: ArcadeState, p: ArcadePlayer, it: Intent): void {
  if (p.sentOff) return;
  if (p.noTouchTicks > 0) p.noTouchTicks--;
  const b = state.ball;
  const withBall = b.owner === p.id;

  if (p.action === 'slide') {
    const k = p.actionTicks / SLIDE_TICKS;
    p.vx = p.ax * SLIDE_SPEED * (0.4 + 0.6 * k);
    p.vy = p.ay * SLIDE_SPEED * (0.4 + 0.6 * k);
    if (--p.actionTicks <= 0) {
      p.action = 'down';
      p.actionTicks = SLIDE_RECOVER_TICKS;
    }
  } else if (p.action === 'dive') {
    p.vx = p.ax * 0.9;
    p.vy = p.ay;
    p.ax *= 0.93;
    p.ay *= 0.93;
    if (--p.actionTicks <= 0) {
      p.action = 'down';
      p.actionTicks = 14;
    }
  } else if (p.action === 'down') {
    p.vx *= 0.85;
    p.vy *= 0.85;
    if (--p.actionTicks <= 0) p.action = 'run';
  } else {
    if (p.action === 'celebrate' && --p.actionTicks <= 0) p.action = 'run';
    const frozen = state.restart?.takerId === p.id && !state.restart.setup;
    const vmax = maxSpeed(p, withBall, it.sprint) * it.speed;
    const tvx = frozen ? 0 : it.mx * vmax;
    const tvy = frozen ? 0 : it.my * vmax;
    let accel = lerp(ACCEL_MIN, ACCEL_MAX, p.attrs.accel);
    if (withBall) accel *= lerp(0.55, 1, p.attrs.dribbling);
    const dvx = tvx - p.vx;
    const dvy = tvy - p.vy;
    const dv = len(dvx, dvy);
    const maxDv = accel * DT;
    if (dv > maxDv) {
      p.vx += (dvx / dv) * maxDv;
      p.vy += (dvy / dv) * maxDv;
    } else {
      p.vx = tvx;
      p.vy = tvy;
    }
    // Energy.
    const sp = len(p.vx, p.vy);
    const drain = it.sprint && sp > 1 ? ENERGY_DRAIN_SPRINT : sp > 4 ? ENERGY_DRAIN_RUN : -ENERGY_RECOVER;
    // Fatigue is scaled to the match length so a 4-minute and a 10-minute match
    // both show a full game's worth of tiredness (stamina must matter).
    const fscale = clamp((DEFAULT_HALF_SECONDS * TICK_RATE) / state.halfTicks, 0.5, 2);
    p.energy = clamp(p.energy - drain * (drain > 0 ? (1.4 - p.attrs.stamina) * fscale : 1) * DT, 0, 1);
  }

  p.x = clamp(p.x + p.vx * DT, -3, PITCH_LENGTH + 3);
  p.y = clamp(p.y + p.vy * DT, -3, PITCH_WIDTH + 3);

  const sp = len(p.vx, p.vy);
  if (p.action === 'run' || p.action === 'celebrate') {
    if (sp > 0.6) {
      p.fx = p.vx / sp;
      p.fy = p.vy / sp;
    } else if (!withBall && state.restart?.takerId !== p.id) {
      const [ux, uy] = norm(b.x - p.x, b.y - p.y);
      if (ux !== 0 || uy !== 0) {
        p.fx = ux;
        p.fy = uy;
      }
    }
  }
}

// ── Ball ─────────────────────────────────────────────────────────────────────

function updateBall(state: ArcadeState): void {
  const b = state.ball;
  const owner = playerById(state, b.owner);
  if (owner) {
    if (state.restart) {
      b.x = state.restart.x;
      b.y = state.restart.y;
      b.vx = b.vy = 0;
      b.z = 0;
      return;
    }
    const sp = len(owner.vx, owner.vy);
    const off = DRIBBLE_OFFSET + sp * 0.05 * (1.2 - owner.attrs.dribbling);
    const tx = owner.x + owner.fx * off;
    const ty = owner.y + owner.fy * off;
    // Ease toward the dribble point (no snapping when the carrier turns);
    // fresh possession or a big gap snaps so contests stay well-defined.
    const gap = len(tx - b.x, ty - b.y);
    const k = gap > 1.6 ? 1 : DRIBBLE_BALL_EASE;
    b.x += (tx - b.x) * k + owner.vx * DT * (1 - k);
    b.y += (ty - b.y) * k + owner.vy * DT * (1 - k);
    b.z = 0;
    b.vx = owner.vx;
    b.vy = owner.vy;
    b.vz = 0;
    return;
  }
  if (b.aftertouchTicks > 0) b.aftertouchTicks--;
  // Vertical.
  if (b.z > 0 || b.vz > 0) {
    b.vz -= GRAVITY * DT;
    b.z += b.vz * DT;
    if (b.z <= 0) {
      b.z = 0;
      if (b.vz < -1.8) {
        b.vz = -b.vz * BALL_BOUNCE;
        b.vx *= 0.88;
        b.vy *= 0.88;
      } else b.vz = 0;
    }
  }
  // Horizontal.
  const sp = len(b.vx, b.vy);
  if (sp > 0) {
    let nsp: number;
    if (b.z <= 0.01) nsp = sp - (BALL_GROUND_FRICTION * sp + BALL_ROLL_DECEL * (1 + PITCH_WEAR_ROLL * pitchWear(state))) * DT;
    else nsp = sp * (1 - BALL_AIR_DRAG * DT);
    if (nsp <= 0.05) {
      b.vx = b.vy = 0;
    } else {
      b.vx *= nsp / sp;
      b.vy *= nsp / sp;
    }
  }
  b.x += b.vx * DT;
  b.y += b.vy * DT;
}

/** Posts / crossbar / goal / out-of-play. Returns true if play stopped. */
function checkBoundaries(state: ArcadeState): boolean {
  const b = state.ball;
  // Posts (both goals, both posts).
  for (const gx of [0, PITCH_LENGTH]) {
    for (const py of [POST_LO, POST_HI]) {
      const dx = b.x - gx;
      const dy = b.y - py;
      const d = len(dx, dy);
      if (d < POST_RADIUS + BALL_RADIUS && b.z < GOAL_HEIGHT) {
        const [nx, ny] = norm(dx, dy);
        const vn = b.vx * nx + b.vy * ny;
        if (vn < 0) {
          b.vx -= 1.7 * vn * nx;
          b.vy -= 1.7 * vn * ny;
          b.x = gx + nx * (POST_RADIUS + BALL_RADIUS + 0.01);
          b.y = py + ny * (POST_RADIUS + BALL_RADIUS + 0.01);
          emit(state, { type: 'post', side: b.lastTouchSide, playerId: b.lastTouch });
        }
      }
    }
  }
  const crossedLeft = b.x < 0;
  const crossedRight = b.x > PITCH_LENGTH;
  if (crossedLeft || crossedRight) {
    const inMouth = b.y > POST_LO + BALL_RADIUS && b.y < POST_HI - BALL_RADIUS;
    if (inMouth && b.z < GOAL_HEIGHT) {
      const atX = crossedLeft ? 0 : PITCH_LENGTH;
      const scoring: ArcadeSide = attackGoalX(state, 'home') === atX ? 'home' : 'away';
      scoreGoal(state, scoring);
      return true;
    }
    if (inMouth && b.z < GOAL_HEIGHT + 0.25 && b.vz <= 1) {
      // Crossbar.
      b.vx = -b.vx * 0.55;
      b.vz = -Math.abs(b.vz) * 0.5 - 0.5;
      b.x = crossedLeft ? 0.05 : PITCH_LENGTH - 0.05;
      emit(state, { type: 'post', side: b.lastTouchSide, playerId: b.lastTouch });
      return false;
    }
    b.owner = null;
    awardOut(state);
    return true;
  }
  if (b.y < 0 || b.y > PITCH_WIDTH) {
    b.owner = null;
    awardOut(state);
    return true;
  }
  return false;
}

function gainPossession(state: ArcadeState, p: ArcadePlayer): void {
  const b = state.ball;
  if (state.pendingPass) {
    if (state.pendingPass.side === p.side && state.pendingPass.kicker !== p.id) state.stats[p.side].passesCompleted++;
    state.pendingPass = null;
  }
  b.owner = p.id;
  b.lastTouch = p.id;
  b.lastTouchSide = p.side;
  b.shotBy = null;
  b.aftertouchTicks = 0;
  b.z = 0;
  b.vz = 0;
  state.attackingSide = p.side;
  p.thinkTicks = Math.max(p.thinkTicks, reactTicksFor(state, p.side) + 10);
  if (isHumanSide(state.config, p.side) && p.index !== 0) state.ctl[p.side].id = p.id;
}

function keeperCanHandle(state: ArcadeState, gk: ArcadePlayer): boolean {
  const gx = ownGoalX(state, gk.side);
  return Math.abs(state.ball.x - gx) < BOX_DEPTH && Math.abs(state.ball.y - GOAL_Y) < BOX_WIDTH / 2;
}

/** Ball ↔ player interactions while the ball is loose. */
function looseBallContacts(state: ArcadeState, humans: readonly HumanTick[]): void {
  const b = state.ball;
  const maskOf = (q: ArcadePlayer): number | null => humans.find((h) => h.p === q)?.mask ?? null;
  const bsp = len(b.vx, b.vy);

  // Goalkeepers first (hands).
  for (const gk of state.players) {
    if (gk.index !== 0 || gk.sentOff || gk.noTouchTicks > 0 || gk.action === 'down') continue;
    if (!keeperCanHandle(state, gk)) continue;
    const reach = gk.action === 'dive' ? 1.35 : 0.95;
    if (b.z > 2.7 || len(b.x - gk.x, b.y - gk.y) > reach) continue;
    const shot = b.shotBy !== null && b.shotBy !== gk.side;
    if (!shot && bsp < 11) {
      gainPossession(state, gk);
      startRestart(state, 'gk_hold', gk.side, b.x, b.y, gk);
      return;
    }
    const beatP = clamp((bsp - GK_BEAT_SPEED) * GK_BEAT_PER_MS - gk.attrs.reflexes * GK_BEAT_REFLEX + (gk.action === 'dive' ? GK_BEAT_DIVE : -GK_BEAT_DIVE), 0, 0.55);
    if (rand(state) < beatP) {
      b.vx *= 0.8;
      b.vy *= 0.8;
      gk.noTouchTicks = 25;
      continue;
    }
    if (shot) {
      state.stats[b.shotBy!].onTarget++;
      emit(state, { type: 'save', side: gk.side, playerId: gk.id, x: b.x, y: b.y });
    }
    const catchP = clamp(0.3 + gk.attrs.handling * 0.65 - (bsp - 14) * 0.03 - (gk.action === 'dive' ? 0.15 : 0), 0.05, 0.95);
    if (rand(state) < catchP) {
      gainPossession(state, gk);
      startRestart(state, 'gk_hold', gk.side, b.x, b.y, gk);
      return;
    }
    // Parry.
    const outDir = dirOf(state, gk.side);
    b.vx = outDir * (3 + rand(state) * 5) + b.vx * -0.15;
    b.vy = b.vy * 0.3 + noise(state) * 9;
    b.vz = 1.5 + rand(state) * 3;
    b.lastTouch = gk.id;
    b.lastTouchSide = gk.side;
    b.shotBy = null;
    gk.noTouchTicks = 18;
    return;
  }

  // Outfield: closest eligible player within reach.
  let best: ArcadePlayer | null = null;
  let bd = Infinity;
  for (const p of state.players) {
    if (p.sentOff || p.noTouchTicks > 0 || p.action === 'down' || p.action === 'dive') continue;
    if (p.index === 0 && keeperCanHandle(state, p)) continue;
    const reach = p.action === 'slide' ? SLIDE_REACH : CONTROL_RADIUS;
    const d = len(b.x - p.x, b.y - p.y);
    const hm = maskOf(p);
    const wantsHeader = hm !== null ? (hm & INPUT.SHOOT) !== 0 : depthOf(state, p.side, b.x) > 0.8;
    const maxZ = wantsHeader ? HEADER_HEIGHT : TRAP_HEIGHT;
    if (d <= reach && b.z <= maxZ && d < bd) {
      bd = d;
      best = p;
    }
  }
  if (!best) return;
  const p = best;

  if (p.action === 'slide') {
    b.vx = p.ax * (6 + 4 * p.attrs.tackling) + b.vx * 0.2;
    b.vy = p.ay * (6 + 4 * p.attrs.tackling) + b.vy * 0.2;
    b.vz = 0.5;
    b.lastTouch = p.id;
    b.lastTouchSide = p.side;
    b.shotBy = null;
    b.humanKick = false;
    state.pendingPass = null;
    p.noTouchTicks = 10;
    return;
  }

  const rvx = b.vx - p.vx;
  const rvy = b.vy - p.vy;
  const rel = len(rvx, rvy);
  const humanMask = maskOf(p);
  const isHumanP = humanMask !== null;
  const mask = humanMask ?? 0;
  const attackingThird = depthOf(state, p.side, p.x) > 0.72;
  const gx = attackGoalX(state, p.side);
  const dGoal = len(gx - p.x, GOAL_Y - p.y);

  // First-time finish (volley / header): human holding SHOOT, CPU instinct in the box.
  const cpuFirstTime = !isHumanP && attackingThird && dGoal < 20 && (b.z > 0.5 || rel > 10) && rand(state) < 0.3 + p.attrs.shooting * 0.35;
  if ((isHumanP && (mask & INPUT.SHOOT) !== 0) || cpuFirstTime) {
    const header = b.z > 1.0;
    const power = header ? 0.55 : 0.85;
    b.owner = null;
    if (isHumanP) humanShoot(state, p, mask, power);
    else cpuShoot(state, p, power);
    if (header) state.ball.vz = Math.min(state.ball.vz, 1.2);
    return;
  }
  if (isHumanP && (mask & INPUT.PASS) !== 0 && b.z < 1.2) {
    b.owner = null;
    humanPass(state, p, mask, state.ctl[p.side].passHold);
    state.ctl[p.side].passHold = 0;
    return;
  }

  // Cutting out a fast opposition pass is a reflex test, one try per contact.
  if (state.pendingPass && state.pendingPass.side !== p.side && rel > 8) {
    const cutP = clamp(0.3 + p.attrs.control * 0.35 + p.attrs.tackling * 0.15 - (rel - 8) * 0.035, 0.08, 0.75);
    if (rand(state) >= cutP) {
      p.noTouchTicks = 12;
      return;
    }
  }

  const trapMax = lerp(TRAP_SPEED_MIN, TRAP_SPEED_MAX, p.attrs.control);
  const badP = clamp((rel - trapMax) / 8 + (b.z > 1.1 ? 0.3 * (1 - p.attrs.control) : 0) + PITCH_WEAR_BAD_TOUCH * pitchWear(state) * (1 - p.attrs.control), 0, 0.9);
  if (rand(state) < badP) {
    b.vx = b.vx * 0.35 + noise(state) * 3.5;
    b.vy = b.vy * 0.35 + noise(state) * 3.5;
    b.vz = rand(state) * 1.5;
    b.lastTouch = p.id;
    b.lastTouchSide = p.side;
    b.shotBy = null;
    b.humanKick = false;
    p.noTouchTicks = 12;
    return;
  }
  gainPossession(state, p);
}

/** Tackles on the ball carrier (slides + standing challenges). */
function carrierContests(state: ArcadeState): void {
  const b = state.ball;
  const c = playerById(state, b.owner);
  if (!c || state.restart) return;
  for (const d of state.players) {
    if (d.side === c.side || d.sentOff || d.noTouchTicks > 0) continue;
    const dBall = len(b.x - d.x, b.y - d.y);
    const dBody = len(c.x - d.x, c.y - d.y);
    if (d.action === 'slide') {
      if (dBall > SLIDE_REACH && dBody > SLIDE_REACH * 0.9) continue;
      const [ux, uy] = norm(c.x - d.x, c.y - d.y);
      const fromBehind = ux * c.fx + uy * c.fy > 0.55;
      const pWin = clamp(0.32 + 0.55 * d.attrs.tackling - 0.38 * c.attrs.dribbling + (dBall < dBody ? 0.15 : 0) - (fromBehind ? 0.35 : 0), 0.05, 0.9);
      d.noTouchTicks = 50;
      if (rand(state) < pWin) {
        b.owner = null;
        b.vx = d.ax * 7.5 + c.vx * 0.3;
        b.vy = d.ay * 7.5 + c.vy * 0.3;
        b.vz = 0.4;
        b.lastTouch = d.id;
        b.lastTouchSide = d.side;
        c.noTouchTicks = 18;
        state.stats[d.side].tackles++;
        emit(state, { type: 'tackle', side: d.side, playerId: d.id, x: c.x, y: c.y });
        return;
      }
      const pFoul = clamp(0.3 + (fromBehind ? 0.4 : 0) + d.attrs.aggression * 0.2 - c.attrs.dribbling * 0.25, 0.05, 0.95);
      if (rand(state) < pFoul) {
        foul(state, d, c, fromBehind);
        return;
      }
      continue; // carrier hurdles the challenge
    }
    if (d.action !== 'run' || dBall > STANDING_TACKLE_REACH) continue;
    if ((state.tick + d.index * 3) % STANDING_TACKLE_EVERY !== 0) continue;
    if (d.index === 0 && keeperCanHandle(state, d)) {
      // Keeper smothers at the carrier's feet.
      if (rand(state) < 0.25 + d.attrs.handling * 0.45 - c.attrs.dribbling * 0.2) {
        emit(state, { type: 'save', side: d.side, playerId: d.id, x: b.x, y: b.y });
        gainPossession(state, d);
        startRestart(state, 'gk_hold', d.side, b.x, b.y, d);
        return;
      }
      continue;
    }
    const humanD = isHumanSide(state.config, d.side) && d.id === state.ctl[d.side].id;
    const pSteal = clamp(0.16 + (humanD ? HUMAN_AUTO_TACKLE_BONUS : 0) + 0.42 * (d.attrs.tackling - c.attrs.dribbling) + 0.22 * (d.attrs.strength - c.attrs.strength), 0.04, 0.7);
    if (rand(state) < pSteal) {
      c.noTouchTicks = 22;
      state.stats[d.side].tackles++;
      emit(state, { type: 'tackle', side: d.side, playerId: d.id, x: c.x, y: c.y });
      gainPossession(state, d);
      return;
    }
  }
}

// ── Step ─────────────────────────────────────────────────────────────────────

/** A human's player + mask for this tick. */
interface HumanTick {
  p: ArcadePlayer | null;
  mask: number;
}

/**
 * Advance the match by one tick (1/60 s). `mask` is the human side's input;
 * in live 1v1 (`humanSide: 'both'`) `mask` is home's and `mask2` away's.
 */
export function stepArcade(state: ArcadeState, mask = 0, mask2 = 0): void {
  if (state.phase === 'fulltime') return;
  state.tick++;
  state.phaseTicks++;

  if (state.phase === 'goal') {
    updateBall(state);
    const b = state.ball;
    // Ball rests in the net.
    if (b.x < -GOAL_DEPTH) { b.x = -GOAL_DEPTH; b.vx = 0; }
    if (b.x > PITCH_LENGTH + GOAL_DEPTH) { b.x = PITCH_LENGTH + GOAL_DEPTH; b.vx = 0; }
    b.vx *= 0.9;
    b.vy *= 0.9;
    for (const p of state.players) {
      p.vx *= 0.9;
      p.vy *= 0.9;
      p.x += p.vx * DT;
      p.y += p.vy * DT;
      if (p.action === 'celebrate' && --p.actionTicks <= 0) p.action = 'run';
    }
    if (state.phaseTicks >= GOAL_CELEBRATION_TICKS) {
      const conceding = state.events[state.events.length - 1]?.side === 'home' ? 'away' : 'home';
      setupKickoff(state, conceding);
    }
    return;
  }
  if (state.phase === 'halftime') {
    if (state.phaseTicks >= HALFTIME_TICKS) {
      state.half = 2;
      state.halfTick = 0;
      for (const p of state.players) p.energy = Math.min(1, p.energy + 0.25);
      setupKickoff(state, 'away', true);
      emit(state, { type: 'kickoff', side: 'away', playerId: null });
    }
    return;
  }

  // Clock.
  state.halfTick++;
  if (state.halfTick >= state.halfTicks) {
    state.restart = null;
    state.ball.owner = null;
    if (state.half === 1) {
      state.phase = 'halftime';
      state.phaseTicks = 0;
      emit(state, { type: 'halftime', side: null, playerId: null });
    } else {
      state.phase = 'fulltime';
      emit(state, { type: 'fulltime', side: null, playerId: null });
    }
    return;
  }

  // Restart countdowns (CPU takers act when the wait expires).
  const r = state.restart;
  if (r && !r.setup) {
    if (r.wait > 0) r.wait--;
    else r.timeout--;
    const taker = playerById(state, r.takerId);
    const humanTaker = !!taker && humanTakes(state, r.kind, r.side, taker);
    if (taker && !humanTaker && r.wait <= 0) {
      cpuTakeRestart(state, taker);
      endRestart(state);
    }
  }

  // CPU manager: fresh legs for its most tired outfielders in the 2nd half.
  if (state.half === 2 && !state.restart && (state.halfTick === Math.floor(state.halfTicks * 0.35) || state.halfTick === Math.floor(state.halfTicks * 0.65))) {
    cpuSubstitutions(state);
  }

  // Intents.
  const ctx = buildTeamCtx(state);
  const intents: Intent[] = state.players.map(() => ({ mx: 0, my: 0, speed: 0, sprint: false }));
  const hs = state.config.humanSide;
  const sides: [ArcadeSide, number][] = hs === 'both' ? [['home', mask], ['away', mask2]] : hs ? [[hs, mask]] : [];
  const humans: HumanTick[] = [];
  const humanIntents = new Map<ArcadePlayer, Intent>();
  for (const [side, m] of sides) {
    const it: Intent = { mx: 0, my: 0, speed: 0, sprint: false };
    const p = processHuman(state, side, m, it);
    humans.push({ p, mask: m });
    if (p) humanIntents.set(p, it);
  }
  for (let i = 0; i < state.players.length; i++) {
    const p = state.players[i]!;
    const hi = humanIntents.get(p);
    if (hi) intents[i] = hi;
    else cpuIntent(state, p, intents[i]!, ctx);
  }
  if (state.restart?.setup) stepSetup(state, intents);
  // A kick inside processHuman/cpu may have ended a restart; also CPU kicks may
  // have released the ball. Movement next.
  for (let i = 0; i < state.players.length; i++) movePlayer(state, state.players[i]!, intents[i]!);

  updateBall(state);
  if (state.phase === 'play') {
    if (checkBoundaries(state)) return;
    if (state.ball.owner) carrierContests(state);
    else looseBallContacts(state, humans);
    const owner = state.ball.owner ? playerById(state, state.ball.owner) : null;
    const possSide = owner?.side ?? state.attackingSide;
    if (possSide) state.stats[possSide].possessionTicks++;
  }
}

// ── Manager commands (subs / tactics) ────────────────────────────────────────

/**
 * Apply a manager command (pause-menu substitution or tactic change). Returns
 * false (and changes nothing) if it is not legal right now — the server replay
 * uses the same check, so a tampered log cannot field ineligible players.
 */
export function applyArcadeCommand(state: ArcadeState, cmd: ArcadeCommand): boolean {
  if (state.phase === 'fulltime') return false;
  if (cmd.kind === 'formation') {
    if (!(cmd.formation in FORMATIONS)) return false;
    state.tactics[cmd.side].formation = cmd.formation;
    return true;
  }
  if (cmd.kind === 'mentality') {
    if (cmd.mentality !== 'defensive' && cmd.mentality !== 'balanced' && cmd.mentality !== 'attacking') return false;
    state.tactics[cmd.side].mentality = cmd.mentality;
    return true;
  }
  const used = state.subs[cmd.side];
  if (used.length >= MAX_SUBS || used.includes(cmd.inId)) return false;
  const team = cmd.side === 'home' ? state.config.home : state.config.away;
  const incoming = team.bench?.find((b) => b.id === cmd.inId);
  const i = state.players.findIndex((p) => p.id === cmd.outId && p.side === cmd.side);
  if (!incoming || i < 0) return false;
  const out = state.players[i]!;
  if (out.sentOff) return false;
  const bonus = state.config.humanSide && !isHumanSide(state.config, cmd.side) ? DIFFICULTY[state.config.difficulty].attrBonus : 0;
  // The substitute comes on from the halfway touchline and runs to position.
  const sy = out.y < PITCH_WIDTH / 2 ? 0 : PITCH_WIDTH;
  const p: ArcadePlayer = {
    ...out,
    id: incoming.id,
    name: incoming.name,
    number: incoming.number,
    role: out.index === 0 ? 'GK' : incoming.role === 'GK' ? 'DEF' : incoming.role,
    attrs: deriveArcadeAttrs(incoming, bonus),
    x: PITCH_LENGTH / 2,
    y: sy,
    vx: 0,
    vy: 0,
    energy: 1,
    action: 'run',
    actionTicks: 0,
    yellow: 0,
    noTouchTicks: 0,
    thinkTicks: 0,
  };
  state.players[i] = p;
  used.push(incoming.id);
  const b = state.ball;
  if (b.owner === out.id) b.owner = null;
  if (state.restart?.takerId === out.id) {
    // Hand the restart to the substitute (he walks in).
    state.restart = { ...state.restart, takerId: p.id, setup: true, setupTicks: 0 };
    b.owner = null;
  }
  if (state.ctl[cmd.side].id === out.id) state.ctl[cmd.side].id = null;
  if (state.pendingPass?.receiver === out.id) state.pendingPass.receiver = null;
  emit(state, { type: 'substitution', side: cmd.side, playerId: p.id, assistId: out.id });
  return true;
}

/** CPU sides swap up to two tired outfielders for same-role substitutes. */
function cpuSubstitutions(state: ArcadeState): void {
  for (const side of ['home', 'away'] as const) {
    if (isHumanSide(state.config, side)) continue;
    const bench = (side === 'home' ? state.config.home : state.config.away).bench ?? [];
    const tired = state.players
      .filter((p) => p.side === side && p.index !== 0 && !p.sentOff && p.energy < CPU_SUB_ENERGY && p.id !== state.ball.owner)
      .sort((a, b) => a.energy - b.energy);
    let made = 0;
    for (const p of tired) {
      if (made >= 2 || state.subs[side].length >= MAX_SUBS) break;
      const sub = bench.find((b) => !state.subs[side].includes(b.id) && b.role === p.role) ?? bench.find((b) => !state.subs[side].includes(b.id) && b.role !== 'GK');
      if (sub && applyArcadeCommand(state, { tick: state.tick, side, kind: 'sub', outId: p.id, inId: sub.id })) made++;
    }
  }
}

/** 0 (perfect surface) .. 1 (ruined) from the stadium's pitch quality. */
function pitchWear(state: ArcadeState): number {
  return clamp(1 - (state.config.ambience?.pitch ?? DEFAULT_PITCH_QUALITY), 0, 1);
}
