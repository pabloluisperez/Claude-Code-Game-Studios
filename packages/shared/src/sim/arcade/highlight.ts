/**
 * Goal highlights for the 2D "visionado" (ADR-034 §Viewer).
 *
 * The statistical engine decides simulated matches and only knows "goal by X
 * in minute N". To SHOW that goal we stage a CPU-vs-CPU attack with the arcade
 * engine and search (deterministically) for a variant in which the scoring
 * side scores — preferably through the real scorer. The viewer then replays
 * that variant live. Display-only: never affects results.
 */

import { createArcadeMatch, stepArcade } from './engine.js';
import { shapeTarget } from './ai.js';
import { depthOf, toWorld } from './core.js';
import { clamp } from './math.js';
import type { ArcadeAttrs, ArcadeConfig, ArcadeSide, ArcadeState } from './types.js';

export const HIGHLIGHT_MAX_TICKS = 60 * 14;

function scaleAttrs(a: ArcadeAttrs, keys: (keyof ArcadeAttrs)[], k: number): ArcadeAttrs {
  const out = { ...a } as Record<keyof ArcadeAttrs, number>;
  for (const key of keys) out[key] = clamp(out[key] * k, 0.02, 1);
  return out as ArcadeAttrs;
}

export interface HighlightContext {
  /** Real minute of the goal (1-90): sets half, clock and attack direction. */
  readonly minute?: number;
  /** Score just before the goal, shown on the scoreboard. */
  readonly scoreBefore?: { home: number; away: number };
}

/** Build the staged attack for a given variant (deterministic). */
export function createHighlightState(
  config: ArcadeConfig,
  scoringSide: ArcadeSide,
  scorerId: string | null,
  variant: number,
  hctx: HighlightContext = {},
): ArcadeState {
  const s = createArcadeMatch({ ...config, humanSide: null, seed: `${config.seed}:hl:${scoringSide}:${variant}` });
  s.phase = 'play';
  s.restart = null;
  if (hctx.minute) {
    s.half = hctx.minute > 45 ? 2 : 1;
    // Start the clip ~10 s of match time before the goal minute.
    const inHalf = (hctx.minute - (s.half - 1) * 45 - 1) / 45;
    s.halfTick = Math.min(Math.max(0, Math.floor(s.halfTicks * inHalf) - 240), s.halfTicks - HIGHLIGHT_MAX_TICKS - 30);
  } else {
    s.half = variant % 2 === 0 ? 1 : 2;
    s.halfTick = Math.floor(s.halfTicks * 0.4);
  }
  if (hctx.scoreBefore) s.score = { ...hctx.scoreBefore };
  s.attackingSide = scoringSide;
  // Tilt the odds so a goal is findable in a few attempts.
  s.players = s.players.map((p) => {
    if (p.side === scoringSide) {
      const boost = p.id === scorerId ? 1.25 : 1.08;
      return { ...p, attrs: scaleAttrs(p.attrs, ['shooting', 'passing', 'dribbling', 'control'], boost) };
    }
    return { ...p, attrs: scaleAttrs(p.attrs, ['tackling', 'reflexes', 'handling'], 0.75) };
  });
  for (const p of s.players) {
    const [x, y] = shapeTarget(s, p, p.side === scoringSide);
    p.x = x;
    p.y = y;
  }
  // Ball to a midfielder/forward of the scoring side, 55-70% up the pitch.
  const carriers = s.players.filter((p) => p.side === scoringSide && (p.role === 'MID' || p.role === 'FWD'));
  const carrier = carriers[variant % carriers.length] ?? s.players.find((p) => p.side === scoringSide && p.index !== 0)!;
  const depth = 0.55 + ((variant * 7) % 16) / 100;
  const [cx, cy] = toWorld(s, scoringSide, depth, 0.25 + ((variant * 13) % 50) / 100);
  carrier.x = cx;
  carrier.y = cy;
  s.ball.x = cx;
  s.ball.y = cy;
  s.ball.owner = carrier.id;
  s.ball.lastTouch = carrier.id;
  s.ball.lastTouchSide = scoringSide;
  // Defenders behind the ball.
  for (const p of s.players) {
    if (p.side !== scoringSide && p.index !== 0 && depthOf(s, scoringSide, p.x) < depth - 0.05) {
      const [x] = toWorld(s, scoringSide, clamp(depth + 0.06 + (p.index % 3) * 0.05, 0, 0.95), 0);
      p.x = x;
    }
  }
  s.events = [];
  return s;
}

/** Search the first variant whose staged attack ends in a goal for `scoringSide`. */
export function findGoalHighlight(
  config: ArcadeConfig,
  scoringSide: ArcadeSide,
  scorerId: string | null,
  maxAttempts = 48,
  hctx: HighlightContext = {},
): { variant: number; scorerMatched: boolean } | null {
  let fallback: number | null = null;
  for (let v = 0; v < maxAttempts; v++) {
    const s = createHighlightState(config, scoringSide, scorerId, v, hctx);
    for (let t = 0; t < HIGHLIGHT_MAX_TICKS; t++) {
      stepArcade(s, 0);
      if (s.phase !== 'play' && s.phase !== 'goal') break; // out of play / set piece → discard
      const goal = s.events.find((e) => e.type === 'goal');
      if (goal) {
        if (goal.side === scoringSide) {
          if (!scorerId || goal.playerId === scorerId) return { variant: v, scorerMatched: true };
          if (fallback === null) fallback = v;
        }
        break;
      }
    }
    if (fallback !== null && v > maxAttempts / 2) break;
  }
  return fallback === null ? null : { variant: fallback, scorerMatched: false };
}
