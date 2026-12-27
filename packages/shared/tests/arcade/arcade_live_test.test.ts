/**
 * Live 1v1 engine mode (ADR-036): humanSide 'both' — each side's mask drives
 * its own controlled player, no CPU handicap for either side, and the
 * two-log replay reproduces the live match.
 */
import { describe, expect, it } from 'vitest';
import { INPUT, createArcadeMatch, maxMatchTicks, runArcade, stepArcade } from '../../src/sim/arcade/index.js';
import { makeConfig } from './fixtures.js';

describe('arcade live 1v1 (humanSide both)', () => {
  it('test_live_each_mask_drives_its_own_side', () => {
    const s = createArcadeMatch(makeConfig('both-1', 60, 60, { humanSide: 'both' }));
    // Home kicks off (tap PASS), then the ball is in play.
    for (let i = 0; i < 60 && s.phase !== 'play'; i++) stepArcade(s, 0, 0);
    for (let i = 0; i < 200 && s.restart; i++) stepArcade(s, i % 10 < 2 ? INPUT.PASS : 0, 0);
    expect(s.restart).toBeNull();
    // Home pushes DOWN, away pushes UP: each side's controlled player follows its own stick.
    let homeOk = 0;
    let awayOk = 0;
    for (let i = 0; i < 60; i++) {
      stepArcade(s, INPUT.DOWN, INPUT.UP);
      const h = s.players.find((p) => p.id === s.ctl.home.id);
      const a = s.players.find((p) => p.id === s.ctl.away.id);
      expect(h?.side ?? 'home').toBe('home');
      expect(a?.side ?? 'away').toBe('away');
      if (h && h.vy > 0.5) homeOk++;
      if (a && a.vy < -0.5) awayOk++;
    }
    expect(homeOk).toBeGreaterThan(40);
    expect(awayOk).toBeGreaterThan(40);
  });

  it('test_live_no_cpu_handicap_on_either_side', () => {
    const s = createArcadeMatch(makeConfig('both-2', 60, 60, { humanSide: 'both', difficulty: 'facil' }));
    const home = s.players.filter((p) => p.side === 'home').map((p) => p.attrs.pace);
    const away = s.players.filter((p) => p.side === 'away').map((p) => p.attrs.pace);
    expect(away).toEqual(home); // same squads → same attributes (no attrBonus applied)
  });

  it('test_live_two_log_replay_equals_live_stepping', () => {
    const cfg = makeConfig('both-3', 62, 58, { humanSide: 'both', halfSeconds: 30 });
    const n = maxMatchTicks(cfg);
    let r = 99;
    const rnd = () => ((r = (r * 1103515245 + 12345) & 0x7fffffff) >> 8) & 127;
    const h = Uint8Array.from({ length: n }, rnd);
    const a = Uint8Array.from({ length: n }, rnd);
    const s = createArcadeMatch(cfg);
    for (let i = 0; s.phase !== 'fulltime' && i < n; i++) stepArcade(s, h[i]!, a[i]!);
    const res = runArcade(cfg, h, [], a);
    expect([res.homeScore, res.awayScore, res.ticks]).toEqual([s.score.home, s.score.away, s.tick]);
  });
});
