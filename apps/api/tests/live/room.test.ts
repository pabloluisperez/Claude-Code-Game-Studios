/**
 * Live 1v1 lockstep room (ADR-036): input acceptance rules, frame relay,
 * server engine == replay of the stored logs, forfeit and stall detection.
 */
import { describe, it, expect } from 'vitest';
import { arcade } from '@smt/shared';
import { LiveRoom } from '../../src/modules/live/room.js';
import { LIVE_PAUSES_PER_SIDE, LIVE_PAUSE_MS } from '@smt/shared/types/live';

const DELAY = 6;

function team(side: 'home' | 'away', q: number): arcade.ArcadeTeamInput {
  const roles: arcade.ArcadeRole[] = ['GK', 'DEF', 'DEF', 'DEF', 'DEF', 'MID', 'MID', 'MID', 'MID', 'FWD', 'FWD'];
  return {
    clubId: `club-${side}`, name: `${side} FC`, shortName: side.slice(0, 3).toUpperCase(),
    kitPrimary: side === 'home' ? '#dc2626' : '#2563eb', kitSecondary: '#ffffff', formation: '4-4-2',
    players: roles.map((role, i) => ({
      id: `${side}-${i}`, name: `P${i}`, number: i + 1, role, skill: q, fitness: 100, morale: 70, form: 60,
      velocidad: q, resistencia: q, agresividad: 50, calidad: q,
      speed: q, finishing: q, passing: q, dribbling: q, tackling: q, strength: q, vision: q, reflexes: q, handling: q, kicking: q,
    })),
  };
}

function config(seed = 'live-test'): arcade.ArcadeConfig {
  return { seed, home: team('home', 60), away: team('away', 58), humanSide: 'both', difficulty: 'normal', halfSeconds: 20 };
}

