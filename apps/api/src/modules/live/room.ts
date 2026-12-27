/**
 * Live 1v1 lockstep room (ADR-036) — pure logic, no sockets/DB (unit tested).
 *
 * Collects each side's input masks (strictly sequential ticks), and whenever
 * both sides hold a tick it steps the server's own engine copy and returns the
 * new frames to relay. Ticks 1..delay are pre-filled with 0 so play starts at
 * once. The server's engine decides full time and the official score.
 */
import { arcade } from '@smt/shared';
import { LIVE_FORFEIT_GOALS, LIVE_PAUSES_PER_SIDE, LIVE_PAUSE_MS, type LiveFrames } from '@smt/shared/types/live';

type Side = 'home' | 'away';

export interface RoomResult {
  homeScore: number;
  awayScore: number;
  forfeitSide: Side | null;
  homeLog: string;
  awayLog: string;
  commands: arcade.ArcadeCommand[];
}

export class LiveRoom {
  readonly inputs: LiveFrames;
  /** Frames already relayed (= server engine tick). */
  emitted = 0;
  result: RoomResult | null = null;
  readonly lastInputAt: Record<Side, number>;
  /** Accepted manager commands, tick-stamped (applied before that tick's step). */
  readonly commands: arcade.ArcadeCommand[] = [];
  paused: { side: Side; until: number } | null = null;
  readonly pausesUsed: Record<Side, number> = { home: 0, away: 0 };
  private readonly state: arcade.ArcadeState;

  constructor(
    readonly config: arcade.ArcadeConfig,
    readonly delay: number,
    now: number,
  ) {
    this.inputs = { home: new Array(delay).fill(0), away: new Array(delay).fill(0) };
    this.state = arcade.createArcadeMatch(config);
    this.lastInputAt = { home: now, away: now };
  }

  /**
   * Accept a side's mask for tick t. Duplicates (resend after a reconnect) are
   * ignored; gaps, run-ahead beyond the delay window and bad masks are rejected.
   * Returns the newly completed frames (possibly empty).
   */
  addInput(side: Side, t: number, mask: number, now: number): { from: number; home: number[]; away: number[] } | null {
    if (this.result) return null;
    if (!Number.isInteger(t) || !Number.isInteger(mask) || mask < 0 || mask > arcade.INPUT_MASK_MAX) return null;
    const arr = this.inputs[side];
    if (t <= arr.length) return null; // duplicate
    if (t !== arr.length + 1) return null; // gap
    if (t > this.emitted + this.delay + 1) return null; // running ahead of the lockstep window
    arr.push(mask);
    this.lastInputAt[side] = now;
    return this.flush();
  }

  /** Pause the match (no frames relayed until resume). Returns the deadline, or null if refused. */
  pause(side: Side, now: number): number | null {
    if (this.result || this.paused || this.pausesUsed[side] >= LIVE_PAUSES_PER_SIDE) return null;
    this.pausesUsed[side]++;
    this.paused = { side, until: now + LIVE_PAUSE_MS };
    return this.paused.until;
  }

  /** Resume: `side` = manual (only the pauser), null = auto at timeout. */
  resume(side: Side | null, now: number): boolean {
    if (!this.paused || (side && side !== this.paused.side)) return false;
    this.paused = null;
    // Nobody was expected to send during the pause: restart the stall clocks.
    this.lastInputAt.home = now;
    this.lastInputAt.away = now;
    return true;
  }

  /**
   * A side's sub/tactic, only while paused and only for its own side. Stamped
   * with the current engine tick (no step happens while paused, so it applies
   * right before the next step — same rule as runArcade) and applied to the
   * server engine now; illegal ones (bad ids, sub limit) are refused.
   */
  command(side: Side, raw: unknown): arcade.ArcadeCommand | null {
    if (!this.paused || this.result || this.commands.length >= 40) return null;
    let cmd: arcade.ArcadeCommand;
    try {
      [cmd] = arcade.parseArcadeCommands([{ ...(raw as object), tick: this.state.tick, side }], side, arcade.maxMatchTicks(this.config)) as [arcade.ArcadeCommand];
    } catch {
      return null;
    }
    if (!arcade.applyArcadeCommand(this.state, cmd)) return null;
    this.commands.push(cmd);
    return cmd;
  }

  /** Step the server engine through every tick both sides now hold. */
  flush(): { from: number; home: number[]; away: number[] } | null {
    if (this.paused) return null;
    const from = this.emitted + 1;
    const ready = Math.min(this.inputs.home.length, this.inputs.away.length);
    const cap = arcade.maxMatchTicks(this.config);
    while (this.emitted < ready && this.state.phase !== 'fulltime' && this.emitted < cap) {
      arcade.stepArcade(this.state, this.inputs.home[this.emitted]!, this.inputs.away[this.emitted]!);
      this.emitted++;
    }
    if (this.state.phase === 'fulltime' || this.emitted >= cap) this.finish(this.state.score.home, this.state.score.away, null);
    if (this.emitted < from) return null;
    return { from, home: this.inputs.home.slice(from - 1, this.emitted), away: this.inputs.away.slice(from - 1, this.emitted) };
  }

  /** Frames relayed so far (for a reconnecting client). */
  frames(): LiveFrames {
    return { home: this.inputs.home.slice(0, this.emitted), away: this.inputs.away.slice(0, this.emitted) };
  }

  forfeit(side: Side): RoomResult {
    const g = LIVE_FORFEIT_GOALS;
    return this.finish(side === 'home' ? 0 : g, side === 'home' ? g : 0, side);
  }

  /** The side that stopped sending while the other kept playing (stall), if any. */
  stalled(now: number, timeoutMs: number): Side | null {
    if (this.result || this.paused) return null;
    for (const side of ['home', 'away'] as const) {
      const other = side === 'home' ? 'away' : 'home';
      const behind = this.inputs[side].length <= this.emitted;
      if (behind && now - this.lastInputAt[side] > timeoutMs && now - this.lastInputAt[other] < timeoutMs) return side;
    }
    return null;
  }

  private finish(homeScore: number, awayScore: number, forfeitSide: Side | null): RoomResult {
    if (!this.result) {
      this.result = {
        homeScore,
        awayScore,
        forfeitSide,
        homeLog: arcade.encodeInputLog(this.inputs.home.slice(0, this.emitted)),
        awayLog: arcade.encodeInputLog(this.inputs.away.slice(0, this.emitted)),
        commands: this.commands.slice(),
      };
    }
    return this.result;
  }
}
