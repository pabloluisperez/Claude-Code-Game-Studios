/**
 * Async multiplayer (ADR-035) — pure rules: ELO, challenger score, crowd bonus.
 * DB flows (visits cap, challenge replay) are covered by e2e/community.spec.ts.
 */
import { describe, it, expect } from 'vitest';
import { eloDelta, challengerScore, todayUtc, ELO_K_CHALLENGER, ELO_K_DEFENDER } from '../src/lib/server/community';
import { fanCrowdBonus, FAN_CROWD_MAX } from '../src/lib/server/arcade-match';

describe('eloDelta', () => {
  it('test_equal_ratings_win_gives_half_k', () => {
    const d = eloDelta(1000, 1000, 1);
    expect(d.challenger).toBe(ELO_K_CHALLENGER / 2);
    expect(d.defender).toBe(-ELO_K_DEFENDER / 2);
  });
  it('test_equal_ratings_draw_is_zero', () => {
    const d = eloDelta(1200, 1200, 0.5);
    expect(d.challenger).toBe(0);
    expect(d.defender === 0).toBe(true);
  });
  it('test_underdog_win_gains_more_than_favourite_win', () => {
    expect(eloDelta(900, 1300, 1).challenger).toBeGreaterThan(eloDelta(1300, 900, 1).challenger);
  });
  it('test_favourite_loss_costs_more_than_underdog_loss', () => {
    expect(eloDelta(1300, 900, 0).challenger).toBeLessThan(eloDelta(900, 1300, 0).challenger);
  });
  it('test_defender_moves_opposite_and_less', () => {
    const d = eloDelta(1000, 1100, 1);
    expect(d.challenger).toBeGreaterThan(0);
    expect(d.defender).toBeLessThan(0);
    expect(Math.abs(d.defender)).toBeLessThan(d.challenger);
  });
});

describe('challengerScore (challenger is the AWAY side)', () => {
  it('test_away_win_draw_loss', () => {
    expect(challengerScore(0, 2)).toBe(1);
    expect(challengerScore(1, 1)).toBe(0.5);
    expect(challengerScore(3, 0)).toBe(0);
  });
});

describe('fanCrowdBonus', () => {
  it('test_grows_with_fans_and_caps', () => {
    expect(fanCrowdBonus(0)).toBe(0);
    expect(fanCrowdBonus(10)).toBeGreaterThan(0);
    expect(fanCrowdBonus(100000)).toBe(FAN_CROWD_MAX);
    expect(fanCrowdBonus(-5)).toBe(0);
  });
});

describe('todayUtc', () => {
  it('test_uses_utc_calendar_day', () => {
    expect(todayUtc(new Date('2026-12-26T23:30:00-05:00'))).toBe('2026-12-27');
  });
});
