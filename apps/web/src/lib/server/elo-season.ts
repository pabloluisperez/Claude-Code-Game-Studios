/**
 * Monthly ELO seasons (ADR-040). Season N spans one UTC calendar month. When
 * it ends: the top public careers are recorded (palmarés), the podium gets a
 * prize, and every career's ELO is softly pulled back toward the base.
 * seasonTick() runs from the bots loop and (non-blocking) on /ranking loads.
 */
import { db, eloSeasons, eloSeasonResults, playthroughs, clubs, users, eq, and, desc, asc, sql } from '@smt/db';
import { creditBalance } from './community';

export const SEASON_TOP_RECORDED = 10;
/** Prize (k€) by final rank: 1st, 2nd, 3rd. */
export const SEASON_PRIZES_K = [50, 30, 20] as const;
export const ELO_BASE = 1000;
/** Fraction of the distance to ELO_BASE kept at the reset (0.5 = halfway back). */
export const SEASON_RESET_KEEP = 0.5;
const LOCK_ID = 4242040;

/** [start, end) of the UTC calendar month containing `d`. */
export function monthBounds(d: Date): { startsAt: Date; endsAt: Date } {
  return {
    startsAt: new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)),
    endsAt: new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)),
  };
}

export function softReset(elo: number): number {
  return Math.round(ELO_BASE + (elo - ELO_BASE) * SEASON_RESET_KEEP);
}

export function prizeFor(rank: number): number {
  return SEASON_PRIZES_K[rank - 1] ?? 0;
}

export type Season = typeof eloSeasons.$inferSelect;

/** The active season; season #1 is created lazily for the current month. */
export async function currentSeason(now = new Date()): Promise<Season> {
  const [active] = await db.select().from(eloSeasons).where(eq(eloSeasons.state, 'active')).orderBy(desc(eloSeasons.number)).limit(1);
  if (active) return active;
  const [last] = await db.select({ number: eloSeasons.number }).from(eloSeasons).orderBy(desc(eloSeasons.number)).limit(1);
  await db.insert(eloSeasons).values({ number: (last?.number ?? 0) + 1, ...monthBounds(now) }).onConflictDoNothing();
  const [created] = await db.select().from(eloSeasons).where(eq(eloSeasons.state, 'active')).orderBy(desc(eloSeasons.number)).limit(1);
  return created!;
}

/**
 * Close the active season if it is over (or `force`): results + prizes + soft
 * reset + next season, all in one transaction under an advisory lock.
 */
export async function seasonTick(now = new Date(), force = false): Promise<{ finished: number | null }> {
  const season = await currentSeason(now);
  if (!force && now < season.endsAt) return { finished: null };
  return db.transaction(async (tx) => {
    const res = await tx.execute<{ locked: boolean }>(sql`SELECT pg_try_advisory_xact_lock(${LOCK_ID}) AS locked`);
    if (!res.rows[0]?.locked) return { finished: null };
    const done = await tx
      .update(eloSeasons)
      .set({ state: 'finished', finishedAt: now, ...(force ? { endsAt: now } : {}) })
      .where(and(eq(eloSeasons.id, season.id), eq(eloSeasons.state, 'active')))
      .returning({ id: eloSeasons.id });
    if (!done.length) return { finished: null };
    const top = await tx
      .select({ id: playthroughs.id, elo: playthroughs.eloRating })
      .from(playthroughs)
      .where(eq(playthroughs.isPublic, true))
      .orderBy(desc(playthroughs.eloRating), asc(playthroughs.createdAt))
      .limit(SEASON_TOP_RECORDED);
    if (top.length) {
      await tx.insert(eloSeasonResults).values(top.map((t, i) => ({ seasonId: season.id, playthroughId: t.id, rank: i + 1, elo: t.elo, prizeK: prizeFor(i + 1) })));
      for (const [i, t] of top.entries()) if (prizeFor(i + 1) > 0) await creditBalance(t.id, prizeFor(i + 1), tx);
    }
    await tx.execute(sql`UPDATE playthroughs SET elo_rating = ROUND(${ELO_BASE} + (elo_rating - ${ELO_BASE}) * ${SEASON_RESET_KEEP}::numeric)`);
    // Next season = the current month (after downtime, skipped months are not replayed);
    // a forced finish restarts now and still ends with the month.
    await tx.insert(eloSeasons).values({ number: season.number + 1, ...monthBounds(now), ...(force ? { startsAt: now } : {}) });
    return { finished: season.number };
  });
}

/** Podiums of finished seasons (newest first), optionally for one career. */
export async function seasonPodiums(opts: { limitSeasons?: number; playthroughId?: string } = {}) {
  const rows = await db
    .select({ number: eloSeasons.number, endsAt: eloSeasons.endsAt, rank: eloSeasonResults.rank, elo: eloSeasonResults.elo, prizeK: eloSeasonResults.prizeK, clubName: clubs.name, username: users.username, code: playthroughs.publicCode })
    .from(eloSeasonResults)
    .innerJoin(eloSeasons, eq(eloSeasons.id, eloSeasonResults.seasonId))
    .innerJoin(playthroughs, eq(playthroughs.id, eloSeasonResults.playthroughId))
    .innerJoin(clubs, eq(clubs.id, playthroughs.clubId))
    .innerJoin(users, eq(users.id, playthroughs.userId))
    .where(opts.playthroughId ? eq(eloSeasonResults.playthroughId, opts.playthroughId) : sql`${eloSeasonResults.rank} <= 3`)
    .orderBy(desc(eloSeasons.number), asc(eloSeasonResults.rank))
    .limit(opts.playthroughId ? 24 : (opts.limitSeasons ?? 6) * 3);
  return rows;
}

export function daysLeft(season: Pick<Season, 'endsAt'>, now = new Date()): number {
  return Math.max(0, Math.ceil((season.endsAt.getTime() - now.getTime()) / 86_400_000));
}
