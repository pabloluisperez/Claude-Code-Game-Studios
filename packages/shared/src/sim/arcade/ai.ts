/**
 * Arcade engine — CPU brain (ADR-034 §AI).
 *
 * Every non-human player gets an Intent each tick (desired direction, speed
 * fraction, sprint). The ball carrier additionally decides shoot / pass /
 * dribble, throttled by a reaction delay that depends on difficulty — that
 * delay (plus decision noise) is what makes "Leyenda" harder than "Fácil",
 * not cheating on speed. Attributes drive the outcomes (accuracy, tackles).
 */

import { DIFFICULTY, MENTALITY_SHIFT, MIN_PASS_DIST, GK_DIVE_REACH_MAX, GK_DIVE_REACH_MIN, GK_DIVE_TICKS, PITCH_LENGTH, PITCH_WIDTH, BOX_DEPTH, SLIDE_TICKS } from './constants.js';
import {
  GOAL_Y,
  POST_HI,
  POST_LO,
  attackGoalX,
  canAct,
  closestTo,
  depthOf,
  distToSegment,
  interceptPoint,
  maxSpeed,
  noise,
  ownGoalX,
  passTo,
  playerById,
  rand,
  shootAt,
  toWorld,
  widthOf,
  dirOf,
  isHumanSide,
} from './core.js';
import { FORMATIONS } from './formations.js';
import { clamp, len, lerp, norm } from './math.js';
import type { ArcadePlayer, ArcadeSide, ArcadeState } from './types.js';

export interface Intent {
  mx: number;
  my: number;
  /** Fraction of max speed 0..1. */
  speed: number;
  sprint: boolean;
}

/** Per-tick team context computed once before player AI runs. */
export interface TeamCtx {
  pressers: Record<ArcadeSide, Set<string>>;
  chaser: Record<ArcadeSide, string | null>;
}

export const reactTicksFor = (state: ArcadeState, side: ArcadeSide): number =>
  isHumanSide(state.config, side) ? 10 : DIFFICULTY[state.config.difficulty].reactTicks;

export function buildTeamCtx(state: ArcadeState): TeamCtx {
  const b = state.ball;
  const owner = playerById(state, b.owner);
  const ctx: TeamCtx = { pressers: { home: new Set(), away: new Set() }, chaser: { home: null, away: null } };
  for (const side of ['home', 'away'] as const) {
    if (owner && owner.side !== side) {
      let n = isHumanSide(state.config, side) ? 1 : DIFFICULTY[state.config.difficulty].pressers;
      const human = isHumanSide(state.config, side) ? playerById(state, state.ctl[side].id) : null;
      if (human && len(human.x - b.x, human.y - b.y) < 12) n = 0; // the human is pressing
      const cands = state.players
        .filter((p) => p.side === side && !p.sentOff && p.index !== 0 && p.id !== state.ctl[side].id && canAct(p))
        .map((p) => ({ p, d: len(p.x - owner.x, p.y - owner.y) }))
        .sort((a, c) => a.d - c.d || a.p.index - c.p.index);
      for (let i = 0; i < n && i < cands.length; i++) ctx.pressers[side].add(cands[i]!.p.id);
    } else if (!owner) {
      // Loose ball: one chaser per team (GK only inside own box).
      const inOwnBox = depthOf(state, side, b.x) < BOX_DEPTH / PITCH_LENGTH && Math.abs(b.y - GOAL_Y) < 20;
      const c = closestTo(state, b.x + b.vx * 0.3, b.y + b.vy * 0.3, (p) =>
        p.side === side && canAct(p) && p.id !== state.ctl[side].id && (p.index !== 0 || inOwnBox),
      );
      const pp = state.pendingPass;
      const recv = pp && pp.side === side && pp.receiver ? playerById(state, pp.receiver) : null;
      ctx.chaser[side] = recv && canAct(recv) && recv.id !== state.ctl[side].id ? recv.id : (c?.id ?? null);
    }
  }
  return ctx;
}

