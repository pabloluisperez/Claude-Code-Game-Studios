/**
 * Arcade engine — playability regressions from the first browser playtest
 * (ADR-034): shot aim assist, tap-shot power, standing tackles, walk-in
 * restarts (no teleports), manual goal kicks. Story: ARCADE-002.
 */
import { describe, expect, it } from 'vitest';
import { INPUT, createArcadeMatch, stepArcade, type ArcadeState, type ArcadePlayer } from '../../src/sim/arcade/index.js';
import { makeConfig } from './fixtures.js';

/** Open play: home striker #10 on the ball at (x, y), away outfield parked far away. */
function openPlay(seed: string, x: number, y: number): { s: ArcadeState; me: ArcadePlayer; gk: ArcadePlayer } {
  const s = createArcadeMatch(makeConfig(seed, 60, 60, { humanSide: 'home' }));
  s.restart = null;
  s.phase = 'play';
  const me = s.players.find((p) => p.side === 'home' && p.index === 10)!;
  for (const p of s.players) if (p.side === 'away' && p.index !== 0) { p.x = 40; p.y = 5 + p.index; }
  for (const p of s.players) if (p.side === 'home' && p !== me) p.x = 30;
  const gk = s.players.find((p) => p.side === 'away' && p.index === 0)!;
  me.x = x; me.y = y; me.fx = 1; me.fy = 0;
  s.ball.owner = me.id; s.ball.x = x + 0.5; s.ball.y = y; s.controlledId = me.id;
  return { s, me, gk };
}

/** Lateral ball offset (m) from the goal centre where it crosses the goal line. */
function crossingY(s: ArcadeState): number {
  const b = s.ball;
  return b.y + (b.vy * (105 - b.x)) / b.vx;
}

describe('arcade shooting feel', () => {
  it('test_straight_shot_aims_at_keepers_open_side', () => {
    // Arrange: keeper shaded toward y < 34 → the open side is y > 34.
    const { s, gk } = openPlay('aim', 89, 34);
    gk.x = 104; gk.y = 32.5;
    // Act: tap SHOOT pushing straight at goal.
    stepArcade(s, INPUT.RIGHT | INPUT.SHOOT);
    stepArcade(s, INPUT.RIGHT);
    // Assert: the shot heads for the far (open) post side, inside the posts ±1 m of error.
    expect(s.ball.owner).toBeNull();
    expect(crossingY(s)).toBeGreaterThan(34);
  });

  it('test_lateral_stick_picks_that_post', () => {
    const { s, gk } = openPlay('aim2', 89, 34);
    gk.x = 104; gk.y = 34;
    stepArcade(s, INPUT.RIGHT | INPUT.UP | INPUT.SHOOT);
    stepArcade(s, INPUT.RIGHT | INPUT.UP);
    expect(crossingY(s)).toBeLessThan(34);
  });

  it('test_tapped_shot_is_a_real_shot_not_a_toe_poke', () => {
    const { s } = openPlay('tap', 89, 34);
    stepArcade(s, INPUT.RIGHT | INPUT.SHOOT);
    stepArcade(s, INPUT.RIGHT);
    expect(Math.hypot(s.ball.vx, s.ball.vy)).toBeGreaterThan(18);
  });
});

describe('arcade tackling', () => {
  it('test_shoot_next_to_carrier_is_standing_tackle_not_slide', () => {
    let won = 0;
    for (let i = 0; i < 20; i++) {
      // Arrange: away carrier with the ball, our defender right beside it.
      const s = createArcadeMatch(makeConfig(`poke${i}`, 60, 60, { humanSide: 'home' }));
      s.restart = null; s.phase = 'play';
      const carrier = s.players.find((p) => p.side === 'away' && p.index === 10)!;
      const me = s.players.find((p) => p.side === 'home' && p.index === 4)!;
      carrier.x = 60; carrier.y = 30; carrier.fx = -1; carrier.fy = 0;
      s.ball.owner = carrier.id; s.ball.x = 59.45; s.ball.y = 30;
      me.x = 58.4; me.y = 30.3; s.controlledId = me.id;
      // Act
      stepArcade(s, INPUT.SHOOT);
      // Assert: never a slide; often a clean steal.
      expect(me.action).not.toBe('slide');
      if (s.ball.owner === me.id) won++;
    }
    expect(won).toBeGreaterThanOrEqual(5);
  });
});

describe('arcade restarts', () => {
  it('test_throw_in_has_no_teleport_taker_walks_to_ball', () => {
    // Arrange: ball rolling out over the touchline, last touched by away.
    const { s } = openPlay('throw', 50, 66);
    s.ball.owner = null; s.ball.x = 50; s.ball.y = 67.9; s.ball.vx = 0; s.ball.vy = 4; s.ball.lastTouchSide = 'away';
    let maxJump = 0;
    let prev = s.players.map((p) => [p.x, p.y] as const);
    // Act: step until the throw-in is ready to take.
    for (let k = 0; k < 400 && !(s.restart && !s.restart.setup); k++) {
      stepArcade(s, 0);
      s.players.forEach((p, i) => { maxJump = Math.max(maxJump, Math.hypot(p.x - prev[i]![0], p.y - prev[i]![1])); });
      prev = s.players.map((p) => [p.x, p.y] as const);
    }
    // Assert: a throw-in for home is set, and nobody moved more than a sprint step per tick.
    expect(s.restart?.kind).toBe('throw_in');
    expect(s.restart?.side).toBe('home');
    expect(maxJump).toBeLessThan(0.5);
  });

  it('test_goal_kick_is_taken_by_the_human', () => {
    // Arrange: away shot goes wide of the home goal (home defends x = 0 in half 1).
    const { s } = openPlay('gk', 50, 34);
    s.ball.owner = null; s.ball.x = 0.5; s.ball.y = 20; s.ball.vx = -6; s.ball.vy = 0; s.ball.lastTouchSide = 'away'; s.ball.lastTouch = 'away-9';
    for (let k = 0; k < 400 && !(s.restart && !s.restart.setup); k++) stepArcade(s, 0);
    expect(s.restart?.kind).toBe('goal_kick');
    const keeper = s.players.find((p) => p.side === 'home' && p.index === 0)!;
    // The CPU must not take it for us: after the usual wait, still waiting on the human.
    for (let k = 0; k < 120; k++) stepArcade(s, 0);
    expect(s.restart?.kind).toBe('goal_kick');
    expect(s.controlledId).toBe(keeper.id);
    // Act: tap PASS → long ball, restart over.
    stepArcade(s, INPUT.RIGHT | INPUT.PASS);
    stepArcade(s, INPUT.RIGHT);
    expect(s.restart).toBeNull();
    expect(s.ball.z + s.ball.vz).toBeGreaterThan(0);
  });
});
