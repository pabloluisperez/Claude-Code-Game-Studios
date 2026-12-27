/**
 * Arcade engine — playability regressions from the first browser playtest
 * (ADR-034): shot aim assist, tap-shot power, standing tackles, walk-in
 * restarts (no teleports), manual goal kicks. Story: ARCADE-002.
 */
import { describe, expect, it } from 'vitest';
import { INPUT, PASS_TAP_TICKS, applyArcadeCommand, createArcadeMatch, maxMatchTicks, parseArcadeCommands, runArcade, stepArcade, type ArcadeState, type ArcadePlayer, type ArcadeCommand } from '../../src/sim/arcade/index.js';
import { makePlayer } from './fixtures.js';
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
  s.ball.owner = me.id; s.ball.x = x + 0.5; s.ball.y = y; s.ctl.home.id = me.id;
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
      me.x = 58.4; me.y = 30.3; s.ctl.home.id = me.id;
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
    expect(s.ctl.home.id).toBe(keeper.id);
    // Act: tap PASS → short pass along the ground to a teammate.
    stepArcade(s, INPUT.RIGHT | INPUT.PASS);
    stepArcade(s, INPUT.RIGHT);
    expect(s.restart).toBeNull();
    expect(s.ball.vz).toBeLessThan(1.5);
  });

  it('test_goal_kick_held_goes_long_in_the_air', () => {
    const { s } = openPlay('gk2', 50, 34);
    s.ball.owner = null; s.ball.x = 0.5; s.ball.y = 20; s.ball.vx = -6; s.ball.vy = 0; s.ball.lastTouchSide = 'away'; s.ball.lastTouch = 'away-9';
    for (let k = 0; k < 400 && !(s.restart && !s.restart.setup); k++) stepArcade(s, 0);
    for (let k = 0; k < 60; k++) stepArcade(s, 0);
    for (let k = 0; k < PASS_TAP_TICKS + 14; k++) stepArcade(s, INPUT.RIGHT | INPUT.PASS);
    stepArcade(s, INPUT.RIGHT);
    expect(s.restart).toBeNull();
    expect(s.ball.vz).toBeGreaterThan(3);
  });

  it('test_kickoff_teams_stay_in_their_half_until_ball_played', () => {
    // Arrange: fresh match, home (human) to kick off; nobody presses anything.
    const s = createArcadeMatch(makeConfig('ko', 60, 60, { humanSide: 'home' }));
    // Act: wait (human hasn't kicked off yet).
    for (let k = 0; k < 200; k++) stepArcade(s, 0);
    // Assert: still the kick-off and every outfielder in his own half.
    expect(s.restart?.kind).toBe('kickoff');
    for (const p of s.players) {
      if (p.index === 0 || p.id === s.restart!.takerId) continue;
      const ownHalf = p.side === 'home' ? p.x <= 52.5 + 0.5 : p.x >= 52.5 - 0.5;
      expect(ownHalf, `${p.id} at ${p.x.toFixed(1)}`).toBe(true);
    }
  });
});

describe('arcade passing', () => {
  it('test_held_pass_is_through_ball_ahead_of_receiver', () => {
    // Arrange: carrier in midfield, a forward ahead and to the side, defenders far.
    const { s, me } = openPlay('thru', 45, 34);
    const fwd = s.players.find((p) => p.side === 'home' && p.index === 9)!;
    fwd.x = 62; fwd.y = 40; fwd.vx = 0; fwd.vy = 0;
    // Act: hold PASS toward the forward for a medium charge.
    for (let k = 0; k < PASS_TAP_TICKS + 10; k++) stepArcade(s, INPUT.RIGHT | INPUT.DOWN | INPUT.PASS);
    stepArcade(s, INPUT.RIGHT | INPUT.DOWN);
    // Assert: ground ball, aimed beyond the receiver toward goal; control follows.
    expect(s.ball.owner).not.toBe(me.id);
    expect(s.ball.vz).toBeLessThan(1.5);
    const t = (fwd.x + 4 - s.ball.x) / s.ball.vx; // ball reaches receiver's x+4 later
    expect(t).toBeGreaterThan(0);
    expect(s.ctl.home.id).toBe(fwd.id);
  });
});