function moveTo(p: ArcadePlayer, tx: number, ty: number, it: Intent, urgent: boolean): void {
  const dx = tx - p.x;
  const dy = ty - p.y;
  const d = len(dx, dy);
  if (d < 0.35) {
    it.mx = 0;
    it.my = 0;
    it.speed = 0;
    it.sprint = false;
    return;
  }
  const [ux, uy] = norm(dx, dy);
  it.mx = ux;
  it.my = uy;
  it.speed = clamp(d / 2.5, 0.25, 1);
  it.sprint = urgent && d > 4 && p.energy > 0.25;
}

/** Formation target for `p` given ball position and whether its team attacks. */
export function shapeTarget(state: ArcadeState, p: ArcadePlayer, attacking: boolean): [number, number] {
  const tac = state.tactics[p.side];
  const slot = FORMATIONS[tac.formation][p.index] ?? FORMATIONS[tac.formation][1]!;
  const bd = depthOf(state, p.side, state.ball.x);
  const bw = widthOf(state, p.side, state.ball.y);
  let depth = (attacking ? slot.att[0] : slot.def[0]) + (p.index === 0 ? 0 : MENTALITY_SHIFT[tac.mentality]);
  depth += (bd - (attacking ? 0.55 : 0.4)) * (attacking ? 0.45 : 0.55);
  if (!attacking && p.role !== 'FWD') depth = Math.min(depth, bd - 0.03);
  depth = clamp(depth, 0.04, attacking ? 0.92 : 0.82);
  const width = clamp(lerp(attacking ? slot.att[1] : slot.def[1], bw, attacking ? 0.12 : 0.3), 0.04, 0.96);
  return toWorld(state, p.side, depth, width);
}

// ── Goalkeeper ───────────────────────────────────────────────────────────────

function goalkeeperAI(state: ArcadeState, p: ArcadePlayer, it: Intent, ctx: TeamCtx): void {
  const b = state.ball;
  const gx = ownGoalX(state, p.side);
  const dir = dirOf(state, p.side);
  if (b.owner === p.id) return;
  if (p.action === 'dive') return;

  // Incoming shot / fast ball toward goal.
  const towardGoal = (gx - b.x) * b.vx > 0 && Math.abs(b.vx) > 6 && !b.owner;
  if (towardGoal) {
    if (p.thinkTicks > 0) {
      p.thinkTicks--;
      it.speed = 0;
      return;
    }
    const t = (p.x - b.x) / b.vx;
    if (t > 0 && t < 2.5) {
      const predY = b.y + b.vy * t;
      const onTarget = predY > POST_LO - 1.2 && predY < POST_HI + 1.2;
      if (onTarget) {
        const dy = predY - p.y;
        const run = maxSpeed(p, false, true) * t * 0.8;
        const reach = lerp(GK_DIVE_REACH_MIN, GK_DIVE_REACH_MAX, p.attrs.reflexes);
        if (Math.abs(dy) > run + 0.4 && t < 0.7) {
          p.action = 'dive';
          p.actionTicks = GK_DIVE_TICKS;
          const lateral = Math.min(Math.abs(dy), reach) / 0.42;
          p.ax = 0;
          p.ay = dy > 0 ? lateral : -lateral;
          return;
        }
        moveTo(p, p.x, clamp(predY, POST_LO - 0.5, POST_HI + 0.5), it, true);
        it.speed = 1;
        it.sprint = true;
        return;
      }
    }
  }

  // Rush out: loose ball chaser inside the box, or 1v1 with a carrier close by.
  if (ctx.chaser[p.side] === p.id) {
    const [ix, iy] = interceptPoint(state, p, maxSpeed(p, false, true));
    moveTo(p, ix, iy, it, true);
    return;
  }
  const owner = playerById(state, b.owner);
  if (owner && owner.side !== p.side) {
    const dOwnerGoal = len(owner.x - gx, owner.y - GOAL_Y);
    if (dOwnerGoal < 13 && Math.abs(owner.y - GOAL_Y) < 12) {
      // Close the angle: come off the line toward the carrier.
      const [ux, uy] = norm(owner.x - gx, owner.y - GOAL_Y);
      const r = clamp(dOwnerGoal * 0.45, 1, 6) * (0.7 + 0.5 * p.attrs.reflexes);
      moveTo(p, gx + ux * r, GOAL_Y + uy * r, it, true);
      return;
    }
  }

  // Positioning on the ball–goal-centre line.
  const dBall = len(b.x - gx, b.y - GOAL_Y);
  const [ux, uy] = norm(b.x - gx, b.y - GOAL_Y);
  const r = clamp(dBall * 0.12, 0.8, state.attackingSide === p.side && dBall > 45 ? 14 : 5);
  let ty = GOAL_Y + uy * r;
  if (r < 6) ty = clamp(ty, POST_LO - 0.6, POST_HI + 0.6);
  const tx = gx + (ux === 0 ? dir * r : ux * r);
  moveTo(p, tx, ty, it, false);
  it.speed = Math.min(1, it.speed * 1.2);
}

