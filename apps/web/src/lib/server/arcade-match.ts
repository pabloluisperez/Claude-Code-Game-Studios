/**
 * Arcade match — server side (ADR-034).
 *
 * Lifecycle of the user's fixture played in arcade mode:
 *   1. `prepareArcadeSession` (GET /match/[id]/play): freezes both XIs with
 *      their current attributes into a `match_sessions` row (state 'arcade',
 *      current_tick 0) and returns the ArcadeConfig the browser plays.
 *   2. `markArcadeStarted` (kick-off): current_tick 1. From now on a reload
 *      does NOT give a second attempt — an abandoned match is simulated.
 *   3. `submitArcadeResult`: decodes the input log, REPLAYS the whole match
 *      with the frozen config (server-authoritative), persists the replayed
 *      score through the same path as every other fixture, and stores the
 *      replay so it can be re-watched.
 */

import { db, players, clubs, fixtures, matchSessions, worldSnapshots, clubFans, playthroughs, eq, and, ne, gt, desc, inArray, sql } from '@smt/db';
import {
  arcade,
  type QuickMatchResult,
} from '@smt/shared';
import { persistFixtureResult } from './match-day-runner';
import { emitUserMatchResultEffects } from './user-match-result';
import { resolveFormation, selectStarters } from './interactive-match';

type ArcadeConfig = arcade.ArcadeConfig;
type ArcadeTeamInput = arcade.ArcadeTeamInput;
type ArcadeDifficulty = arcade.ArcadeDifficulty;

export const ARCADE_DIFFICULTIES: readonly ArcadeDifficulty[] = ['facil', 'normal', 'dificil', 'leyenda'];
/** Allowed match lengths (total real minutes). */
export const ARCADE_LENGTHS = [4, 6, 10] as const;

export function parseDifficulty(v: string | null | undefined): ArcadeDifficulty {
  return ARCADE_DIFFICULTIES.includes(v as ArcadeDifficulty) ? (v as ArcadeDifficulty) : 'normal';
}
export function parseLength(v: string | null | undefined): number {
  const n = Number(v);
  return (ARCADE_LENGTHS as readonly number[]).includes(n) ? n : 6;
}

const ROLE_ORDER: Record<string, number> = { GK: 0, DEF: 1, MID: 2, FWD: 3 };

const PLAYER_COLS = {
  id: players.id,
  firstName: players.firstName,
  lastName: players.lastName,
  position: players.position,
  skill: players.skill,
  fitness: players.fitness,
  morale: players.morale,
  form: players.form,
  velocidad: players.velocidad,
  resistencia: players.resistencia,
  agresividad: players.agresividad,
  calidad: players.calidad,
  speed: players.speed,
  finishing: players.finishing,
  passing: players.passing,
  dribbling: players.dribbling,
  tackling: players.tackling,
  strength: players.strength,
  vision: players.vision,
  reflexes: players.reflexes,
  handling: players.handling,
  kicking: players.kicking,
  suspendedMatchesRemaining: players.suspendedMatchesRemaining,
  availability: players.availability,
} as const;

/** Short display name: "J. Pérez". */
function shortName(first: string, last: string): string {
  const f = first.trim();
  return f ? `${f[0]}. ${last.trim()}` : last.trim();
}

function shortClub(name: string): string {
  const words = name.replace(/[^\p{L}\s]/gu, '').split(/\s+/).filter((w) => w.length > 2 && !/^(club|de|del|la|el|fc|cf|cd|ud|sd)$/i.test(w));
  return (words[0] ?? name).slice(0, 3).toUpperCase();
}