describe('arcade manager commands', () => {
  function withBench(seed: string) {
    const cfg = makeConfig(seed, 60, 60, { humanSide: 'home', halfSeconds: 60 });
    return { ...cfg, home: { ...cfg.home, bench: [makePlayer('home-s1', 'FWD', 70), makePlayer('home-s2', 'MID', 70)] } };
  }

  it('test_substitution_replaces_player_and_is_limited_to_bench', () => {
    const cfg = withBench('sub');
    const s = createArcadeMatch(cfg);
    const ok = applyArcadeCommand(s, { tick: 0, side: 'home', kind: 'sub', outId: 'home-9', inId: 'home-s1' });
    expect(ok).toBe(true);
    expect(s.players.some((p) => p.id === 'home-9')).toBe(false);
    expect(s.players.find((p) => p.id === 'home-s1')?.energy).toBe(1);
    // Same bench player twice, unknown ids, or the other side: rejected.
    expect(applyArcadeCommand(s, { tick: 0, side: 'home', kind: 'sub', outId: 'home-8', inId: 'home-s1' })).toBe(false);
    expect(applyArcadeCommand(s, { tick: 0, side: 'home', kind: 'sub', outId: 'home-8', inId: 'away-3' })).toBe(false);
    expect(s.events.some((e) => e.type === 'substitution')).toBe(true);
  });

  it('test_replay_with_commands_matches_live_session', () => {
    // Arrange: live session issuing a sub and a tactic change mid-match.
    const cfg = withBench('rep');
    const live = createArcadeMatch(cfg);
    const masks: number[] = [];
    const cmds: ArcadeCommand[] = [];
    while (live.phase !== 'fulltime') {
      if (live.tick === 900) {
        const c1: ArcadeCommand = { tick: live.tick, side: 'home', kind: 'sub', outId: 'home-10', inId: 'home-s1' };
        const c2: ArcadeCommand = { tick: live.tick, side: 'home', kind: 'mentality', mentality: 'attacking' };
        for (const c of [c1, c2]) if (applyArcadeCommand(live, c)) cmds.push(c);
      }
      const m = live.tick % 90 < 50 ? INPUT.RIGHT | INPUT.SPRINT : live.tick % 90 === 60 ? INPUT.SHOOT : 0;
      masks.push(m);
      stepArcade(live, m);
    }
    // Act: server replay of the same log + commands (round-tripped as JSON).
    const parsed = parseArcadeCommands(JSON.stringify(cmds), 'home', maxMatchTicks(cfg));
    const r = runArcade(cfg, masks, parsed);
    // Assert
    expect(cmds.length).toBe(2);
    expect([r.homeScore, r.awayScore]).toEqual([live.score.home, live.score.away]);
    expect(r.events.length).toBe(live.events.length);
  });

  it('test_command_parser_rejects_foreign_side_and_garbage', () => {
    expect(() => parseArcadeCommands('[{"tick":5,"side":"away","kind":"mentality","mentality":"attacking"}]', 'home', 1000)).toThrow();
    expect(() => parseArcadeCommands('[{"tick":5,"side":"home","kind":"formation","formation":"2-2-6"}]', 'home', 1000)).toThrow();
    expect(() => parseArcadeCommands('[{"tick":9,"side":"home","kind":"mentality","mentality":"defensive"},{"tick":3,"side":"home","kind":"mentality","mentality":"defensive"}]', 'home', 1000)).toThrow();
    expect(parseArcadeCommands(null, 'home', 1000)).toEqual([]);
  });
});

describe('arcade stadium conditions', () => {
  it('test_worn_pitch_slows_the_rolling_ball', () => {
    // Arrange: identical loose ball on a perfect and a ruined surface.
    const roll = (pitch: number) => {
      const s = createArcadeMatch({ ...makeConfig('pitch', 60, 60), ambience: { crowd: 0.5, pitch } });
      s.restart = null; s.phase = 'play';
      for (const p of s.players) { p.x = 5; p.y = 5; p.noTouchTicks = 9999; }
      s.ball.owner = null; s.ball.x = 30; s.ball.y = 34; s.ball.z = 0; s.ball.vx = 12; s.ball.vy = 0; s.ball.vz = 0;
      for (let k = 0; k < 120; k++) stepArcade(s, 0);
      return s.ball.x - 30;
    };
    // Act + Assert: the ball travels clearly less on the bad pitch.
    expect(roll(0.1)).toBeLessThan(roll(1) - 1);
  });
});

describe('arcade positions', () => {
  it('test_formation_slots_map_to_positions', async () => {
    const { positionOf } = await import('../../src/sim/arcade/index.js');
    expect(Array.from({ length: 11 }, (_, i) => positionOf('4-4-2', i))).toEqual(['POR', 'LI', 'DFC', 'DFC', 'LD', 'MI', 'MC', 'MC', 'MD', 'DC', 'DC']);
    expect(positionOf('4-3-3', 8)).toBe('EI');
  });

  it('test_position_rating_rewards_the_right_attributes', async () => {
    const { positionRating, deriveArcadeAttrs } = await import('../../src/sim/arcade/index.js');
    const striker = deriveArcadeAttrs(makePlayer('st', 'FWD', 60, { finishing: 90, tackling: 20, reflexes: 10, handling: 10 }));
    const keeper = deriveArcadeAttrs(makePlayer('gk', 'GK', 60, { reflexes: 90, handling: 88, finishing: 10 }));
    expect(positionRating(striker, 'DC')).toBeGreaterThan(positionRating(striker, 'DFC'));
    expect(positionRating(keeper, 'POR')).toBeGreaterThan(positionRating(striker, 'POR') + 20);
  });
});

