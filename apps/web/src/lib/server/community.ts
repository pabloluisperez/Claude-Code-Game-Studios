/**
 * Async multiplayer (ADR-035): public careers, fans with a daily visit, and
 * ghost challenges ranked by ELO.
 *
 * Careers never share a calendar. A visit reads another career and writes a
 * small, capped reward back to it; a challenge freezes both XIs into an arcade
 * config, the challenger plays it AWAY at the target's ground against the CPU
 * (driving the target's XI with the target's tactics) and the server replays
 * the input log to decide the score, exactly like a league arcade match
 * (ADR-034). Challenges never touch either career's fixtures, fatigue or money.
 */

import { notifyCareer } from './push';
import { randomInt } from 'node:crypto';
import { db, playthroughs, clubs, users, players, clubFans, ghostChallenges, eq, and, ne, desc, sql, inArray, gte, or } from '@smt/db';
import { arcade } from '@smt/shared';
import { loadArcadeTeam, resolveKitClash, stadiumAmbience, parseLength } from './arcade-match';

type ArcadeConfig = arcade.ArcadeConfig;

// ── Tuning (GDD design/gdd/async-multiplayer.md §Tuning Knobs) ─────────────
/** Rewarded fan visits a career can receive per UTC day (anti alt-account farming). */
export const FAN_DAILY_CAP = 20;
/** Money per rewarded visit, in k€ (financial_balance unit). */
export const FAN_VISIT_EUR_K = 1;
/** fanBase increase per rewarded visit. */
export const FAN_VISIT_FANBASE = 1;
/** Challenges a career can launch per UTC day, and per rival per day. */
export const CHALLENGES_PER_DAY = 5;
/** Minimum weeks played for a career's visits/challenges to count. */
export const MIN_ACTIVE_WEEKS = 1;
/** ELO K-factors: the challenger plays, the defender's ghost moves half as much. */
export const ELO_K_CHALLENGER = 32;
export const ELO_K_DEFENDER = 16;
/** CPU difficulty for ghosts — fixed so the ranking compares like with like. */
export const GHOST_DIFFICULTY: arcade.ArcadeDifficulty = 'normal';
/** Grace after the final whistle before an unsubmitted started challenge is forfeited. */
const FORFEIT_GRACE_MS = 15 * 60 * 1000;

/**
 * ELO change for the challenger (score 1 win, 0.5 draw, 0 loss) and the
 * defender. Pure — unit tested.
 */
export function eloDelta(challenger: number, defender: number, score: 0 | 0.5 | 1): { challenger: number; defender: number } {
  const expected = 1 / (1 + 10 ** ((defender - challenger) / 400));
  const d = score - expected;
  return { challenger: Math.round(ELO_K_CHALLENGER * d), defender: -Math.round(ELO_K_DEFENDER * d) };
}

/** Challenger's score from an arcade result where the challenger is AWAY. */
export function challengerScore(homeScore: number, awayScore: number): 0 | 0.5 | 1 {
  return awayScore > homeScore ? 1 : awayScore === homeScore ? 0.5 : 0;
}