// ── Carrier ──────────────────────────────────────────────────────────────────

interface PassOption {
  target: ArcadePlayer;
  x: number;
  y: number;
  lofted: boolean;
  score: number;
}

/**
 * Score all pass options for `p`. `cone` (optional unit vector) restricts
 * direction (human assist). `noisy=false` makes the choice a pure function of
 * the state (no RNG draw) — used for human passes so the on-screen receiver
 * preview always matches who actually gets the ball.
 */
export function bestPass(state: ArcadeState, p: ArcadePlayer, coneX = 0, coneY = 0, coneCos = -2, noisy = true): PassOption | null {
  let best: PassOption | null = null;
  const pd = depthOf(state, p.side, p.x);
  const opps = state.players.filter((o) => o.side !== p.side && !o.sentOff);
  for (const t of state.players) {
    if (t.side !== p.side || t.id === p.id || t.sentOff || !canAct(t)) continue;
    const lead = 0.45;
    const tx = clamp(t.x + t.vx * lead, 1, PITCH_LENGTH - 1);
    const ty = clamp(t.y + t.vy * lead, 1, PITCH_WIDTH - 1);
    const dx = tx - p.x;
    const dy = ty - p.y;
    const d = len(dx, dy);
    if (d < MIN_PASS_DIST || d > 55) continue;
    if (coneCos > -2) {
      const c = (dx * coneX + dy * coneY) / d;
      if (c < coneCos) continue;
    }
    let open = 12;
    let lane = 99;
    for (const o of opps) {
      open = Math.min(open, len(o.x - tx, o.y - ty));
      lane = Math.min(lane, distToSegment(o.x, o.y, p.x, p.y, tx, ty));
    }
    const progress = (depthOf(state, p.side, tx) - pd) * PITCH_LENGTH;
    const lofted = lane < 2.0 && d > 18;
    let score = progress * 0.05 + open * 0.07 - d * 0.012;
    if (t.index === 0) score -= 0.8;
    if (lane < 2.0 && !lofted) score -= 1.1;
    if (lofted) score -= 0.35 + (1 - p.attrs.passing) * 0.4 + (open < 3 ? 0.5 : 0);
    if (open < 1.8) score -= 0.5;
    if (depthOf(state, p.side, tx) > 0.78) score += 0.25;
    if (noisy) score += noise(state) * (1 - p.attrs.vision) * 0.35;
    if (coneCos > -2) score += ((dx * coneX + dy * coneY) / d) * 0.6; // prefer the aimed one
    if (!noisy && coneCos > -2) {
      // Human assist: the teammate you point at wins — alignment first, then
      // the nearer one; a blocked lane or the keeper only break ties.
      const align = (dx * coneX + dy * coneY) / d;
      score = align * 3 - d * 0.03 + Math.min(open, 6) * 0.04 - (lane < 1.2 && !lofted ? 0.5 : 0) - (t.index === 0 ? 0.6 : 0);
    }
    if (!best || score > best.score) best = { target: t, x: tx, y: ty, lofted, score };
  }
  return best;
}

function nearestOpponent(state: ArcadeState, p: ArcadePlayer): { o: ArcadePlayer | null; d: number } {
  let o: ArcadePlayer | null = null;
  let d = 99;
  for (const q of state.players) {
    if (q.side === p.side || q.sentOff) continue;
    const dd = len(q.x - p.x, q.y - p.y);
    if (dd < d) {
      d = dd;
      o = q;
    }
  }
  return { o, d };
}