describe('arcade keeper distribution', () => {
  it('test_human_keeper_distributes_after_a_catch', () => {
    // Arrange: a slow away shot straight at the home keeper (home defends x = 0 in half 1).
    const { s } = openPlay('gkhold', 50, 34);
    const keeper = s.players.find((p) => p.side === 'home' && p.index === 0)!;
    keeper.x = 1.2; keeper.y = 34; keeper.vx = keeper.vy = 0;
    s.ball.owner = null; s.ball.x = 3; s.ball.y = 34; s.ball.z = 0; s.ball.vx = -4; s.ball.vy = 0; s.ball.lastTouchSide = 'away'; s.ball.lastTouch = 'away-9';
    for (let k = 0; k < 60 && s.restart?.kind !== 'gk_hold'; k++) stepArcade(s, 0);
    expect(s.restart?.kind).toBe('gk_hold');
    expect(s.ctl.home.id).toBe(keeper.id);
    // The CPU does not distribute for us once the hold wait expires.
    for (let k = 0; k < 90; k++) stepArcade(s, 0);
    expect(s.restart?.kind).toBe('gk_hold');
    // Act: tap PASS → short throw along the ground.
    stepArcade(s, INPUT.RIGHT | INPUT.PASS);
    stepArcade(s, INPUT.RIGHT);
    expect(s.restart).toBeNull();
    expect(s.ball.vz).toBeLessThan(1.5);
  });
});

describe('arcade pass preview + defensive assist', () => {
  it('test_pass_preview_matches_actual_receiver', async () => {
    const { previewHumanPass } = await import('../../src/sim/arcade/index.js');
    for (const [mask, seed] of [[INPUT.RIGHT, 'pv1'], [INPUT.RIGHT | INPUT.UP, 'pv2'], [INPUT.DOWN, 'pv3'], [0, 'pv4']] as const) {
      // Arrange: carrier in midfield with teammates spread around.
      const { s, me } = openPlay(seed, 45, 34);
      s.players.filter((p) => p.side === 'home' && p !== me && p.index > 0).forEach((p, i) => { p.x = 30 + (i % 4) * 9; p.y = 8 + i * 5.5; });
      // Act
      const predicted = previewHumanPass(s, mask);
      stepArcade(s, mask | INPUT.PASS);
      stepArcade(s, mask);
      // Assert: control follows the pass to exactly the previewed teammate.
      expect(predicted).not.toBeNull();
      expect(s.ctl.home.id).toBe(predicted);
    }
  });

  it('test_idle_defender_closes_down_the_carrier', () => {
    const s = createArcadeMatch(makeConfig('assist', 60, 60, { humanSide: 'home' }));
    s.restart = null; s.phase = 'play';
    const carrier = s.players.find((p) => p.side === 'away' && p.index === 10)!;
    const me = s.players.find((p) => p.side === 'home' && p.index === 3)!;
    carrier.x = 40; carrier.y = 30; s.ball.owner = carrier.id; s.ball.x = 39.5; s.ball.y = 30;
    me.x = 30; me.y = 30; s.ctl.home.id = me.id; s.ctl.home.switchCooldown = 999;
    const d0 = Math.hypot(carrier.x - me.x, carrier.y - me.y);
    for (let k = 0; k < 40; k++) stepArcade(s, 0);
    expect(Math.hypot(carrier.x - me.x, carrier.y - me.y)).toBeLessThan(d0 - 2);
  });
});

describe('arcade short passes', () => {
  it('test_short_keeper_pass_reaches_receiver_even_holding_the_stick', () => {
    let reached = 0;
    for (let i = 0; i < 10; i++) {
      // Arrange: home keeper holding the ball, a defender 6-8 m away, opponents far.
      const { s } = openPlay(`gkp${i}`, 50, 34);
      const keeper = s.players.find((p) => p.side === 'home' && p.index === 0)!;
      const def = s.players.find((p) => p.side === 'home' && p.index === 2)!;
      keeper.x = 1.2; keeper.y = 34; keeper.vx = keeper.vy = 0;
      def.x = 6 + (i % 3); def.y = 28 - (i % 2) * 2; def.vx = def.vy = 0;
      s.ball.owner = null; s.ball.x = 3; s.ball.y = 34; s.ball.z = 0; s.ball.vx = -4; s.ball.vy = 0; s.ball.lastTouchSide = 'away'; s.ball.lastTouch = 'away-9';
      for (let k = 0; k < 60 && s.restart?.kind !== 'gk_hold'; k++) stepArcade(s, 0);
      for (let k = 0; k < 25; k++) stepArcade(s, 0);
      // Act: tap PASS toward the defender and KEEP holding that direction.
      const aim = INPUT.RIGHT | INPUT.UP;
      stepArcade(s, aim | INPUT.PASS);
      let got = false;
      for (let k = 0; k < 120 && !got; k++) { stepArcade(s, aim); got = s.ball.owner === def.id; }
      if (got) reached++;
    }
    // Assert: a short, unpressured pass practically always arrives.
    expect(reached).toBeGreaterThanOrEqual(9);
  });
});
