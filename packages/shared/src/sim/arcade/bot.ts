/**
 * Human-proxy arcade bot: plays like a person with a gamepad — decides every
 * ~130–270 ms (skill-dependent), charges shots/passes, dribbles round the
 * nearest defender, presses the ball. Deterministic for a seed (own LCG, no
 * Math.random). Used to balance difficulty, by launch bots (ghost challenges
 * that look like real players' matches, with real replays) and in tests.
 */
import { len } from './math.js';
import { INPUT, type ArcadePlayer, type ArcadeSide, type ArcadeState } from './types.js';

/** Returns a function giving the input mask for the current state. skill 0..1. */
export function makeArcadeBot(side: ArcadeSide, skill = 0.5, seed = 1): (s: ArcadeState) => number {
  let r = seed >>> 0;
  const rnd = () => {
    r = (r * 1664525 + 1013904223) >>> 0;
    return r / 4294967296;
  };
  const REACT = Math.round(16 - skill * 8);
  let mask = 0;
  let next = 0;
  let holdShoot = 0;
  let holdPass = 0;
  const dirMask = (dx: number, dy: number) => {
    const l = len(dx, dy) || 1;
    dx /= l;
    dy /= l;
    let m = 0;
    if (dx > 0.38) m |= INPUT.RIGHT;
    if (dx < -0.38) m |= INPUT.LEFT;
    if (dy > 0.38) m |= INPUT.DOWN;
    if (dy < -0.38) m |= INPUT.UP;
    return m;
  };
  return (s: ArcadeState): number => {
    if (holdShoot > 0) {
      holdShoot--;
      return holdShoot === 0 ? mask & ~INPUT.SHOOT : mask;
    }
    if (holdPass > 0) {
      holdPass--;
      return holdPass === 0 ? mask & ~INPUT.PASS : mask;
    }
    if (s.tick < next) return mask & ~(INPUT.PASS | INPUT.SHOOT);
    next = s.tick + REACT + Math.floor(rnd() * 6);
    const me = s.players.find((p) => p.id === s.ctl[side].id);
    if (!me) return (mask = 0);
    const b = s.ball;
    const att = (s.half === 1) === (side === 'home') ? 1 : -1;
    const gx = att > 0 ? 105 : 0;
    const opp = s.players.filter((p) => p.side !== side && !p.sentOff);
    const mates = s.players.filter((p) => p.side === side && !p.sentOff && p.id !== me.id && p.index !== 0);
    const nearOpp = (x: number, y: number) => opp.reduce((m, o) => Math.min(m, len(o.x - x, o.y - y)), 99);
    if (s.restart) {
      if (s.restart.takerId !== me.id || s.restart.wait > 0) return (mask = 0);
      const t: ArcadePlayer | undefined = mates.filter((m) => nearOpp(m.x, m.y) > 4).sort((a, c) => (c.x - a.x) * att)[0] ?? mates[0];
      if (!t) return (mask = 0);
      mask = dirMask(t.x - me.x, t.y - me.y) | INPUT.PASS;
      holdPass = s.restart.kind === 'goal_kick' ? 20 : 3;
      return mask;
    }
    if (b.owner === me.id) {
      const dG = len(gx - me.x, 34 - me.y);
      const press = nearOpp(me.x, me.y);
      if (dG < 22 && rnd() < 0.55 + skill * 0.3) {
        const ty = 34 + (me.y < 34 ? 2.6 : -2.6) * (rnd() < 0.6 ? 1 : -1);
        mask = dirMask(gx - me.x, ty - me.y) | INPUT.SHOOT;
        holdShoot = 14 + Math.floor(rnd() * 16);
        return mask;
      }
      if (press < 3.5 && rnd() < 0.35 + skill * 0.4) {
        const open = mates.filter((m) => (m.x - me.x) * att > -8 && nearOpp(m.x, m.y) > 5 && len(m.x - me.x, m.y - me.y) < 30);
        const t = open.sort((a, c) => (c.x - a.x) * att)[0];
        if (t) {
          mask = dirMask(t.x - me.x, t.y - me.y) | INPUT.PASS;
          holdPass = 3;
          return mask;
        }
      }
      let dx = gx - me.x;
      let dy = 34 - me.y;
      const l = len(dx, dy) || 1;
      dx /= l;
      dy /= l;
      const o = opp.filter((q) => (q.x - me.x) * att > 0).sort((a, c) => len(a.x - me.x, a.y - me.y) - len(c.x - me.x, c.y - me.y))[0];
      if (o && len(o.x - me.x, o.y - me.y) < 7) {
        const s2 = o.y > me.y ? -1 : 1;
        dy += s2 * 0.9 * skill + s2 * 0.3;
      }
      return (mask = dirMask(dx, dy) | (press > 4 ? INPUT.SPRINT : 0));
    }
    const owner = s.players.find((p) => p.id === b.owner);
    if (owner && owner.side === side) {
      mask = dirMask((gx - me.x) * 0.5, (34 - me.y) * 0.2);
      if (rnd() < 0.15 && nearOpp(me.x, me.y) > 5) mask |= INPUT.PASS;
      return mask;
    }
    const t = 0.25 + 0.2 * skill;
    const tx = b.x + b.vx * t;
    const ty = b.y + b.vy * t;
    const d = len(tx - me.x, ty - me.y);
    mask = dirMask(tx - me.x, ty - me.y) | INPUT.SPRINT;
    if (owner && d < 2.2 && rnd() < 0.25) mask |= INPUT.SHOOT;
    return mask;
  };
}