describe('LiveRoom', () => {
  it('test_live_room_prefilled_delay_frames_relay_on_first_flush', () => {
    const room = new LiveRoom(config(), DELAY, 0);
    const f = room.flush();
    expect(f).toEqual({ from: 1, home: new Array(DELAY).fill(0), away: new Array(DELAY).fill(0) });
    expect(room.emitted).toBe(DELAY);
  });

  it('test_live_room_rejects_gaps_runahead_bad_masks_and_ignores_duplicates', () => {
    const room = new LiveRoom(config(), DELAY, 0);
    room.flush();
    expect(room.addInput('home', DELAY + 2, 1, 0)).toBeNull(); // gap
    expect(room.inputs.home.length).toBe(DELAY);
    expect(room.addInput('home', DELAY + 1, 999, 0)).toBeNull(); // bad mask
    expect(room.addInput('home', DELAY + 1, 1, 0)).toBeNull(); // accepted, but away missing → no frame
    expect(room.inputs.home.length).toBe(DELAY + 1);
    expect(room.addInput('home', DELAY + 1, 5, 0)).toBeNull(); // duplicate ignored
    expect(room.inputs.home[DELAY]).toBe(1);
    // Window: at most emitted + delay + 1 (= 2·delay + 1 here) — the next one is rejected.
    for (let t = DELAY + 2; t <= 2 * DELAY + 1; t++) room.addInput('home', t, 1, 0);
    expect(room.inputs.home.length).toBe(2 * DELAY + 1);
    expect(room.addInput('home', 2 * DELAY + 2, 1, 0)).toBeNull();
    expect(room.inputs.home.length).toBe(2 * DELAY + 1);
    expect(room.addInput('away', DELAY + 1, 2, 0)).toEqual({ from: DELAY + 1, home: [1], away: [2] });
  });

  it('test_live_room_full_match_matches_replay_of_stored_logs', () => {
    const cfg = config('live-full');
    const room = new LiveRoom(cfg, DELAY, 0);
    room.flush();
    let r = 12345;
    const rnd = () => ((r = (r * 1103515245 + 12345) & 0x7fffffff) >> 8) & arcade.INPUT_MASK_MAX;
    let t = DELAY + 1;
    while (!room.result && t < 20000) {
      room.addInput('home', t, rnd(), 0);
      room.addInput('away', t, rnd(), 0);
      t++;
    }
    expect(room.result).not.toBeNull();
    const res = room.result!;
    const max = arcade.maxMatchTicks(cfg);
    const replay = arcade.runArcade(cfg, arcade.decodeInputLog(res.homeLog, max), [], arcade.decodeInputLog(res.awayLog, max));
    expect([replay.homeScore, replay.awayScore]).toEqual([res.homeScore, res.awayScore]);
    expect(res.forfeitSide).toBeNull();
  });

  it('test_live_room_forfeit_awards_three_nil_to_the_rival', () => {
    const room = new LiveRoom(config(), DELAY, 0);
    expect(room.forfeit('home')).toMatchObject({ homeScore: 0, awayScore: 3, forfeitSide: 'home' });
    expect(room.addInput('home', DELAY + 1, 0, 0)).toBeNull(); // closed
  });

  it('test_live_room_detects_the_side_that_stopped_sending', () => {
    const room = new LiveRoom(config(), DELAY, 0);
    room.flush();
    room.addInput('away', DELAY + 1, 0, 25_000); // away keeps playing, home silent since t=0
    expect(room.stalled(25_000, 20_000)).toBe('home');
    expect(room.stalled(10_000, 20_000)).toBeNull();
  });

  it('test_live_room_pause_limits_and_only_pauser_resumes', () => {
    const room = new LiveRoom(config(), DELAY, 0);
    room.flush();
    expect(room.pause('home', 1000)).toBe(1000 + LIVE_PAUSE_MS);
    expect(room.pause('away', 1000)).toBeNull(); // already paused
    expect(room.resume('away', 2000)).toBe(false); // not the pauser
    expect(room.resume('home', 2000)).toBe(true);
    for (let i = 1; i < LIVE_PAUSES_PER_SIDE; i++) { expect(room.pause('home', 3000)).not.toBeNull(); room.resume(null, 3000); }
    expect(room.pause('home', 4000)).toBeNull(); // limit reached
    expect(room.pause('away', 4000)).not.toBeNull(); // the rival still has his own
  });

  it('test_live_room_paused_relays_nothing_no_stall_then_auto_resume_flushes', () => {
    const room = new LiveRoom(config(), DELAY, 0);
    room.flush();
    room.pause('home', 0);
    expect(room.addInput('home', DELAY + 1, 1, 0)).toBeNull();
    expect(room.addInput('away', DELAY + 1, 2, 0)).toBeNull(); // both held, but paused
    expect(room.emitted).toBe(DELAY);
    expect(room.stalled(40_000, 20_000)).toBeNull();
    expect(room.resume(null, LIVE_PAUSE_MS)).toBe(true); // timeout
    expect(room.flush()).toEqual({ from: DELAY + 1, home: [1], away: [2] });
    expect(room.stalled(LIVE_PAUSE_MS + 5_000, 20_000)).toBeNull(); // stall clocks restarted
  });

  it('test_live_room_commands_only_while_paused_own_side_and_tick_stamped', () => {
    const cfg = withBench(config('live-cmd'));
    const room = new LiveRoom(cfg, DELAY, 0);
    room.flush();
    expect(room.command('home', { kind: 'formation', formation: '4-3-3' })).toBeNull(); // not paused
    room.pause('away', 0);
    expect(room.command('away', { kind: 'sub', outId: 'home-9', inId: 'home-b0' })).toBeNull(); // not his side
    expect(room.command('home', { kind: 'sub', outId: 'home-9', inId: 'nope' })).toBeNull(); // illegal
    expect(room.command('home', { kind: 'formation', formation: '9-9-9' })).toBeNull(); // malformed
    const c = room.command('home', { kind: 'sub', outId: 'home-9', inId: 'home-b0' });
    expect(c).toEqual({ tick: DELAY, side: 'home', kind: 'sub', outId: 'home-9', inId: 'home-b0' });
    expect(room.command('home', { kind: 'sub', outId: 'home-b0', inId: 'home-b0' })).toBeNull(); // already used
  });

  it('test_live_room_match_with_pause_and_sub_matches_replay_with_commands', () => {
    const cfg = withBench(config('live-cmd-full'));
    const room = new LiveRoom(cfg, DELAY, 0);
    room.flush();
    let r = 777;
    const rnd = () => ((r = (r * 1103515245 + 12345) & 0x7fffffff) >> 8) & arcade.INPUT_MASK_MAX;
    let t = DELAY + 1;
    while (!room.result && t < 20000) {
      if (t === 900) {
        room.pause('away', 0);
        expect(room.command('away', { kind: 'sub', outId: 'away-10', inId: 'away-b1' })).not.toBeNull();
        expect(room.command('home', { kind: 'mentality', mentality: 'attacking' })).not.toBeNull();
      }
      room.addInput('home', t, rnd(), 0);
      room.addInput('away', t, rnd(), 0);
      if (t === 905) { room.resume('away', 0); room.flush(); }
      t++;
    }
    const res = room.result!;
    expect(res.commands).toHaveLength(2);
    const max = arcade.maxMatchTicks(cfg);
    const replay = arcade.runArcade(cfg, arcade.decodeInputLog(res.homeLog, max), res.commands, arcade.decodeInputLog(res.awayLog, max));
    expect([replay.homeScore, replay.awayScore]).toEqual([res.homeScore, res.awayScore]);
    // Without the commands the replay diverges (the sub really changed the match).
    const plain = arcade.runArcade(cfg, arcade.decodeInputLog(res.homeLog, max), [], arcade.decodeInputLog(res.awayLog, max));
    expect(JSON.stringify(plain.events)).not.toBe(JSON.stringify(replay.events));
  });
});

function withBench(cfg: arcade.ArcadeConfig): arcade.ArcadeConfig {
  const bench = (t: arcade.ArcadeTeamInput, side: string) => t.players.slice(5, 9).map((p, i) => ({ ...p, id: `${side}-b${i}`, number: 12 + i }));
  return { ...cfg, home: { ...cfg.home, bench: bench(cfg.home, 'home') }, away: { ...cfg.away, bench: bench(cfg.away, 'away') } };
}
