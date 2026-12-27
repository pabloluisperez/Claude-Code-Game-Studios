/**
 * Live 1v1 lockstep protocol (ADR-036) — Socket.IO namespace `/live`.
 *
 * Each client sends its input mask for tick `t` (sequential, at most
 * `LIVE_INPUT_DELAY + 1` ticks ahead of the frames it has received). When the
 * server holds both sides' masks for a tick it relays the pair to both
 * clients, which step the deterministic engine identically. The server steps
 * its own copy too: it detects full time and owns the official score.
 */
import type { ArcadeCommand, ArcadeConfig, ArcadeSide } from '../sim/arcade/types.js';

/** Ticks of input delay (100 ms at 60 Hz); ticks 1..delay are pre-filled with 0. */
export const LIVE_INPUT_DELAY = 6;
/** A side that drops (disconnect or no input) for this long forfeits 0–3. */
export const LIVE_RECONNECT_MS = 20_000;
/** Score awarded on a forfeit. */
export const LIVE_FORFEIT_GOALS = 3;
/** Pauses each side may call per match (server-authoritative). */
export const LIVE_PAUSES_PER_SIDE = 2;
/** A pause auto-resumes after this long. */
export const LIVE_PAUSE_MS = 45_000;

/** An active pause: who called it and how long until it auto-resumes. */
export interface LivePause {
  side: ArcadeSide;
  remainingMs: number;
}

/** A manager command (sub/tactic) without its tick: the server stamps it. */
export type LiveCommandRequest =
  | { kind: 'sub'; outId: string; inId: string }
  | { kind: 'formation'; formation: string }
  | { kind: 'mentality'; mentality: string };

export interface LiveFrames {
  /** Masks per side; index 0 = tick 1. */
  home: number[];
  away: number[];
}

export interface LiveServerToClientEvents {
  /** Joined; waiting for the rival to connect. */
  'live:waiting': () => void;
  /** Match on (or resumed): `frames` = all frames relayed so far, `sent` = our masks already received. */
  'live:start': (d: {
    config: ArcadeConfig;
    side: ArcadeSide;
    delay: number;
    frames: LiveFrames;
    sent: number;
    /** Commands accepted so far (tick-stamped), for the fast-forward. */
    commands: ArcadeCommand[];
    pause: LivePause | null;
    pausesUsed: Record<ArcadeSide, number>;
  }) => void;
  /** The match is paused: no frames until `live:resumed`. Both sides may make changes. */
  'live:paused': (d: LivePause) => void;
  'live:resumed': () => void;
  /** An accepted command, stamped with the tick it applies at (before that tick's step). */
  'live:command': (c: ArcadeCommand) => void;
  /** New complete frames starting at tick `from` (1-based). */
  'live:frames': (d: { from: number; home: number[]; away: number[] }) => void;
  'live:opponent': (d: { connected: boolean }) => void;
  'live:end': (d: { homeScore: number; awayScore: number; forfeitSide: ArcadeSide | null }) => void;
  'live:error': (d: { message: string }) => void;
}

export interface LiveClientToServerEvents {
  'live:join': (matchId: string) => void;
  'live:input': (t: number, mask: number) => void;
  'live:pause': () => void;
  /** Only the side that paused can resume early. */
  'live:resume': () => void;
  /** Only while paused, only for the sender's own side. */
  'live:command': (c: LiveCommandRequest) => void;
}