/** CPU shot: aim at the post away from the keeper. */
export function cpuShoot(state: ArcadeState, p: ArcadePlayer, power: number): void {
  const gx = attackGoalX(state, p.side);
  const gk = state.players.find((q) => q.side !== p.side && q.index === 0 && !q.sentOff);
  const aimHi = gk ? gk.y < GOAL_Y : rand(state) < 0.5;
  const ty = aimHi ? POST_HI - 0.55 : POST_LO + 0.55;
  shootAt(state, p, gx, ty, power);
}

function carrierAI(state: ArcadeState, p: ArcadePlayer, it: Intent): void {
  const gx = attackGoalX(state, p.side);
  const dG = len(gx - p.x, GOAL_Y - p.y);
  const prof = DIFFICULTY[state.config.difficulty];
  const isCpuTeam = !isHumanSide(state.config, p.side);

  if (p.thinkTicks > 0) {
    p.thinkTicks--;
  } else {
    p.thinkTicks = reactTicksFor(state, p.side) + 8 + Math.floor(rand(state) * 14);
    const { d: pressure } = nearestOpponent(state, p);
    const angleOk = Math.abs(p.y - GOAL_Y) < dG * 0.85;
    const range = 16 + 12 * p.attrs.shooting;
    if (angleOk && (dG < 10 || (dG < range && rand(state) < 0.18 + 0.55 * (1 - dG / range)))) {
      cpuShoot(state, p, clamp(0.55 + dG / 40 + rand(state) * 0.2, 0.5, 1));
      return;
    }
    const opt = bestPass(state, p);
    const blunder = isCpuTeam && rand(state) < prof.blunder;
    // Value of dribbling on: open space ahead.
    let space = 10;
    const dir = dirOf(state, p.side);
    for (const o of state.players) {
      if (o.side === p.side || o.sentOff) continue;
      const ahead = (o.x - p.x) * dir;
      if (ahead > -1 && ahead < 12 && Math.abs(o.y - p.y) < 5) space = Math.min(space, len(o.x - p.x, o.y - p.y));
    }
    const dribbleValue = space * 0.1 + p.attrs.dribbling * 0.45 - (pressure < 2 ? 0.6 : 0);
    if (opt && (blunder || (pressure < 1.7 && opt.score > 0.2) || opt.score > dribbleValue + 0.3)) {
      if (blunder) {
        const mates = state.players.filter((q) => q.side === p.side && q.id !== p.id && !q.sentOff);
        const m = mates[Math.floor(rand(state) * mates.length)]!;
        passTo(state, p, m.x, m.y, rand(state) < 0.4);
      } else {
        passTo(state, p, opt.x, opt.y, opt.lofted, 1, opt.target.id);
      }
      return;
    }
  }

  // Dribble: toward goal with avoidance.
  const dir = dirOf(state, p.side);
  const depth = depthOf(state, p.side, p.x);
  let tx = p.x + dir * 10;
  let ty = depth > 0.62 ? lerp(p.y, GOAL_Y, 0.35) : p.y;
  let ax = tx - p.x;
  let ay = ty - p.y;
  [ax, ay] = norm(ax, ay);
  for (const o of state.players) {
    if (o.side === p.side || o.sentOff) continue;
    const dx = p.x - o.x;
    const dy = p.y - o.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < 36 && (o.x - p.x) * dir > -2) {
      ax += (dx / d2) * 3.5;
      ay += (dy / d2) * 5;
    }
  }
  if (p.y < 3) ay += 1;
  if (p.y > PITCH_WIDTH - 3) ay -= 1;
  [ax, ay] = norm(ax, ay);
  it.mx = ax;
  it.my = ay;
  it.speed = 1;
  it.sprint = p.energy > 0.35 && depth > 0.45;
  tx = ty = 0;
}

// ── Off-ball ─────────────────────────────────────────────────────────────────

