/**
 * Arcade match engine — public types (ADR-034).
 *
 * A real-time, top-down (Sensible Soccer style) football engine. Pure and
 * deterministic: same config + same input log ⇒ bit-identical result on the
 * browser and on the server. The server replays the client's input log to get
 * the authoritative score (server-authoritative rule).
 *
 * Coordinates are metres. Pitch x ∈ [0, PITCH_LENGTH], y ∈ [0, PITCH_WIDTH],
 * z = height. One tick = 1/60 s.
 */

export type ArcadeSide = 'home' | 'away';
export type ArcadeRole = 'GK' | 'DEF' | 'MID' | 'FWD';
export type ArcadeFormation = '4-4-2' | '4-3-3' | '3-5-2' | '5-3-2';
export type ArcadeDifficulty = 'facil' | 'normal' | 'dificil' | 'leyenda';

/** Raw player data as stored in the DB (0-100 scales). Optional = may be null. */
export interface ArcadePlayerInput {
  readonly id: string;
  readonly name: string;
  readonly number: number;
  readonly role: ArcadeRole;
  readonly skill: number;
  readonly fitness: number;
  readonly morale: number;
  readonly form: number;
  readonly velocidad: number;
  readonly resistencia: number;
  readonly agresividad: number;
  readonly calidad: number;
  readonly speed?: number | null;
  readonly finishing?: number | null;
  readonly passing?: number | null;
  readonly dribbling?: number | null;
  readonly tackling?: number | null;
  readonly strength?: number | null;
  readonly vision?: number | null;
  readonly reflexes?: number | null;
  readonly handling?: number | null;
  readonly kicking?: number | null;
}

/** Derived in-engine attributes, all normalised to [0, 1]. */
export interface ArcadeAttrs {
  readonly pace: number;
  readonly accel: number;
  readonly stamina: number;
  readonly control: number;
  readonly dribbling: number;
  readonly passing: number;
  readonly shooting: number;
  readonly power: number;
  readonly tackling: number;
  readonly strength: number;
  readonly aggression: number;
  readonly vision: number;
  readonly reflexes: number;
  readonly handling: number;
}

export interface ArcadeTeamInput {
  readonly clubId: string;
  readonly name: string;
  readonly shortName: string;
  readonly kitPrimary: string;
  readonly kitSecondary: string;
  readonly formation: ArcadeFormation;
  /** Exactly 11 starters, index 0 must be the goalkeeper. */
  readonly players: readonly ArcadePlayerInput[];
  /** Substitutes available during the match (optional). */
  readonly bench?: readonly ArcadePlayerInput[];
}

export type ArcadeMentality = 'defensive' | 'balanced' | 'attacking';

/** Live team tactics (start from the config formation, changeable mid-match). */
export interface ArcadeTactics {
  formation: ArcadeFormation;
  mentality: ArcadeMentality;
}

/**
 * Manager commands issued during play (pause menu). Logged with the tick they
 * apply at so the server replay reproduces them exactly.
 */
export type ArcadeCommand =
  | { readonly tick: number; readonly side: ArcadeSide; readonly kind: 'sub'; readonly outId: string; readonly inId: string }
  | { readonly tick: number; readonly side: ArcadeSide; readonly kind: 'formation'; readonly formation: ArcadeFormation }
  | { readonly tick: number; readonly side: ArcadeSide; readonly kind: 'mentality'; readonly mentality: ArcadeMentality };

export interface ArcadeConfig {
  readonly seed: string;
  readonly home: ArcadeTeamInput;
  readonly away: ArcadeTeamInput;
  /** Which side the human controls (null = CPU vs CPU, e.g. highlights). */
  /** Human-controlled side; 'both' = live 1v1 (one human per side, ADR-036); null = CPU vs CPU. */
  readonly humanSide: ArcadeSide | 'both' | null;
  readonly difficulty: ArcadeDifficulty;
  /** Real-time seconds per half. */
  readonly halfSeconds: number;
  /**
   * Stadium conditions from the manager game (0..1). `crowd` is the fill of
   * the stands (visual only); `pitch` is the playing surface quality — a worn
   * pitch slows the rolling ball and causes more bad touches. Default 0.7/0.8.
   */
  /** ARCADE_ENGINE_VERSION the session was created with (replay compatibility). */
  readonly engineVersion?: number;
  readonly ambience?: { readonly crowd: number; readonly pitch: number; /** Mowing pattern name (visual). */ readonly mowing?: string };
}

// ── Input ────────────────────────────────────────────────────────────────────

/** Input bitmask for one controller on one tick. */
export const INPUT = {
  UP: 1,
  DOWN: 2,
  LEFT: 4,
  RIGHT: 8,
  /** Pass (tap: ground pass, hold: lofted) · defending: switch player. */
  PASS: 16,
  /** Shoot (hold to charge) · defending: slide tackle. */
  SHOOT: 32,
  SPRINT: 64,
} as const;
export const INPUT_MASK_MAX = 127;

// ── State ────────────────────────────────────────────────────────────────────

export type PlayerAction = 'run' | 'slide' | 'down' | 'dive' | 'celebrate';

