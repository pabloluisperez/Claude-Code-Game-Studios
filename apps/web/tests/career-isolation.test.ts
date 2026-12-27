/**
 * Career isolation (QA 2026-12): every career owns its own world
 * (leagues → seasons → fixtures/standings + its own ~500 clubs). Advancing,
 * persisting a result or rolling a season over in career A must never touch
 * career B. Also: a fixture persisted twice counts once in the standings.
 * Real DB (needs DATABASE_URL); skipped otherwise.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';

const hasDb = !!process.env['DATABASE_URL'];

describe.skipIf(!hasDb)('career isolation (DB)', () => {
  const userIds: string[] = [];
  const clubIds: string[] = [];
  let a = '';
  let b = '';

  async function fixturesOf(playthroughId: string) {
    const { db, fixtures, inPlaythroughSeasons } = await import('@smt/db');
    return db
      .select({ id: fixtures.id, week: fixtures.week, status: fixtures.status, seasonId: fixtures.seasonId })
      .from(fixtures)
      .where(inPlaythroughSeasons(fixtures.seasonId, playthroughId));
  }
  async function playedSum(playthroughId: string): Promise<number> {
    const { db, standings, sql, inPlaythroughSeasons } = await import('@smt/db');
    const [r] = await db
      .select({ n: sql<number>`COALESCE(SUM(${standings.played}), 0)::int` })
      .from(standings)
      .where(inPlaythroughSeasons(standings.seasonId, playthroughId));
    return Number(r?.n ?? 0);
  }
  async function clubsOf(playthroughId: string) {
    const { db, clubs, asc, inPlaythroughClubs } = await import('@smt/db');
    return db
      .select({ id: clubs.id, tier: clubs.tier, groupIndex: clubs.groupIndex, strength: clubs.strengthRating })
      .from(clubs)
      .where(inPlaythroughClubs(clubs.id, playthroughId))
      .orderBy(asc(clubs.id));
  }

  beforeAll(async () => {
    const { db, users } = await import('@smt/db');
    const { createCareer } = await import('../src/lib/server/career');
    const mk = async () => {
      const tag = randomUUID().slice(0, 8);
      const [u] = await db
        .insert(users)
        .values({ email: `iso-${tag}@test.invalid`, username: `iso${tag}`, passwordHash: '!test' })
        .returning({ id: users.id });
      userIds.push(u!.id);
      return createCareer(u!.id, {
        clubName: `Iso ${tag}`,
        city: `Iso ${tag}`,
        managerName: 'Iso',
        kitPrimaryColor: '#112233',
        kitSecondaryColor: '#ffffff',
      });
    };
    a = await mk();
    b = await mk();
    clubIds.push(...(await clubsOf(a)).map((c) => c.id), ...(await clubsOf(b)).map((c) => c.id));
  }, 120_000);

  afterAll(async () => {
    const { db, users, clubs, inArray } = await import('@smt/db');
    // users → playthroughs → leagues → seasons/fixtures/standings cascade; clubs don't.
    if (userIds.length) await db.delete(users).where(inArray(users.id, userIds));
    if (clubIds.length) await db.delete(clubs).where(inArray(clubs.id, clubIds));
  }, 120_000);

  it('test_career_isolation_advancing_a_does_not_touch_b_fixtures_or_standings', async () => {
    const { runMatchDay } = await import('../src/lib/server/match-day-runner');
    // Arrange
    const bBefore = await fixturesOf(b);
    const week = Math.min(...bBefore.map((f) => f.week));
    const aWeek = (await fixturesOf(a)).filter((f) => f.week === week);

    // Act
    const res = await runMatchDay({ playthroughId: a, week });

    // Assert: only A's fixtures of that week were played (minus the user's own).
    expect(res.played).toBe(aWeek.length - 1);
    const aIds = new Set(aWeek.map((f) => f.id));
    expect(res.results.every((r) => aIds.has(r.fixtureId))).toBe(true);
    const bAfter = await fixturesOf(b);
    expect(bAfter.filter((f) => f.status !== 'scheduled')).toHaveLength(0);
    expect(await playedSum(b)).toBe(0);
    expect(await playedSum(a)).toBe(res.played * 2);
  }, 120_000);

  it('test_career_isolation_persisting_a_fixture_twice_counts_once', async () => {
    const { db, standings, eq, and } = await import('@smt/db');
    const { persistFixtureResult } = await import('../src/lib/server/match-day-runner');
    // Arrange: one of B's scheduled fixtures.
    const fx = (await fixturesOf(b)).find((f) => f.status === 'scheduled')!;
    const { fixtures } = await import('@smt/db');
    const [row] = await db.select().from(fixtures).where(eq(fixtures.id, fx.id));
    const args = {
      fixtureId: fx.id,
      seasonId: row!.seasonId,
      homeClubId: row!.homeClubId,
      awayClubId: row!.awayClubId,
      seed: 'double',
      playthroughId: b,
      week: row!.week,
      isUserDivision: false,
      result: { homeScore: 2, awayScore: 1, winner: 'home' as const, homeStrength: 50, awayStrength: 50, events: [], homeStarterIds: [], awayStarterIds: [] },
      playedAt: new Date(),
    };

    // Act
    const first = await db.transaction((tx) => persistFixtureResult(tx, args));
    const second = await db.transaction((tx) => persistFixtureResult(tx, { ...args, result: { ...args.result, homeScore: 5 } }));

    // Assert
    expect(first).toBe(true);
    expect(second).toBe(false);
    const [home] = await db
      .select({ played: standings.played, points: standings.points, gf: standings.goalsFor })
      .from(standings)
      .where(and(eq(standings.seasonId, row!.seasonId), eq(standings.clubId, row!.homeClubId)));
    expect(home).toEqual({ played: 1, points: 3, gf: 2 });
    const [after] = await db.select({ h: fixtures.homeScore }).from(fixtures).where(eq(fixtures.id, fx.id));
    expect(after!.h).toBe(2);
  }, 60_000);

  it('test_career_isolation_rollover_finishes_all_tiers_and_leaves_b_alone', async () => {
    const { db, seasons, leagues, eq, and, sql } = await import('@smt/db');
    const { checkAndRolloverSeason } = await import('../src/lib/server/season-rollover');
    // Arrange: the user (tier 5) season ends at week 38; tiers 1-3 run to 42/46.
    const bClubsBefore = await clubsOf(b);
    const bFixturesBefore = await fixturesOf(b);
    const [{ userEnd } = { userEnd: 0 }] = await db
      .select({ userEnd: sql<number>`MIN(${seasons.endWeek})::int` })
      .from(seasons)
      .innerJoin(leagues, eq(leagues.id, seasons.leagueId))
      .where(and(eq(leagues.playthroughId, a), eq(seasons.status, 'active')));

    // Fast-forward: A's matches up to the user's last week count as played
    // (realistic state at rollover); weeks 39-46 of the longer tiers remain.
    const { fixtures: fxT, lte, inPlaythroughSeasons } = await import('@smt/db');
    await db
      .update(fxT)
      .set({ status: 'played', homeScore: 0, awayScore: 0 })
      .where(and(inPlaythroughSeasons(fxT.seasonId, a), lte(fxT.week, userEnd), eq(fxT.status, 'scheduled')));
    expect((await fixturesOf(a)).some((f) => f.status === 'scheduled' && f.week > userEnd)).toBe(true);

    // Act
    const r = await checkAndRolloverSeason({ playthroughId: a, currentWeek: userEnd + 1 });

    // Assert: A rolled over with every old-season fixture played (incl. later tiers).
    expect(r.rolledOver).toBe(true);
    const aFx = await fixturesOf(a);
    const newSeasonIds = new Set(
      (
        await db
          .select({ id: seasons.id })
          .from(seasons)
          .innerJoin(leagues, eq(leagues.id, seasons.leagueId))
          .where(and(eq(leagues.playthroughId, a), eq(seasons.status, 'active')))
      ).map((s) => s.id),
    );
    expect(aFx.filter((f) => !newSeasonIds.has(f.seasonId) && f.status === 'scheduled')).toHaveLength(0);
    // New season: 27 divisions, each with only A's own clubs (≤ 22 per group).
    expect(newSeasonIds.size).toBe(27);
    const aClubIds = new Set((await clubsOf(a)).map((c) => c.id));
    const newFx = aFx.filter((f) => newSeasonIds.has(f.seasonId));
    expect(newFx.length).toBeGreaterThan(0);
    const { fixtures, inArray } = await import('@smt/db');
    const newRows = await db
      .select({ h: fixtures.homeClubId, a: fixtures.awayClubId })
      .from(fixtures)
      .where(inArray(fixtures.seasonId, [...newSeasonIds]));
    expect(newRows.every((f) => aClubIds.has(f.h) && aClubIds.has(f.a))).toBe(true);
    // B untouched: clubs (tier/group/strength) and fixtures identical.
    expect(await clubsOf(b)).toEqual(bClubsBefore);
    expect(await fixturesOf(b)).toEqual(bFixturesBefore);
  }, 600_000);

  it('test_career_every_created_club_plays_in_the_league', async () => {
    const { db, clubs, players, eq, sql } = await import('@smt/db');
    // Every club the career created is in its standings (no dead clubs)…
    const owned = await db.select({ id: clubs.id }).from(clubs).where(eq(clubs.playthroughId, a));
    const inLeague = new Set((await clubsOf(a)).map((c) => c.id));
    expect(owned.length).toBeGreaterThan(100);
    expect(owned.filter((c) => !inLeague.has(c.id))).toEqual([]);
    // …and every club with a roster is one of them (the user's group rivals).
    const withRoster = await db
      .select({ clubId: players.clubId, n: sql<number>`count(*)::int` })
      .from(players)
      .where(eq(players.playthroughId, a))
      .groupBy(players.clubId);
    expect(withRoster.length).toBeGreaterThanOrEqual(18); // 18 at creation; rollover adds more
    expect(withRoster.every((r) => inLeague.has(r.clubId) && r.n >= 11)).toBe(true);
  });

  it('test_career_isolation_deleting_a_user_deletes_its_clubs', async () => {
    const { db, users, playthroughs, clubs, eq, inArray, sql } = await import('@smt/db');
    // Arrange
    const bClubs = (await clubsOf(b)).map((c) => c.id);
    const aClubs = (await clubsOf(a)).map((c) => c.id);
    const [owner] = await db.select({ userId: playthroughs.userId }).from(playthroughs).where(eq(playthroughs.id, b));
    expect(bClubs.length).toBeGreaterThan(100);

    // Act — the account deletion / bot purge path: delete the user only.
    await db.delete(users).where(eq(users.id, owner!.userId));

    // Assert — B's whole world is gone, A's untouched.
    const count = async (ids: string[]) =>
      (await db.select({ n: sql<number>`count(*)::int` }).from(clubs).where(inArray(clubs.id, ids)))[0]!.n;
    expect(await count(bClubs)).toBe(0);
    expect(await count(aClubs)).toBe(aClubs.length);
  }, 180_000);
});