function supportAI(state: ArcadeState, p: ArcadePlayer, it: Intent, owner: ArcadePlayer): void {
  let [tx, ty] = shapeTarget(state, p, true);
  const od = depthOf(state, p.side, owner.x);
  if (p.role === 'FWD') {
    // Runs in behind once the carrier is in the middle third.
    const depth = clamp(Math.max(depthOf(state, p.side, tx), od + 0.14), 0, 0.93);
    [tx] = toWorld(state, p.side, depth, widthOf(state, p.side, ty));
  }
  if (len(tx - owner.x, ty - owner.y) > 28 && p.role === 'MID') {
    tx = lerp(tx, owner.x, 0.35);
    ty = lerp(ty, owner.y, 0.35);
  }
  moveTo(p, tx, ty, it, p.role === 'FWD' && od > 0.5);
}

function defendAI(state: ArcadeState, p: ArcadePlayer, it: Intent, owner: ArcadePlayer, ctx: TeamCtx): void {
  const gx = ownGoalX(state, p.side);
  if (ctx.pressers[p.side].has(p.id)) {
    // Goal-side approach on the carrier.
    const [gux, guy] = norm(gx - owner.x, GOAL_Y - owner.y);
    const tx = owner.x + owner.vx * 0.25 + gux * 0.7;
    const ty = owner.y + owner.vy * 0.25 + guy * 0.7;
    moveTo(p, tx, ty, it, true);
    const d = len(state.ball.x - p.x, state.ball.y - p.y);
    if (p.thinkTicks > 0) p.thinkTicks--;
    else {
      p.thinkTicks = reactTicksFor(state, p.side);
      const facing = ((state.ball.x - p.x) * p.fx + (state.ball.y - p.y) * p.fy) / Math.max(d, 0.01);
      const inOwnBox = depthOf(state, p.side, owner.x) < 0.17 && Math.abs(owner.y - GOAL_Y) < 20;
      const slideChance = (0.04 + p.attrs.aggression * 0.1 + p.attrs.tackling * 0.08) * (inOwnBox ? 0.3 : 1);
      if (d < 2.4 && d > 0.8 && facing > 0.75 && rand(state) < slideChance) {
        const [ux, uy] = norm(state.ball.x - p.x, state.ball.y - p.y);
        p.action = 'slide';
        p.actionTicks = SLIDE_TICKS;
        p.ax = ux;
        p.ay = uy;
      }
    }
    return;
  }
  let [tx, ty] = shapeTarget(state, p, false);
  // Zonal marking: defenders and midfielders pick up the nearest attacker in their zone.
  if (p.role === 'DEF' || p.role === 'MID') {
    let mark: ArcadePlayer | null = null;
    let md = p.role === 'DEF' ? 11 : 7;
    for (const o of state.players) {
      if (o.side === p.side || o.sentOff || o.id === owner.id || o.index === 0) continue;
      const d = len(o.x - tx, o.y - ty);
      if (d < md) {
        md = d;
        mark = o;
      }
    }
    if (mark) {
      const [ux, uy] = norm(gx - mark.x, GOAL_Y - mark.y);
      tx = mark.x + ux * 1.6;
      ty = mark.y + uy * 1.6;
    }
  }
  moveTo(p, tx, ty, it, depthOf(state, p.side, state.ball.x) < 0.4);
}

