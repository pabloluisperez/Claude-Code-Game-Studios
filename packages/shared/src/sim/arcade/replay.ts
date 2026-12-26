/**
 * Input logs + authoritative replay (ADR-034 §Server authority).
 *
 * The browser records one input mask per engine step and submits the log
 * run-length encoded. The server decodes it, validates it, and replays the
 * whole match with the same config — the replayed score is the only one that
 * is persisted. A tampered log can only produce a different (but still
 * legal) match, never an arbitrary score.
 */

import { GOAL_CELEBRATION_TICKS, HALFTIME_TICKS } from './constants.js';
import { createArcadeMatch, stepArcade } from './engine.js';
import { INPUT_MASK_MAX, type ArcadeConfig, type ArcadeResult, type ArcadeState } from './types.js';

/** RLE-encode masks as "mask.count" pairs in base 36, comma separated. */
export function encodeInputLog(masks: ArrayLike<number>): string {
  const out: string[] = [];
  let i = 0;
  while (i < masks.length) {
    const m = masks[i]!;
    let j = i + 1;
    while (j < masks.length && masks[j] === m) j++;
    out.push(`${m.toString(36)}.${(j - i).toString(36)}`);
    i = j;
  }
  return out.join(',');
}

/** Upper bound of steps a match can take (used to bound decoding work). */
export function maxMatchTicks(config: ArcadeConfig): number {
  const half = Math.round(config.halfSeconds * 60);
  return half * 2 + HALFTIME_TICKS + 40 * GOAL_CELEBRATION_TICKS + 10;
}

/** Decode + validate an input log. Throws on malformed / oversized input. */
export function decodeInputLog(log: string, maxTicks: number): Uint8Array {
  if (log.length === 0) return new Uint8Array(0);
  if (log.length > maxTicks * 8) throw new Error('input log too large');
  const parts = log.split(',');
  let total = 0;
  const pairs: [number, number][] = [];
  for (const part of parts) {
    const [ms, cs] = part.split('.');
    if (!ms || !cs || !/^[0-9a-z]+$/.test(ms) || !/^[0-9a-z]+$/.test(cs)) throw new Error('bad input log token');
    const m = parseInt(ms, 36);
    const c = parseInt(cs, 36);
    if (!(m >= 0 && m <= INPUT_MASK_MAX) || !(c > 0)) throw new Error('bad input log value');
    total += c;
    if (total > maxTicks) throw new Error('input log longer than a match');
    pairs.push([m, c]);
  }
  const out = new Uint8Array(total);
  let k = 0;
  for (const [m, c] of pairs) {
    out.fill(m, k, k + c);
    k += c;
  }
  return out;
}

export function resultOf(state: ArcadeState): ArcadeResult {
  return {
    homeScore: state.score.home,
    awayScore: state.score.away,
    events: state.events,
    stats: state.stats,
    ticks: state.tick,
  };
}

/** Run a full match (CPU fills any missing input with 0). */
export function runArcade(config: ArcadeConfig, inputs: ArrayLike<number> | null): ArcadeResult {
  const state = createArcadeMatch(config);
  const cap = maxMatchTicks(config);
  let i = 0;
  while (state.phase !== 'fulltime' && i < cap) {
    stepArcade(state, inputs ? (inputs[i] ?? 0) : 0);
    i++;
  }
  return resultOf(state);
}

/** Map engine events → the manager game's MatchEvent shape (goals + cards). */
export function arcadeToMatchEvents(result: ArcadeResult): {
  type: 'goal' | 'yellow_card' | 'red_card';
  minute: number;
  team: 'home' | 'away';
  player_id: string | undefined;
  causal_node: null;
  reason?: string;
}[] {
  const out: ReturnType<typeof arcadeToMatchEvents> = [];
  for (const e of result.events) {
    if ((e.type === 'goal' || e.type === 'yellow_card' || e.type === 'red_card') && e.side) {
      out.push({
        type: e.type,
        minute: e.minute,
        team: e.side,
        player_id: e.playerId ?? undefined,
        causal_node: null,
        ...(e.type === 'goal' ? { reason: 'arcade' } : {}),
      });
    }
  }
  return out;
}