function rgb(h: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(h);
  const n = m ? parseInt(m[1]!, 16) : 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
/**
 * Two kits clash when they are close in colour OR similarly dark/light (two
 * dark kits read the same on grass from above even with different hues).
 */
export function kitsClash(a: string, b: string): boolean {
  const [r1, g1, b1] = rgb(a);
  const [r2, g2, b2] = rgb(b);
  const dist = Math.abs(r1 - r2) + Math.abs(g1 - g2) + Math.abs(b1 - b2);
  const lum = (r: number, g: number, bl: number) => 0.299 * r + 0.587 * g + 0.114 * bl;
  const dl = Math.abs(lum(r1, g1, b1) - lum(r2, g2, b2));
  return dist < 140 || (dl < 70 && dist < 330);
}

/** Load one club as an arcade team (available XI, GK first, ordered by line). */
export async function loadArcadeTeam(clubId: string): Promise<ArcadeTeamInput | null> {
  const [club] = await db
    .select({
      name: clubs.name,
      primary: clubs.kitPrimaryColor,
      secondary: clubs.kitSecondaryColor,
      ids: clubs.startingLineupPlayerIds,
      formation: clubs.preferredFormation,
      strength: clubs.strengthRating,
    })
    .from(clubs)
    .where(eq(clubs.id, clubId))
    .limit(1);
  if (!club) return null;
  const all = await db.select(PLAYER_COLS).from(players).where(eq(players.clubId, clubId));
  // Some generated clubs have no per-player roster (pre-existing world-gen
  // gap). Field a deterministic synthetic XI at the club's strength instead.
  if (all.length === 0) return syntheticTeam(clubId, club.name, club.primary, club.secondary, club.strength);
  const rows = all.filter(
    (p) => (p.suspendedMatchesRemaining ?? 0) <= 0 && p.availability !== 'leaving' && p.availability !== 'injured',
  );
  if (rows.length < 11) return null;
  const formation = resolveFormation(club.formation);
  const starters = selectStarters(rows, club.ids ?? null, formation)
    .slice()
    .sort((a, b) => (ROLE_ORDER[a.position] ?? 2) - (ROLE_ORDER[b.position] ?? 2) || b.skill - a.skill);
  // Guarantee a goalkeeper in slot 0 even if the manual XI has none.
  if (starters[0]?.position !== 'GK') {
    const gkIdx = starters.findIndex((p) => p.position === 'GK');
    if (gkIdx > 0) starters.unshift(...starters.splice(gkIdx, 1));
  }
  const toInput = (p: (typeof rows)[number], number: number, role: arcade.ArcadeRole): arcade.ArcadePlayerInput => ({
    id: p.id,
    name: shortName(p.firstName, p.lastName),
    number,
    role,
    skill: p.skill,
    fitness: p.fitness,
    morale: p.morale,
    form: p.form,
    velocidad: p.velocidad,
    resistencia: p.resistencia,
    agresividad: p.agresividad,
    calidad: p.calidad,
    speed: p.speed,
    finishing: p.finishing,
    passing: p.passing,
    dribbling: p.dribbling,
    tackling: p.tackling,
    strength: p.strength,
    vision: p.vision,
    reflexes: p.reflexes,
    handling: p.handling,
    kicking: p.kicking,
  });
  const xi = starters.slice(0, 11);
  const onPitch = new Set(xi.map((p) => p.id));
  // Bench: best available non-starters, a keeper first if there is one.
  const rest = rows.filter((p) => !onPitch.has(p.id)).sort((a, b) => b.skill - a.skill);
  const gkSub = rest.findIndex((p) => p.position === 'GK');
  if (gkSub > 0) rest.unshift(...rest.splice(gkSub, 1));
  return {
    clubId,
    name: club.name,
    shortName: shortClub(club.name),
    kitPrimary: club.primary,
    kitSecondary: club.secondary,
    formation,
    players: xi.map((p, i) => toInput(p, i + 1, i === 0 ? 'GK' : ((p.position as arcade.ArcadeRole) ?? 'MID'))),
    bench: rest.slice(0, BENCH_SIZE).map((p, i) => toInput(p, 12 + i, (p.position as arcade.ArcadeRole) ?? 'MID')),
  };
}

/** Substitutes offered in an arcade match. */
const BENCH_SIZE = 7;

export const SYNTHETIC_PREFIX = 'syn:';
const SYN_FIRST = ['Juan', 'Luis', 'Carlos', 'Iker', 'Mikel', 'Javi', 'Pablo', 'Unai', 'Sergio', 'Dani', 'Rubén', 'Álvaro', 'Íñigo', 'Asier'];
const SYN_LAST = ['García', 'Etxeberria', 'López', 'Aguirre', 'Martín', 'Zubizarreta', 'Ruiz', 'Iturralde', 'Sánchez', 'Goikoetxea', 'Díaz', 'Arana', 'Moreno', 'Larrea'];

/** Deterministic synthetic XI for a club without a roster (display + arcade only). */
export function syntheticTeam(clubId: string, name: string, primary: string, secondary: string, strength: number): ArcadeTeamInput {
  let h = arcade.hashSeed(clubId);
  const next = () => {
    h = (Math.imul(h ^ (h >>> 15), 2246822507) + 0x9e3779b9) >>> 0;
    return h / 4294967296;
  };
  const roles: arcade.ArcadeRole[] = ['GK', 'DEF', 'DEF', 'DEF', 'DEF', 'MID', 'MID', 'MID', 'MID', 'FWD', 'FWD'];
  const benchRoles: arcade.ArcadeRole[] = ['GK', 'DEF', 'MID', 'MID', 'FWD'];
  const q = Math.max(15, Math.min(90, strength));
  const v = () => Math.round(Math.max(5, Math.min(95, q + (next() - 0.5) * 16)));
  return {
    clubId,
    name,
    shortName: shortClub(name),
    kitPrimary: primary,
    kitSecondary: secondary,
    formation: '4-4-2',
    players: roles.map((role, i) => synth(i, role)),
    bench: benchRoles.map((role, i) => synth(11 + i, role)),
  };
  function synth(i: number, role: arcade.ArcadeRole): arcade.ArcadePlayerInput {
    return {
      id: `${SYNTHETIC_PREFIX}${clubId}:${i}`,
      name: shortName(SYN_FIRST[Math.floor(next() * SYN_FIRST.length)]!, SYN_LAST[Math.floor(next() * SYN_LAST.length)]!),
      number: i + 1,
      role,
      skill: v(),
      fitness: 90,
      morale: 60,
      form: 60,
      velocidad: v(),
      resistencia: v(),
      agresividad: v(),
      calidad: v(),
    };
  }
}

/** Swap the away kit to its secondary colour when both teams look alike. */
export function resolveKitClash(home: ArcadeTeamInput, away: ArcadeTeamInput): ArcadeTeamInput {
  if (!kitsClash(home.kitPrimary, away.kitPrimary)) return away;
  const alt = [away.kitSecondary, '#f8fafc', '#111827', '#facc15'].find((c) => !kitsClash(home.kitPrimary, c)) ?? '#facc15';
  return { ...away, kitPrimary: alt, kitSecondary: away.kitPrimary };
}

/** Build both teams for any fixture (used by the 2D viewer too). */
/**
 * A user fixture can only be played once its week has arrived (current or
 * overdue) — never ahead of the calendar, whatever URL is opened.
 */
export async function fixtureIsDue(playthroughId: string, fixtureId: string): Promise<boolean> {
  const [[pt], [fx]] = await Promise.all([
    db.select({ week: playthroughs.currentWeek }).from(playthroughs).where(eq(playthroughs.id, playthroughId)).limit(1),
    db.select({ week: fixtures.week }).from(fixtures).where(eq(fixtures.id, fixtureId)).limit(1),
  ]);
  return Boolean(pt && fx && fx.week <= pt.week);
}

export async function loadFixtureTeams(fixtureId: string): Promise<{ home: ArcadeTeamInput; away: ArcadeTeamInput; fx: { homeClubId: string; awayClubId: string; status: string } } | null> {
  const [fx] = await db
    .select({ homeClubId: fixtures.homeClubId, awayClubId: fixtures.awayClubId, status: fixtures.status })
    .from(fixtures)
    .where(eq(fixtures.id, fixtureId))
    .limit(1);
  if (!fx) return null;
  const home = await loadArcadeTeam(fx.homeClubId);
  const awayRaw = await loadArcadeTeam(fx.awayClubId);
  if (!home || !awayRaw) return null;
  return { home, away: resolveKitClash(home, awayRaw), fx };
}

type SessionRow = typeof matchSessions.$inferSelect;

/** Rebuild the frozen ArcadeConfig stored on an arcade session row. */
export function configFromRow(row: SessionRow): ArcadeConfig {
  const meta = row.preMatchSnapshot as { difficulty?: string; halfSeconds?: number; ambience?: { crowd: number; pitch: number }; engineVersion?: number };
  return {
    seed: row.seed,
    home: row.currentLineupHome as unknown as ArcadeTeamInput,
    away: row.currentLineupAway as unknown as ArcadeTeamInput,
    humanSide: row.playerClubSide === 'away' ? 'away' : 'home',
    difficulty: parseDifficulty(meta.difficulty),
    halfSeconds: meta.halfSeconds ?? 180,
    ...(meta.ambience ? { ambience: meta.ambience } : {}),
    ...(meta.engineVersion ? { engineVersion: meta.engineVersion } : {}),
  };
}

/**
 * Stadium conditions for the match venue (0..1). At the user's own ground they
 * come straight from the manager game's world state — attendance from
 * `fan_attendance`, surface from `field_quality` (groundskeeper budget) — so
 * neglecting the pitch or the fans shows on match day. AI venues (no world
 * state of their own) scale with the club's strength.
 */
export async function stadiumAmbience(playthroughId: string, userClubId: string, homeClubId: string): Promise<{ crowd: number; pitch: number }> {
  const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
  if (homeClubId === userClubId) {
    const [pt] = await db.select({ ws: worldSnapshots.worldState }).from(worldSnapshots).where(eq(worldSnapshots.playthroughId, playthroughId)).orderBy(desc(worldSnapshots.week)).limit(1);
    const ws = (pt?.ws ?? {}) as Record<string, number>;
    const [f] = await db.select({ n: sql<number>`COUNT(*)::int` }).from(clubFans).where(eq(clubFans.playthroughId, playthroughId));
    return { crowd: clamp01((ws.fan_attendance ?? 40) / 100 + fanCrowdBonus(f?.n ?? 0)), pitch: clamp01((ws.field_quality ?? 50) / 100) };
  }
  const [c] = await db.select({ s: clubs.strengthRating }).from(clubs).where(eq(clubs.id, homeClubId)).limit(1);
  const st = c?.s ?? 50;
  return { crowd: clamp01(0.25 + st / 130), pitch: clamp01(0.45 + st / 220) };
}

/** Extra crowd (0..1) at a career's own ground per online fan (ADR-035), and its cap. */
export const FAN_CROWD_PER_FAN = 0.004;
export const FAN_CROWD_MAX = 0.1;
export function fanCrowdBonus(fans: number): number {
  return Math.min(FAN_CROWD_MAX, Math.max(0, fans) * FAN_CROWD_PER_FAN);
}

export type PrepareResult =
  | { kind: 'ready'; sessionId: string; config: ArcadeConfig }
  | { kind: 'abandoned' }
  | { kind: 'unavailable' };

/**
 * Create (or reuse a not-yet-started) arcade session for the user's
 * scheduled fixture. Re-choosing difficulty/length before kick-off rebuilds it.
 */
export async function prepareArcadeSession(args: {
  playthroughId: string;
  clubId: string;
  fixtureId: string;
  difficulty: ArcadeDifficulty;
  lengthMinutes: number;
}): Promise<PrepareResult> {
  const { playthroughId, clubId, fixtureId, difficulty, lengthMinutes } = args;
  const teams = await loadFixtureTeams(fixtureId);
  if (!teams || teams.fx.status !== 'scheduled') return { kind: 'unavailable' };
  const side = teams.fx.homeClubId === clubId ? 'home' : teams.fx.awayClubId === clubId ? 'away' : null;
  if (!side) return { kind: 'unavailable' };
  if (!(await fixtureIsDue(playthroughId, fixtureId))) return { kind: 'unavailable' };

  const [existing] = await db
    .select()
    .from(matchSessions)
    .where(eq(matchSessions.fixtureId, fixtureId))
    .orderBy(desc(matchSessions.createdAt))
    .limit(1);
  if (existing && existing.state === 'arcade' && existing.currentTick > 0) return { kind: 'abandoned' };
  if (existing && existing.state !== 'arcade' && existing.state !== 'completed' && existing.state !== 'failed' && existing.state !== 'archived') {
    // A manager-mode (interactive) match is already under way for this fixture.
    return { kind: 'unavailable' };
  }

  const halfSeconds = (lengthMinutes * 60) / 2;
  const ambience = await stadiumAmbience(playthroughId, clubId, teams.fx.homeClubId);
  const values = {
    currentLineupHome: teams.home as unknown as object[],
    currentLineupAway: teams.away as unknown as object[],
    currentFormationHome: teams.home.formation,
    currentFormationAway: teams.away.formation,
    preMatchSnapshot: { kind: 'arcade', difficulty, halfSeconds, ambience, engineVersion: arcade.ARCADE_ENGINE_VERSION } as unknown as object,
    updatedAt: new Date(),
  };

  let row: SessionRow | undefined;
  if (existing && existing.state === 'arcade') {
    [row] = await db.update(matchSessions).set(values).where(eq(matchSessions.id, existing.id)).returning();
  } else {
    // Free the "one active session per playthrough" slot (other fixtures).
    await db
      .update(matchSessions)
      .set({ state: 'failed', updatedAt: new Date() })
      .where(and(eq(matchSessions.playthroughId, playthroughId), ne(matchSessions.fixtureId, fixtureId), inArray(matchSessions.state, ['pre_match', 'in_progress', 'paused_for_decision', 'arcade'])));
    [row] = await db
      .insert(matchSessions)
      .values({
        playthroughId,
        fixtureId,
        seed: `${playthroughId}:${fixtureId}:arcade:${Date.now().toString(36)}`,
        playerClubSide: side,
        playerClubId: clubId,
        prngState: 'arcade',
        state: 'arcade',
        currentTick: 0,
        ...values,
      })
      .returning();
  }
  if (!row) return { kind: 'unavailable' };
  return { kind: 'ready', sessionId: row.id, config: configFromRow(row) };
}

async function loadOwnedArcadeRow(sessionId: string, playthroughId: string): Promise<SessionRow | null> {
  const [row] = await db.select().from(matchSessions).where(eq(matchSessions.id, sessionId)).limit(1);
  if (!row || row.playthroughId !== playthroughId || row.state !== 'arcade') return null;
  return row;
}

/** A session can take a result only once, and only after kick-off. */
export function arcadeSubmittable(row: { state: string; currentTick: number }): boolean {
  return row.state === 'arcade' && row.currentTick > 0;
}

/** Kick-off happened: from now on leaving the page forfeits the arcade attempt. */
export async function markArcadeStarted(sessionId: string, playthroughId: string): Promise<boolean> {
  const row = await loadOwnedArcadeRow(sessionId, playthroughId);
  if (!row) return false;
  await db.update(matchSessions).set({ currentTick: 1, updatedAt: new Date() }).where(eq(matchSessions.id, sessionId));
  return true;
}

/**
 * Replay the submitted input log and persist the authoritative result.
 * Returns the replayed score, or an error code.
 */
export async function submitArcadeResult(args: {
  sessionId: string;
  playthroughId: string;
  clubId: string;
  inputLog: string;
  /** JSON list of manager commands (subs/tactics) issued during play. */
  commands?: string | null;
}): Promise<{ ok: true; homeScore: number; awayScore: number; fixtureId: string } | { ok: false; error: string }> {
  const row = await loadOwnedArcadeRow(args.sessionId, args.playthroughId);
  if (!row) return { ok: false, error: 'Sesión arcade no válida o ya cerrada.' };
  // Only a kicked-off session (`?/start` → current_tick 1) can be submitted:
  // otherwise leaving mid-match and replaying would dodge the abandonment rule.
  if (!arcadeSubmittable(row)) return { ok: false, error: 'El partido no ha empezado.' };
  const config = configFromRow(row);

  let inputs: Uint8Array;
  let commands: arcade.ArcadeCommand[];
  try {
    inputs = arcade.decodeInputLog(args.inputLog, arcade.maxMatchTicks(config));
    commands = arcade.parseArcadeCommands(args.commands, config.humanSide === 'away' ? 'away' : 'home', arcade.maxMatchTicks(config));
  } catch {
    return { ok: false, error: 'Registro de partido inválido.' };
  }
  const result = arcade.runArcade(config, inputs, commands);
  // A legit client submits at the final whistle; a short log means the match
  // was cut (CPU would have played the rest) — still legal, replay decides.

  const [fx] = await db
    .select({ seasonId: fixtures.seasonId, homeClubId: fixtures.homeClubId, awayClubId: fixtures.awayClubId, week: fixtures.week, status: fixtures.status })
    .from(fixtures)
    .where(eq(fixtures.id, row.fixtureId))
    .limit(1);
  if (!fx || fx.status === 'played') return { ok: false, error: 'El partido ya se jugó.' };

  const winner: QuickMatchResult['winner'] =
    result.homeScore > result.awayScore ? 'home' : result.awayScore > result.homeScore ? 'away' : 'draw';
  // Synthetic players don't exist in `players`: keep their goals/cards on the
  // score sheet but without a player id (no suspensions/effects to apply).
  const isReal = (id: string | undefined) => Boolean(id) && !id!.startsWith(SYNTHETIC_PREFIX);
  const playedIds = (side: 'home' | 'away'): string[] => [
    ...config[side].players.map((p) => p.id),
    ...result.events.filter((e) => e.type === 'substitution' && e.side === side && e.playerId).map((e) => e.playerId!),
  ];
  const events = arcade.arcadeToMatchEvents(result).map((e) => (isReal(e.player_id) ? e : { ...e, player_id: undefined }));
  const quick: QuickMatchResult = {
    homeScore: result.homeScore,
    awayScore: result.awayScore,
    winner,
    homeStrength: 50,
    awayStrength: 50,
    events: events as unknown as QuickMatchResult['events'],
    // Everyone who played (starters + substitutes who came on) gets the match
    // fatigue/morale, as in manager mode (which passes the final lineup).
    homeStarterIds: playedIds('home').filter((id) => isReal(id)),
    awayStarterIds: playedIds('away').filter((id) => isReal(id)),
  };

  const claimed = await db.transaction(async (tx) => {
    // Atomic claim: only one concurrent submit flips arcade → completed; the
    // rest see 0 rows and persist nothing.
    const [won] = await tx
      .update(matchSessions)
      .set({ state: 'completed', updatedAt: new Date() })
      .where(and(eq(matchSessions.id, row.id), eq(matchSessions.state, 'arcade'), gt(matchSessions.currentTick, 0)))
      .returning({ id: matchSessions.id });
    if (!won) return false;
    // Fixture already resolved elsewhere (e.g. simulated on advance): keep it.
    const applied = await persistFixtureResult(tx, {
      fixtureId: row.fixtureId,
      seasonId: fx.seasonId,
      homeClubId: fx.homeClubId,
      awayClubId: fx.awayClubId,
      seed: row.seed,
      playthroughId: args.playthroughId,
      week: fx.week,
      isUserDivision: true,
      result: quick,
      playedAt: new Date(),
    });
    if (!applied) return false;
    // Keep the replay (config + input log) so the match can be re-watched.
    await tx
      .update(fixtures)
      .set({
        matchOutcomeData: {
          winner,
          homeStrength: 50,
          awayStrength: 50,
          events,
          arcade: { config, inputLog: args.inputLog, commands, stats: result.stats, difficulty: config.difficulty },
        },
      })
      .where(eq(fixtures.id, row.fixtureId));
    return true;
  });
  if (!claimed) return { ok: false, error: 'Sesión arcade no válida o ya cerrada.' };

  await emitUserMatchResultEffects({ playthroughId: args.playthroughId, clubId: args.clubId, week: fx.week });
  return { ok: true, homeScore: result.homeScore, awayScore: result.awayScore, fixtureId: row.fixtureId };
}

/** Latest arcade session row for a fixture (for the /match mode panel). */
export async function arcadeSessionStatus(fixtureId: string): Promise<'none' | 'ready' | 'abandoned'> {
  const [row] = await db
    .select({ state: matchSessions.state, currentTick: matchSessions.currentTick })
    .from(matchSessions)
    .where(eq(matchSessions.fixtureId, fixtureId))
    .orderBy(desc(matchSessions.createdAt))
    .limit(1);
  if (!row || row.state !== 'arcade') return 'none';
  return row.currentTick > 0 ? 'abandoned' : 'ready';
}