export interface ArcadePlayer {
  readonly id: string;
  readonly name: string;
  readonly number: number;
  readonly role: ArcadeRole;
  readonly side: ArcadeSide;
  /** Index within its team (0 = GK). */
  readonly index: number;
  readonly attrs: ArcadeAttrs;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Unit facing vector. */
  fx: number;
  fy: number;
  /** 1 = fresh, 0 = exhausted. */
  energy: number;
  action: PlayerAction;
  actionTicks: number;
  /** Dive direction (GK) or slide direction. */
  ax: number;
  ay: number;
  sentOff: boolean;
  yellow: number;
  /** Ticks until this player may touch the ball again (after kicking). */
  noTouchTicks: number;
  /** Ticks until the AI re-thinks (reaction delay). */
  thinkTicks: number;
  /** AI-owned scratch target. */
  tx: number;
  ty: number;
}

export interface ArcadeBall {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Player id in possession (dribbling) or null when loose / in flight. */
  owner: string | null;
  /** Last player to touch the ball. */
  lastTouch: string | null;
  lastTouchSide: ArcadeSide | null;
  /** Aftertouch: ticks remaining and the kick direction it bends relative to. */
  aftertouchTicks: number;
  kdx: number;
  kdy: number;
  /** Side that kicked the current shot (for keeper logic), null if not a shot. */
  shotBy: ArcadeSide | null;
  /** Kicker id of the in-flight pass/shot (for assists / interceptions). */
  kickedBy: string | null;
  /** Previous kicker (assist candidate). */
  prevKickedBy: string | null;
  /** True when the in-flight kick was made by the human (enables aftertouch). */
  humanKick: boolean;
}

export type RestartKind = 'kickoff' | 'throw_in' | 'corner' | 'goal_kick' | 'free_kick' | 'penalty' | 'gk_hold';

export interface ArcadeRestart {
  readonly kind: RestartKind;
  readonly side: ArcadeSide;
  readonly takerId: string;
  readonly x: number;
  readonly y: number;
  /** Ticks before the restart may be taken / before CPU auto-takes it. */
  wait: number;
  /** Ticks after which a human taker is forced to play it. */
  timeout: number;
  /**
   * Walk-in stage: the taker runs to the ball (and, on kick-offs, everyone
   * jogs back to their half) before the restart can be taken — no teleports.
   */
  setup: boolean;
  setupTicks: number;
  /** Kick-off only: flat [x0, y0, x1, y1, …] target per player index. */
  targets: number[] | null;
}

export type ArcadePhase = 'play' | 'restart' | 'goal' | 'halftime' | 'fulltime';

export type ArcadeEventType =
  | 'kickoff'
  | 'goal'
  | 'shot'
  | 'save'
  | 'post'
  | 'foul'
  | 'yellow_card'
  | 'red_card'
  | 'tackle'
  | 'corner'
  | 'throw_in'
  | 'goal_kick'
  | 'penalty'
  | 'substitution'
  | 'halftime'
  | 'fulltime';

export interface ArcadeEvent {
  readonly type: ArcadeEventType;
  readonly tick: number;
  /** Scoreboard minute (1-90) when it happened. */
  readonly minute: number;
  readonly side: ArcadeSide | null;
  readonly playerId: string | null;
  readonly assistId?: string | null;
  readonly x?: number;
  readonly y?: number;
}

export interface ArcadeStats {
  shots: number;
  onTarget: number;
  possessionTicks: number;
  passes: number;
  passesCompleted: number;
  tackles: number;
  fouls: number;
  corners: number;
}

/** One human's control state. */
export interface ArcadeHumanCtl {
  /** Controlled player id (null if none assigned). */
  id: string | null;
  /** Ticks holding PASS / SHOOT (charge). */
  passHold: number;
  shootHold: number;
  /** Previous tick's mask (edge detection). */
  prevMask: number;
  /** Ticks since last auto-switch (switch throttle). */
  switchCooldown: number;
}

export interface ArcadeState {
  readonly config: ArcadeConfig;
  tick: number;
  half: 1 | 2;
  /** Ticks elapsed in the current half. */
  halfTick: number;
  readonly halfTicks: number;
  phase: ArcadePhase;
  phaseTicks: number;
  score: { home: number; away: number };
  players: ArcadePlayer[];
  ball: ArcadeBall;
  restart: ArcadeRestart | null;
  /** Per-side human control state (only the human side(s) use theirs). */
  ctl: Record<ArcadeSide, ArcadeHumanCtl>;
  rng: number;
  events: ArcadeEvent[];
  stats: { home: ArcadeStats; away: ArcadeStats };
  /** Possession side for AI shape (last side that controlled the ball). */
  attackingSide: ArcadeSide | null;
  /** Tick of the last pass kick per side (pass completion bookkeeping). */
  pendingPass: { side: ArcadeSide; kicker: string; receiver: string | null } | null;
  tactics: { home: ArcadeTactics; away: ArcadeTactics };
  /** Bench ids already used + substitutions made, per side. */
  subs: { home: string[]; away: string[] };
}

export interface ArcadeResult {
  readonly homeScore: number;
  readonly awayScore: number;
  readonly events: readonly ArcadeEvent[];
  readonly stats: { home: ArcadeStats; away: ArcadeStats };
  readonly ticks: number;
}
