/**
 * Live 1v1 lockstep room (ADR-036): input acceptance rules, frame relay,
 * server engine == replay of the stored logs, forfeit and stall detection.
 */
import { describe, it, expect } from 'vitest';
import { arcade } from '@smt/shared';
import { LiveRoom } from '../../src/modules/live/room.js';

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
});
