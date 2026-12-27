/**
 * Launch bots (ADR-037) — pure parts: identities pass the signup rules,
 * personalities are stable and in range, active hours wrap past midnight,
 * and the human-proxy bot actually plays (scores, passes) deterministically.
 */
import { describe, it, expect } from 'vitest';
import { signupSchema } from '@smt/shared/schemas/auth';
import { arcade } from '@smt/shared';
import { botIdentity, personalityOf, isAwake, rngFrom, madridHour } from '../src/lib/server/bots';

describe('bot identities', () => {
  it('test_bots_identity_passes_signup_validation', () => {
    const rnd = rngFrom(1);
    for (let i = 0; i < 300; i++) {
      const id = botIdentity(rnd);
      const r = signupSchema.safeParse({ email: `${id.username}@bots.tsm.invalid`, username: id.username, password: 'x'.repeat(12) });
      expect(r.success, id.username).toBe(true);
      expect(id.clubName.length).toBeGreaterThanOrEqual(2);
      expect(id.kitPrimaryColor).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });
  it('test_bots_identities_are_varied', () => {
    const rnd = rngFrom(2);
    const names = new Set(Array.from({ length: 100 }, () => botIdentity(rnd).username));
    expect(names.size).toBeGreaterThan(70);
  });
});

describe('bot personality', () => {
  it('test_bots_personality_is_stable_and_in_range', () => {
    const a = personalityOf('5f0e3c1e-1111-4a4a-9b9b-000000000001');
    expect(personalityOf('5f0e3c1e-1111-4a4a-9b9b-000000000001')).toEqual(a);
    expect(a.activity).toBeGreaterThanOrEqual(0.25);
    expect(a.activity).toBeLessThanOrEqual(0.9);
    expect(a.skill).toBeGreaterThanOrEqual(0.2);
    expect(a.skill).toBeLessThanOrEqual(0.9);
  });
  it('test_bots_active_hours_wrap_past_midnight', () => {
    const night = { activity: 1, skill: 0.5, hours: [10, 25] as [number, number] };
    expect(isAwake(night, 0)).toBe(true); // 00:xx counts as 24
    expect(isAwake(night, 3)).toBe(false);
    expect(isAwake(night, 9)).toBe(false);
    expect(isAwake(night, 22)).toBe(true);
  });
  it('test_bots_madrid_hour_uses_the_timezone', () => {
    expect(madridHour(new Date('2026-07-01T10:30:00Z'))).toBe(12); // CEST
    expect(madridHour(new Date('2026-12-01T23:30:00Z'))).toBe(0); // CET, next day
  });
});

describe('human-proxy arcade bot', () => {
  it('test_bots_arcade_bot_plays_a_believable_deterministic_match', () => {
    const team = (side: 'home' | 'away'): arcade.ArcadeTeamInput => ({
      clubId: side, name: side, shortName: side.slice(0, 3).toUpperCase(), kitPrimary: side === 'home' ? '#dc2626' : '#2563eb', kitSecondary: '#fff', formation: '4-4-2',
      players: (['GK', 'DEF', 'DEF', 'DEF', 'DEF', 'MID', 'MID', 'MID', 'MID', 'FWD', 'FWD'] as const).map((role, i) => ({
        id: `${side}${i}`, name: `P${i}`, number: i + 1, role, skill: 60, fitness: 100, morale: 70, form: 60, velocidad: 60, resistencia: 60, agresividad: 50, calidad: 60,
        speed: 60, finishing: 60, passing: 60, dribbling: 60, tackling: 60, strength: 60, vision: 60, reflexes: 60, handling: 60, kicking: 60,
      })),
    });
    const play = () => {
      const cfg: arcade.ArcadeConfig = { seed: 'botgame', home: team('home'), away: team('away'), humanSide: 'away', difficulty: 'normal', halfSeconds: 120 };
      const s = arcade.createArcadeMatch(cfg);
      const bot = arcade.makeArcadeBot('away', 0.6, 9);
      while (s.phase !== 'fulltime') arcade.stepArcade(s, bot(s));
      return s;
    };
    const s = play();
    expect(s.stats.away.passes).toBeGreaterThan(3);
    expect(s.stats.away.shots).toBeGreaterThan(0);
    expect(play().score).toEqual(s.score);
  });
});