/** Compute the intent for a CPU-driven player. */
export function cpuIntent(state: ArcadeState, p: ArcadePlayer, it: Intent, ctx: TeamCtx): void {
  it.mx = 0;
  it.my = 0;
  it.speed = 0;
  it.sprint = false;
  if (!canAct(p) || p.action === 'slide' || p.action === 'celebrate') return;
  if (state.restart && state.restart.takerId === p.id) return;
  if (p.index === 0) return goalkeeperAI(state, p, it, ctx);

  const b = state.ball;
  const owner = playerById(state, b.owner);
  if (state.restart?.kind === 'kickoff') {
    // Kick-off: everyone holds their own half until the ball is played.
    const [ux, uy] = norm(b.x - p.x, b.y - p.y);
    p.fx = ux || p.fx;
    p.fy = uy;
    return;
  }
  if (state.restart) {
    // Set pieces: attackers flood the box on corners/free kicks near goal.
    const r = state.restart;
    const attacking = r.side === p.side;
    let [tx, ty] = shapeTarget(state, p, attacking);
    if ((r.kind === 'corner' || r.kind === 'free_kick') && attacking && p.role !== 'DEF') {
      const gx = attackGoalX(state, p.side);
      if (len(r.x - gx, r.y - GOAL_Y) < 40) {
        tx = gx - dirOf(state, p.side) * (6 + (p.index % 4) * 3);
        ty = GOAL_Y + ((p.index % 3) - 1) * 5;
      }
    }
    if (r.kind === 'corner' && !attacking && p.role === 'DEF') {
      const gx = ownGoalX(state, p.side);
      tx = gx + dirOf(state, p.side) * (5 + (p.index % 2) * 4);
      ty = GOAL_Y + ((p.index % 3) - 1) * 4;
    }
    // Keep 9 m away from the ball for opponents.
    if (!attacking && len(tx - r.x, ty - r.y) < 9.2) {
      const [ux, uy] = norm(tx - r.x, ty - r.y);
      tx = r.x + (ux || 1) * 9.2;
      ty = r.y + uy * 9.2;
    }
    moveTo(p, clamp(tx, 0.5, PITCH_LENGTH - 0.5), clamp(ty, 0.5, PITCH_WIDTH - 0.5), it, false);
    return;
  }
  if (owner === p) return carrierAI(state, p, it);
  if (owner && owner.side === p.side) return supportAI(state, p, it, owner);
  if (owner) return defendAI(state, p, it, owner, ctx);

  // Loose ball.
  if (ctx.chaser[p.side] === p.id) {
    const [ix, iy] = interceptPoint(state, p, maxSpeed(p, false, true));
    moveTo(p, ix, iy, it, true);
    it.speed = 1;
    return;
  }
  const att = state.attackingSide === p.side;
  const [tx, ty] = shapeTarget(state, p, att);
  moveTo(p, tx, ty, it, false);
}

/** CPU restart execution (also used when a human taker times out). */
export function cpuTakeRestart(state: ArcadeState, p: ArcadePlayer): void {
  const r = state.restart!;
  const gx = attackGoalX(state, p.side);
  if (r.kind === 'penalty') {
    const hi = rand(state) < 0.5;
    shootAt(state, p, gx, hi ? POST_HI - 0.6 : POST_LO + 0.6, 0.8 + rand(state) * 0.15);
    return;
  }
  if (r.kind === 'corner') {
    // Cross to the best-placed attacker in the box, else the penalty spot.
    let best: ArcadePlayer | null = null;
    let bs = -99;
    for (const t of state.players) {
      if (t.side !== p.side || t.id === p.id || t.sentOff) continue;
      const d = len(t.x - gx, t.y - GOAL_Y);
      if (d > 18) continue;
      const s = t.attrs.strength + t.attrs.shooting - d * 0.05 + rand(state) * 0.3;
      if (s > bs) {
        bs = s;
        best = t;
      }
    }
    const tx = best ? best.x : gx - dirOf(state, p.side) * 9;
    const ty = best ? best.y : GOAL_Y;
    passTo(state, p, tx, ty, true, 1, best?.id ?? null);
    return;
  }
  const opt = bestPass(state, p);
  const longKick = r.kind === 'goal_kick' || r.kind === 'gk_hold';
  if (r.kind === 'free_kick' && len(gx - p.x, GOAL_Y - p.y) < 26 && rand(state) < 0.55) {
    cpuShoot(state, p, 0.9);
    return;
  }
  if (opt && !(longKick && rand(state) < 0.35)) {
    passTo(state, p, opt.x, opt.y, longKick ? opt.lofted || len(opt.x - p.x, opt.y - p.y) > 20 : opt.lofted, r.kind === 'throw_in' ? 0.8 : 1, opt.target.id);
    return;
  }
  // Fallback: long ball toward the opposition half.
  const [tx, ty] = toWorld(state, p.side, 0.62, 0.3 + rand(state) * 0.4);
  passTo(state, p, tx, ty, true);
}