export function todayUtc(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newCode(): string {
  let s = '';
  for (let i = 0; i < 6; i++) s += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return s;
}

// ── Public profile ─────────────────────────────────────────────────────────

export interface CareerRef {
  playthroughId: string;
  clubId: string;
  userId: string;
  username: string;
  code: string;
  clubName: string;
  city: string;
  division: string;
  tier: number;
  groupIndex: number;
  kitPrimary: string;
  kitSecondary: string;
  fanBase: number;
  currentWeek: number;
  elo: number;
}

const CAREER_COLS = {
  playthroughId: playthroughs.id,
  clubId: playthroughs.clubId,
  userId: playthroughs.userId,
  username: users.username,
  code: playthroughs.publicCode,
  clubName: clubs.name,
  city: clubs.city,
  division: clubs.division,
  tier: clubs.tier,
  groupIndex: clubs.groupIndex,
  kitPrimary: clubs.kitPrimaryColor,
  kitSecondary: clubs.kitSecondaryColor,
  fanBase: clubs.fanBase,
  currentWeek: playthroughs.currentWeek,
  elo: playthroughs.eloRating,
} as const;

function careerQuery() {
  return db
    .select(CAREER_COLS)
    .from(playthroughs)
    .innerJoin(clubs, eq(clubs.id, playthroughs.clubId))
    .innerJoin(users, eq(users.id, playthroughs.userId));
}

/** Turn the public profile on (allocating a code once) or off. */
export async function setPublic(playthroughId: string, isPublic: boolean): Promise<string | null> {
  const [pt] = await db.select({ code: playthroughs.publicCode }).from(playthroughs).where(eq(playthroughs.id, playthroughId)).limit(1);
  if (!pt) return null;
  let code = pt.code;
  for (let i = 0; !code && i < 5; i++) {
    const c = newCode();
    const [taken] = await db.select({ id: playthroughs.id }).from(playthroughs).where(eq(playthroughs.publicCode, c)).limit(1);
    if (!taken) code = c;
  }
  await db.update(playthroughs).set({ isPublic, publicCode: code }).where(eq(playthroughs.id, playthroughId));
  return code;
}

/** A PUBLIC career by its share code (null if unknown or private). */
export async function findPublicCareer(code: string): Promise<CareerRef | null> {
  const clean = code.trim().toUpperCase();
  if (!/^[A-Z0-9]{4,12}$/.test(clean)) return null;
  const [row] = await careerQuery().where(and(eq(playthroughs.publicCode, clean), eq(playthroughs.isPublic, true))).limit(1);
  return (row as CareerRef | undefined) ?? null;
}

/** Public careers by username or club name fragment. */
export async function searchPublicCareers(q: string, limit = 20): Promise<CareerRef[]> {
  const term = q.trim();
  if (term.length < 2) return [];
  const like = `%${term.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
  const rows = await careerQuery()
    .where(and(eq(playthroughs.isPublic, true), or(sql`${users.username} ILIKE ${like}`, sql`${clubs.name} ILIKE ${like}`, sql`${playthroughs.publicCode} = ${term.toUpperCase()}`)))
    .orderBy(desc(playthroughs.eloRating))
    .limit(limit);
  return rows as CareerRef[];
}

/** Top public careers by ELO. */
export async function ranking(limit = 25): Promise<CareerRef[]> {
  const rows = await careerQuery().where(eq(playthroughs.isPublic, true)).orderBy(desc(playthroughs.eloRating), desc(clubs.fanBase)).limit(limit);
  return rows as CareerRef[];
}

/** Average skill of a club's best XI (shown so rivals can judge a challenge). */
export async function squadRating(clubId: string): Promise<number> {
  const rows = await db.select({ s: players.skill }).from(players).where(eq(players.clubId, clubId)).orderBy(desc(players.skill)).limit(11);
  if (rows.length === 0) return 0;
  return Math.round(rows.reduce((a, r) => a + r.s, 0) / rows.length);
}

// ── Fans ───────────────────────────────────────────────────────────────────

export async function fanCount(playthroughId: string): Promise<number> {
  const [r] = await db.select({ n: sql<number>`COUNT(*)::int` }).from(clubFans).where(eq(clubFans.playthroughId, playthroughId));
  return r?.n ?? 0;
}

export async function fanRow(fanUserId: string, playthroughId: string) {
  const [r] = await db.select().from(clubFans).where(and(eq(clubFans.fanUserId, fanUserId), eq(clubFans.playthroughId, playthroughId))).limit(1);
  return r ?? null;
}

/** Careers a user follows, with whether today's visit is still available. */
export async function followedCareers(fanUserId: string) {
  const rows = await db
    .select({ ...CAREER_COLS, lastVisitDay: clubFans.lastVisitDay, visitDays: clubFans.visitDays })
    .from(clubFans)
    .innerJoin(playthroughs, eq(playthroughs.id, clubFans.playthroughId))
    .innerJoin(clubs, eq(clubs.id, playthroughs.clubId))
    .innerJoin(users, eq(users.id, playthroughs.userId))
    .where(and(eq(clubFans.fanUserId, fanUserId), eq(playthroughs.isPublic, true)))
    .orderBy(desc(clubFans.createdAt));
  const today = todayUtc();
  return rows.map((r) => ({ ...(r as CareerRef), visitDays: r.visitDays, visitedToday: r.lastVisitDay === today }));
}

export type VisitResult =
  | { ok: true; rewarded: boolean; visitDays: number }
  | { ok: false; error: string };

/**
 * The daily "visita de aficionado": follows the career if needed and, once per
 * UTC day, pays it FAN_VISIT_EUR_K and +FAN_VISIT_FANBASE — unless the career
 * already got FAN_DAILY_CAP rewarded visits today or the visitor's own career
 * is not yet active (the visit still counts for the visitor's streak).
 */
export async function fanVisit(fanUserId: string, target: CareerRef): Promise<VisitResult> {
  if (target.userId === fanUserId) return { ok: false, error: 'No puedes ser aficionado de tu propio club.' };
  const today = todayUtc();
  return db.transaction(async (tx) => {
    const [own] = await tx.select({ week: playthroughs.currentWeek }).from(playthroughs).where(eq(playthroughs.userId, fanUserId)).orderBy(desc(playthroughs.currentWeek)).limit(1);
    await tx.insert(clubFans).values({ fanUserId, playthroughId: target.playthroughId }).onConflictDoNothing();
    // Lock the fan row so a double click can't visit twice.
    const [row] = await tx
      .select()
      .from(clubFans)
      .where(and(eq(clubFans.fanUserId, fanUserId), eq(clubFans.playthroughId, target.playthroughId)))
      .for('update');
    if (!row) return { ok: false as const, error: 'No se pudo registrar la visita.' };
    if (row.lastVisitDay === today) return { ok: false as const, error: 'Ya has visitado este club hoy. Vuelve mañana.' };
    const [paid] = await tx
      .select({ n: sql<number>`COUNT(*)::int` })
      .from(clubFans)
      .where(and(eq(clubFans.playthroughId, target.playthroughId), eq(clubFans.lastVisitDay, today), eq(clubFans.lastVisitRewarded, true)));
    const rewarded = (own?.week ?? 0) >= MIN_ACTIVE_WEEKS && (paid?.n ?? 0) < FAN_DAILY_CAP;
    await tx
      .update(clubFans)
      .set({ lastVisitDay: today, lastVisitRewarded: rewarded, visitDays: row.visitDays + 1 })
      .where(and(eq(clubFans.fanUserId, fanUserId), eq(clubFans.playthroughId, target.playthroughId)));
    if (rewarded) {
      await tx.update(clubs).set({ fanBase: sql`${clubs.fanBase} + ${FAN_VISIT_FANBASE}` }).where(eq(clubs.id, target.clubId));
      // Same money path as the transfer market (latest world snapshot, k€).
      await tx.execute(sql`UPDATE world_snapshots
        SET world_state = jsonb_set(world_state, '{financial_balance}',
          to_jsonb(COALESCE((world_state->>'financial_balance')::numeric, 0) + ${FAN_VISIT_EUR_K}))
        WHERE id = (SELECT id FROM world_snapshots WHERE playthrough_id = ${target.playthroughId}
                    ORDER BY week DESC, created_at DESC NULLS LAST LIMIT 1)`);
    }
    return { ok: true as const, rewarded, visitDays: row.visitDays + 1 };
  });
}

/** Stop following (no refund of past rewards). */
export async function unfollow(fanUserId: string, playthroughId: string): Promise<void> {
  await db.delete(clubFans).where(and(eq(clubFans.fanUserId, fanUserId), eq(clubFans.playthroughId, playthroughId)));
}

// ── Ghost challenges ───────────────────────────────────────────────────────

export type ChallengeRow = typeof ghostChallenges.$inferSelect;

export type CreateChallengeResult = { ok: true; id: string } | { ok: false; error: string };

/** Requirements the challenger's career must meet to issue a ghost challenge (Spanish reasons; empty = ok). */
export function challengeBlockers(me: { isPublic: boolean; currentWeek: number }): string[] {
  const reasons: string[] = [];
  if (!me.isPublic) reasons.push('Haz pública tu carrera para poder retar (así te pueden devolver el reto).');
  if (me.currentWeek < MIN_ACTIVE_WEEKS) reasons.push('Juega al menos una semana de tu carrera antes de retar.');
  return reasons;
}

/** Freeze both XIs and create a challenge the challenger plays right away. */
export async function createChallenge(challengerPtId: string, target: CareerRef, lengthMinutes: number, opts: { cupTieId?: string } = {}): Promise<CreateChallengeResult> {
  await forfeitStale(challengerPtId);
  const [me] = await careerQuery().where(eq(playthroughs.id, challengerPtId)).limit(1);
  if (!me) return { ok: false, error: 'No tienes una carrera activa.' };
  if (me.playthroughId === target.playthroughId || me.userId === target.userId) return { ok: false, error: 'No puedes retarte a ti mismo.' };
  if (!opts.cupTieId) {
  const [pub] = await db.select({ p: playthroughs.isPublic }).from(playthroughs).where(eq(playthroughs.id, challengerPtId)).limit(1);
  const blocker = challengeBlockers({ isPublic: Boolean(pub?.p), currentWeek: me.currentWeek })[0];
  if (blocker) return { ok: false, error: blocker };

  const dayStart = new Date(`${todayUtc()}T00:00:00Z`);
  const todays = await db
    .select({ target: ghostChallenges.targetPlaythroughId })
    .from(ghostChallenges)
    .where(and(eq(ghostChallenges.challengerPlaythroughId, challengerPtId), gte(ghostChallenges.createdAt, dayStart)));
  if (todays.some((t) => t.target === target.playthroughId)) return { ok: false, error: 'Ya has retado hoy a este club. Vuelve mañana.' };
  if (todays.length >= CHALLENGES_PER_DAY) return { ok: false, error: `Máximo ${CHALLENGES_PER_DAY} retos al día.` };
  } // cup legs: no public/activity/daily-limit checks (the cup draw decides who plays whom)

  const [home, awayRaw] = await Promise.all([loadArcadeTeam(target.clubId), loadArcadeTeam(me.clubId)]);
  if (!home) return { ok: false, error: 'El rival no tiene once disponible ahora mismo.' };
  if (!awayRaw) return { ok: false, error: 'No tienes once disponible (lesiones o sanciones).' };
  const away = resolveKitClash(home, awayRaw);
  const ambience = await stadiumAmbience(target.playthroughId, target.clubId, target.clubId);
  const config: ArcadeConfig = {
    seed: `ghost:${challengerPtId}:${target.playthroughId}:${Date.now().toString(36)}`,
    home,
    away,
    humanSide: 'away',
    difficulty: GHOST_DIFFICULTY,
    halfSeconds: (parseLength(String(lengthMinutes)) * 60) / 2,
    ambience,
    engineVersion: arcade.ARCADE_ENGINE_VERSION,
  };
  const [row] = await db
    .insert(ghostChallenges)
    .values({ challengerPlaythroughId: challengerPtId, targetPlaythroughId: target.playthroughId, config: config as unknown as object, cupTieId: opts.cupTieId ?? null })
    .returning({ id: ghostChallenges.id });
  return row ? { ok: true, id: row.id } : { ok: false, error: 'No se pudo crear el reto.' };
}

export async function loadChallenge(id: string): Promise<ChallengeRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [row] = await db.select().from(ghostChallenges).where(eq(ghostChallenges.id, id)).limit(1);
  return row ?? null;
}

/** Kick-off: from now on leaving the page forfeits the challenge. */
export async function startChallenge(id: string, challengerPtId: string): Promise<boolean> {
  const res = await db
    .update(ghostChallenges)
    .set({ state: 'started', startedAt: new Date() })
    .where(and(eq(ghostChallenges.id, id), eq(ghostChallenges.challengerPlaythroughId, challengerPtId), eq(ghostChallenges.state, 'ready')))
    .returning({ id: ghostChallenges.id });
  return res.length > 0;
}

/** Apply a final score + ELO to both careers (inside a transaction). */
async function settle(row: ChallengeRow, homeScore: number, awayScore: number, state: 'completed' | 'forfeit', extra: { inputLog?: string; commands?: unknown } = {}) {
  return db.transaction(async (tx) => {
    // Guard against a concurrent settle (double submit / forfeit race).
    const [locked] = await tx.select({ state: ghostChallenges.state }).from(ghostChallenges).where(eq(ghostChallenges.id, row.id)).for('update');
    // Only a kicked-off challenge (startChallenge → 'started') can be settled.
    if (!locked || locked.state !== 'started') return null;
    const pts = await tx
      .select({ id: playthroughs.id, elo: playthroughs.eloRating })
      .from(playthroughs)
      .where(inArray(playthroughs.id, [row.challengerPlaythroughId, row.targetPlaythroughId]))
      .for('update');
    const rc = pts.find((p) => p.id === row.challengerPlaythroughId)?.elo ?? 1000;
    const rt = pts.find((p) => p.id === row.targetPlaythroughId)?.elo ?? 1000;
    // Cup legs don't move the ranking (the cup has its own stakes).
    const d = row.cupTieId ? { challenger: 0, defender: 0 } : eloDelta(rc, rt, challengerScore(homeScore, awayScore));
    if (!row.cupTieId) {
      await tx.update(playthroughs).set({ eloRating: Math.max(100, rc + d.challenger) }).where(eq(playthroughs.id, row.challengerPlaythroughId));
      await tx.update(playthroughs).set({ eloRating: Math.max(100, rt + d.defender) }).where(eq(playthroughs.id, row.targetPlaythroughId));
    }
    await tx
      .update(ghostChallenges)
      .set({ state, homeScore, awayScore, eloDelta: d.challenger, defenderEloDelta: d.defender, completedAt: new Date(), inputLog: extra.inputLog ?? null, commands: (extra.commands ?? null) as object | null })
      .where(eq(ghostChallenges.id, row.id));
    return d.challenger;
  }).then(async (delta) => {
    // A settled cup leg may complete its tie (dynamic import: cup.ts imports this module).
    if (delta !== null && row.cupTieId) await (await import('./cup')).resolveTie(row.cupTieId);
    if (delta !== null && !row.cupTieId) {
      // Push to the defender (fire-and-forget; challenger plays away → home = defender).
      void careerRefById(row.challengerPlaythroughId).then((c) =>
        notifyCareer(row.targetPlaythroughId, { title: 'Te han retado', body: `${c?.clubName ?? 'Un rival'} jugó en tu campo: ${homeScore}–${awayScore}`, url: `/comunidad/reto/${row.id}` }),
      ).catch(() => {});
    }
    return delta;
  });
}

/** Forfeit (0-3 loss) the challenger's started challenges that can no longer be submitted. */
export async function forfeitStale(challengerPtId: string): Promise<void> {
  const rows = await db
    .select()
    .from(ghostChallenges)
    .where(and(eq(ghostChallenges.challengerPlaythroughId, challengerPtId), eq(ghostChallenges.state, 'started')));
  const now = Date.now();
  for (const r of rows) {
    const cfg = r.config as unknown as ArcadeConfig;
    const deadline = (r.startedAt?.getTime() ?? 0) + (cfg.halfSeconds ?? 180) * 2000 + FORFEIT_GRACE_MS;
    if (now > deadline) await settle(r, 3, 0, 'forfeit');
  }
}

/** Reloading a started challenge = abandoning it (same rule as league arcade). */
export async function forfeitChallenge(row: ChallengeRow): Promise<void> {
  if (row.state === 'started') await settle(row, 3, 0, 'forfeit');
}

export type SubmitChallengeResult =
  | { ok: true; homeScore: number; awayScore: number; eloDelta: number }
  | { ok: false; error: string };

/** Replay the input log (server-authoritative) and settle the challenge. */
export async function submitChallenge(id: string, challengerPtId: string, inputLog: string, rawCommands: string | null): Promise<SubmitChallengeResult> {
  const row = await loadChallenge(id);
  if (!row || row.challengerPlaythroughId !== challengerPtId || (row.state !== 'started' && row.state !== 'ready')) {
    return { ok: false, error: 'Reto no válido o ya cerrado.' };
  }
  if (row.state !== 'started') return { ok: false, error: 'El partido no ha empezado.' };
  const config = row.config as unknown as ArcadeConfig;
  let inputs: Uint8Array;
  let commands: arcade.ArcadeCommand[];
  try {
    inputs = arcade.decodeInputLog(inputLog, arcade.maxMatchTicks(config));
    commands = arcade.parseArcadeCommands(rawCommands, 'away', arcade.maxMatchTicks(config));
  } catch {
    return { ok: false, error: 'Registro de partido inválido.' };
  }
  const result = arcade.runArcade(config, inputs, commands);
  const delta = await settle(row, result.homeScore, result.awayScore, 'completed', { inputLog, commands });
  if (delta === null) return { ok: false, error: 'El reto ya estaba cerrado.' };
  return { ok: true, homeScore: result.homeScore, awayScore: result.awayScore, eloDelta: delta };
}

/** Recent challenges sent and received by a career (for /comunidad). */
export async function recentChallenges(playthroughId: string, limit = 15) {
  const rows = await db
    .select({
      id: ghostChallenges.id,
      state: ghostChallenges.state,
      homeScore: ghostChallenges.homeScore,
      awayScore: ghostChallenges.awayScore,
      eloDelta: ghostChallenges.eloDelta,
      defenderEloDelta: ghostChallenges.defenderEloDelta,
      createdAt: ghostChallenges.createdAt,
      completedAt: ghostChallenges.completedAt,
      challengerPlaythroughId: ghostChallenges.challengerPlaythroughId,
      targetPlaythroughId: ghostChallenges.targetPlaythroughId,
      config: ghostChallenges.config,
    })
    .from(ghostChallenges)
    .where(and(or(eq(ghostChallenges.challengerPlaythroughId, playthroughId), eq(ghostChallenges.targetPlaythroughId, playthroughId)), ne(ghostChallenges.state, 'ready')))
    .orderBy(desc(ghostChallenges.createdAt))
    .limit(limit);
  const ids = [...new Set(rows.flatMap((r) => [r.challengerPlaythroughId, r.targetPlaythroughId]))];
  const refs = ids.length ? await careerQuery().where(inArray(playthroughs.id, ids)) : [];
  const byId = new Map(refs.map((r) => [r.playthroughId, r as CareerRef]));
  return rows.map(({ config, ...r }) => {
    const cfg = config as unknown as ArcadeConfig;
    const sent = r.challengerPlaythroughId === playthroughId;
    const rival = byId.get(sent ? r.targetPlaythroughId : r.challengerPlaythroughId);
    return {
      ...r,
      sent,
      homeName: cfg.home.name,
      awayName: cfg.away.name,
      rivalCode: rival?.code ?? null,
      rivalPublic: Boolean(rival?.code),
      rivalUsername: rival?.username ?? '—',
      // From this career's point of view.
      myEloDelta: sent ? r.eloDelta : r.defenderEloDelta,
    };
  });
}

/** The user's active career (most recently updated), as the root layout picks it. */
export async function activeCareerId(userId: string): Promise<{ id: string; clubId: string } | null> {
  const [pt] = await db
    .select({ id: playthroughs.id, clubId: playthroughs.clubId })
    .from(playthroughs)
    .where(eq(playthroughs.userId, userId))
    .orderBy(desc(playthroughs.updatedAt))
    .limit(1);
  return pt ?? null;
}

/** Public careers by social mass (clubs.fan_base). */
export async function rankingByFanBase(limit = 50): Promise<CareerRef[]> {
  const rows = await careerQuery().where(eq(playthroughs.isPublic, true)).orderBy(desc(clubs.fanBase), desc(playthroughs.eloRating)).limit(limit);
  return rows as CareerRef[];
}

/** Public careers by online fans (club_fans rows). */
export async function rankingByOnlineFans(limit = 50): Promise<Array<CareerRef & { onlineFans: number }>> {
  const n = sql<number>`COUNT(${clubFans.fanUserId})::int`;
  const rows = await db
    .select({ ...CAREER_COLS, onlineFans: n })
    .from(playthroughs)
    .innerJoin(clubs, eq(clubs.id, playthroughs.clubId))
    .innerJoin(users, eq(users.id, playthroughs.userId))
    .leftJoin(clubFans, eq(clubFans.playthroughId, playthroughs.id))
    .where(eq(playthroughs.isPublic, true))
    .groupBy(playthroughs.id, clubs.id, users.id)
    .orderBy(desc(n), desc(playthroughs.eloRating))
    .limit(limit);
  return rows as Array<CareerRef & { onlineFans: number }>;
}

/**
 * Community notifications for the nav badge: challenges received since the
 * last visit to /comunidad, live invitations waiting, and own rooms whose
 * rival already joined (waiting for us to jump in).
 */
export async function communityPending(userId: string, playthroughId: string): Promise<number> {
  const res = await db.execute<{ n: number }>(sql`
    SELECT
      (SELECT COUNT(*) FROM ghost_challenges g, playthroughs p
         WHERE p.id = ${playthroughId} AND g.target_playthrough_id = p.id
           AND g.state IN ('completed', 'forfeit')
           AND g.completed_at > COALESCE(p.community_seen_at, '-infinity'::timestamptz))
    + (SELECT COUNT(*) FROM live_matches WHERE invited_user_id = ${userId} AND state = 'waiting')
    + (SELECT COUNT(*) FROM live_matches WHERE host_user_id = ${userId} AND state = 'ready') AS n`);
  return Number(res.rows[0]?.n ?? 0);
}

/** Mark /comunidad as seen; returns the previous mark (to flag new items). */
export async function markCommunitySeen(playthroughId: string): Promise<Date | null> {
  const [prev] = await db.select({ at: playthroughs.communitySeenAt }).from(playthroughs).where(eq(playthroughs.id, playthroughId)).limit(1);
  await db.update(playthroughs).set({ communitySeenAt: new Date() }).where(eq(playthroughs.id, playthroughId));
  return prev?.at ?? null;
}

/** A career by id (public or not) — cup draws need rivals that may go private later. */
export async function careerRefById(playthroughId: string): Promise<CareerRef | null> {
  const [row] = await careerQuery().where(eq(playthroughs.id, playthroughId)).limit(1);
  return (row as CareerRef | undefined) ?? null;
}

/** Add k€ to a career's money (latest world snapshot, same path as the transfer market). */
export async function creditBalance(playthroughId: string, eurK: number, exec: Pick<typeof db, 'execute'> = db): Promise<void> {
  await exec.execute(sql`UPDATE world_snapshots
    SET world_state = jsonb_set(world_state, '{financial_balance}',
      to_jsonb(COALESCE((world_state->>'financial_balance')::numeric, 0) + ${eurK}))
    WHERE id = (SELECT id FROM world_snapshots WHERE playthrough_id = ${playthroughId}
                ORDER BY week DESC, created_at DESC NULLS LAST LIMIT 1)`);
}

/**
 * Play a ready challenge to the final whistle with the human-proxy bot and
 * submit it (bots' challenges, cup legs nobody played before the deadline).
 */
export async function autoPlayChallenge(challengeId: string, challengerPtId: string, skill: number, seed: number): Promise<SubmitChallengeResult> {
  const row = await loadChallenge(challengeId);
  if (!row) return { ok: false, error: 'Reto no encontrado.' };
  const config = row.config as unknown as ArcadeConfig;
  await startChallenge(challengeId, challengerPtId);
  const bot = arcade.makeArcadeBot('away', skill, seed);
  const state = arcade.createArcadeMatch(config);
  const masks: number[] = [];
  const cap = arcade.maxMatchTicks(config);
  while (state.phase !== 'fulltime' && masks.length < cap) {
    const m = bot(state);
    masks.push(m);
    arcade.stepArcade(state, m);
  }
  return submitChallenge(challengeId, challengerPtId, arcade.encodeInputLog(masks), null);
}
