/**
 * Arcade engine (ADR-034) — determinism, replay authority, attribute impact,
 * human control. Story: ARCADE-001.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  INPUT,
  createArcadeMatch,
  decodeInputLog,
  deriveArcadeAttrs,
  encodeInputLog,
  maxMatchTicks,
  runArcade,
  stepArcade,
  arcadeToMatchEvents,
  findGoalHighlight,
  createHighlightState,
  HIGHLIGHT_MAX_TICKS,
} from '../../src/sim/arcade/index.js';
import { makeConfig, makePlayer } from './fixtures.js';

const SHORT = { halfSeconds: 40 };

describe('arcade determinism', () => {
  it('test_same_seed_same_result_identical_events', () => {
    const a = runArcade(makeConfig('det', 60, 60, SHORT), null);
    const b = runArcade(makeConfig('det', 60, 60, SHORT), null);
    expect(b).toEqual(a);
  });

  it('test_different_seed_diverges', () => {
    const a = runArcade(makeConfig('det-a', 60, 60, SHORT), null);
    const b = runArcade(makeConfig('det-b', 60, 60, SHORT), null);
    expect(JSON.stringify(b.events)).not.toEqual(JSON.stringify(a.events));
  });

  it('test_engine_sources_use_no_implementation_defined_math', () => {
    const dir = join(__dirname, '../../src/sim/arcade');
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.ts'))) {
      const src = readFileSync(join(dir, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      expect(src, f).not.toMatch(/Math\.(sin|cos|tan|atan2?|asin|acos|pow|exp|log\w*|hypot|cbrt|random)\b/);
    }
  });
});

describe('arcade input log + replay', () => {
  it('test_rle_roundtrip_preserves_masks', () => {
    const masks = [0, 0, 0, 5, 5, 64, 0, 127, 127, 127];
    expect(Array.from(decodeInputLog(encodeInputLog(masks), 100))).toEqual(masks);
  });

  it('test_decode_rejects_bad_and_oversized_logs', () => {
    expect(() => decodeInputLog('zz.1', 100)).toThrow(); // mask 1295 > 127
    expect(() => decodeInputLog('0.2s', 50)).toThrow(); // 100 ticks > 50
    expect(() => decodeInputLog('0.-1', 50)).toThrow();
    expect(() => decodeInputLog('hello', 50)).toThrow();
  });

  it('test_server_replay_matches_client_session', () => {
    const cfg = makeConfig('replay', 60, 60, { ...SHORT, humanSide: 'home' });
    // "Client": a scripted human that runs right and fires shots periodically.
    const s = createArcadeMatch(cfg);
    const masks: number[] = [];
    while (s.phase !== 'fulltime') {
      const t = s.tick;
      let m = INPUT.RIGHT | (t % 90 < 50 ? INPUT.SPRINT : 0);
      if (t % 120 > 100) m |= INPUT.SHOOT;
      if (t % 200 > 190) m |= INPUT.PASS;
      if (t % 300 < 40) m |= INPUT.UP;
      masks.push(m);
      stepArcade(s, m);
    }
    // "Server": decode the submitted log and replay from scratch.
    const replayed = runArcade(cfg, decodeInputLog(encodeInputLog(masks), maxMatchTicks(cfg)));
    expect(replayed.homeScore).toBe(s.score.home);
    expect(replayed.awayScore).toBe(s.score.away);
    expect(replayed.events).toEqual(s.events);
  });

  it('test_events_map_to_match_events_with_minutes_1_to_90', () => {
    const r = runArcade(makeConfig('map', 70, 50, SHORT), null);
    const evs = arcadeToMatchEvents(r);
    expect(evs.filter((e) => e.type === 'goal').length).toBe(r.homeScore + r.awayScore);
    for (const e of evs) {
      expect(e.minute).toBeGreaterThanOrEqual(1);
      expect(e.minute).toBeLessThanOrEqual(90);
    }
  });
});

describe('arcade attributes matter', () => {
  it('test_stronger_team_wins_most_matches', () => {
    let strong = 0;
    let weak = 0;
    for (let i = 0; i < 8; i++) {
      const r = runArcade(makeConfig(`q${i}`, 78, 42, { halfSeconds: 180 }), null);
      if (r.homeScore > r.awayScore) strong++;
      if (r.awayScore > r.homeScore) weak++;
    }
    expect(strong).toBeGreaterThanOrEqual(6);
    expect(weak).toBeLessThanOrEqual(1);
  });

  it('test_pace_attribute_changes_top_speed', () => {
    const slow = deriveArcadeAttrs(makePlayer('s', 'FWD', 60, { velocidad: 30, speed: 30 }));
    const fast = deriveArcadeAttrs(makePlayer('f', 'FWD', 60, { velocidad: 92, speed: 92 }));
    expect(fast.pace - slow.pace).toBeGreaterThan(0.5);
  });

  it('test_form_and_morale_shift_performance', () => {
    const low = deriveArcadeAttrs(makePlayer('l', 'MID', 60, { form: 30, morale: 10, fitness: 50 }));
    const high = deriveArcadeAttrs(makePlayer('h', 'MID', 60, { form: 90, morale: 95, fitness: 100 }));
    expect(high.passing).toBeGreaterThan(low.passing * 1.1);
  });

  it('test_difficulty_scales_cpu_attributes', () => {
    const easy = createArcadeMatch(makeConfig('d', 60, 60, { humanSide: 'home', difficulty: 'facil' }));
    const legend = createArcadeMatch(makeConfig('d', 60, 60, { humanSide: 'home', difficulty: 'leyenda' }));
    const cpu = (s: typeof easy) => s.players.find((p) => p.side === 'away' && p.index === 5)!.attrs.passing;
    const human = (s: typeof easy) => s.players.find((p) => p.side === 'home' && p.index === 5)!.attrs.passing;
    expect(cpu(legend)).toBeGreaterThan(cpu(easy));
    expect(human(legend)).toBe(human(easy));
  });
});

describe('arcade human control', () => {
  it('test_kickoff_taker_is_human_controlled_and_pass_releases_ball', () => {
    const s = createArcadeMatch(makeConfig('h', 60, 60, { humanSide: 'home' }));
    expect(s.restart?.kind).toBe('kickoff');
    expect(s.controlledId).toBe(s.restart?.takerId);
    for (let i = 0; i < 70; i++) stepArcade(s, 0); // wait out the restart delay
    stepArcade(s, INPUT.PASS | INPUT.DOWN);
    stepArcade(s, INPUT.DOWN); // release = tap pass
    expect(s.phase).toBe('play');
    expect(s.ball.owner).toBeNull();
    expect(s.stats.home.passes).toBe(1);
  });

  it('test_cpu_taker_restarts_automatically', () => {
    const s = createArcadeMatch(makeConfig('h2', 60, 60, { humanSide: 'away' }));
    for (let i = 0; i < 80; i++) stepArcade(s, 0);
    expect(s.phase).toBe('play');
  });

  it('test_match_reaches_fulltime_with_halftime_side_swap', () => {
    const s = createArcadeMatch(makeConfig('ft', 60, 60, SHORT));
    let sawSecondHalf = false;
    while (s.phase !== 'fulltime') {
      stepArcade(s, 0);
      if (s.half === 2) sawSecondHalf = true;
    }
    expect(sawSecondHalf).toBe(true);
    expect(s.events.some((e) => e.type === 'halftime')).toBe(true);
  });
});

describe('arcade highlights', () => {
  it('test_goal_highlight_variant_replays_into_a_goal', () => {
    const cfg = makeConfig('hl', 60, 60);
    const scorer = cfg.home.players[9]!.id;
    const found = findGoalHighlight(cfg, 'home', scorer);
    expect(found).not.toBeNull();
    const s = createHighlightState(cfg, 'home', scorer, found!.variant);
    for (let t = 0; t < HIGHLIGHT_MAX_TICKS && !s.events.some((e) => e.type === 'goal'); t++) stepArcade(s, 0);
    const goal = s.events.find((e) => e.type === 'goal');
    expect(goal?.side).toBe('home');
  });

  it('test_highlight_context_sets_half_clock_and_score', () => {
    const cfg = makeConfig('hl2', 60, 60);
    const s = createHighlightState(cfg, 'away', null, 0, { minute: 73, scoreBefore: { home: 2, away: 0 } });
    expect(s.half).toBe(2);
    expect(s.score).toEqual({ home: 2, away: 0 });
    expect(s.halfTick).toBeLessThan(s.halfTicks - HIGHLIGHT_MAX_TICKS);
  });
});
