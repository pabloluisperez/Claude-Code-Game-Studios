/**
 * Live 1v1 lockstep protocol (ADR-036) — Socket.IO namespace `/live`.
 *
 * Each client sends its input mask for tick `t` (sequential, at most
 * `LIVE_INPUT_DELAY + 1` ticks ahead of the frames it has received). When the
 * server holds both sides' masks for a tick it relays the pair to both
 * clients, which step the deterministic engine identically. The server steps
 * its own copy too: it detects full time and owns the official score.
 */
import type { ArcadeConfig, ArcadeSide } from '../sim/arcade/types.js';

/** Ticks of input delay (100 ms at 60 Hz); ticks 1..delay are pre-filled with 0. */
export const LIVE_INPUT_DELAY = 6;
/** A side that drops (disconnect or no input) for this long forfeits 0–3. */
export const LIVE_RECONNECT_MS = 20_000;
/** Score awarded on a forfeit. */
export const LIVE_FORFEIT_GOALS = 3;

export interface LiveFrames {
  /** Masks per side; index 0 = tick 1. */
  home: number[];
  away: number[];
}

export interface LiveServerToClientEvents {
  /** Joined; waiting for the rival to connect. */
  'live:waiting': () => void;
  /** Match on (or resumed): `frames` = all frames relayed so far, `sent` = our masks already received. */
  'live:start': (d: { config: ArcadeConfig; side: ArcadeSide; delay: number; frames: LiveFrames; sent: number }) => void;
  /** New complete frames starting at tick `from` (1-based). */
  'live:frames': (d: { from: number; home: number[]; away: number[] }) => void;
  'live:opponent': (d: { connected: boolean }) => void;
  'live:end': (d: { homeScore: number; awayScore: number; forfeitSide: ArcadeSide | null }) => void;
  'live:error': (d: { message: string }) => void;
}

export interface LiveClientToServerEvents {
  'live:join': (matchId: string) => void;
  'live:input': (t: number, mask: number) => void;
}
