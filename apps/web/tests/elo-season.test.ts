/**
 * Monthly ELO seasons (ADR-040), quick match and head-to-head.
 * Pure: month bounds, soft reset, prizes, H2H summary.
 * DB (needs DATABASE_URL, uses existing bot careers): quick match pairs two
 * managers (also when both press at once); a forced season finish records the
 * podium, pays the winner and softly resets ELO.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { monthBounds, softReset, prizeFor, daysLeft } from '../src/lib/server/elo-season';
import { h2hSummary } from '../src/lib/server/head-to-head';

describe('elo season rules', () => {
  it('test_season_month_bounds_are_utc_calendar_month', () => {
    const b = monthBounds(new Date('2026-12-27T23:30:00Z'));
    expect(b.startsAt.toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(b.endsAt.toISOString()).toBe('2027-01-01T00:00:00.000Z');
    expect(daysLeft(b, new Date('2026-12-31T12:00:00Z'))).toBe(1);
    expect(daysLeft(b, new Date('2026-12-27T23:30:00Z'))).toBe(5);
  });
  it('test_season_soft_reset_halves_distance_to_base', () => {
    expect([1200, 1000, 800, 1001].map(softReset)).toEqual([1100, 1000, 900, 1001]);
  });
  it('test_season_prizes_only_for_podium', () => {
    expect([1, 2, 3, 4, 10].map(prizeFor)).toEqual([50, 30, 20, 0, 0]);
  });
  it('test_h2h_summary_counts_from_viewer_perspective', () => {
    expect(h2hSummary([{ mine: 2, theirs: 1 }, { mine: 0, theirs: 0 }, { mine: 1, theirs: 3 }, { mine: 4, theirs: 0 }])).toEqual({ w: 2, d: 1, l: 1 });
  });
});

const hasDb = !!process.env['DATABASE_URL'];

describe.skipIf(!hasDb)('quick match + season (DB)', () => {
  const rooms: string[] = [];
  afterAll(async () => {
    const { db, liveMatches, inArray } = await import('@smt/db');
    if (rooms.length) await db.delete(liveMatches).where(inArray(liveMatches.id, rooms));
  });

  async function botCareers(n: number) {
    const { db, users, playthroughs, eq, desc } = await import('@smt/db');
    const rows = await db.select({ userId: users.id, pt: playthroughs.id }).from(users).innerJoin(playthroughs, eq(playthroughs.userId, users.id)).where(eq(users.isBot, true)).orderBy(desc(playthroughs.updatedAt)).limit(n);
    if (rows.length < n) throw new Error('seed bots first: pnpm -F @smt/web bots seed');
    return rows;
  }

  it('test_quick_match_second_manager_joins_first_room', async () => {
    const { quickMatch, loadLiveMatch } = await import('../src/lib/server/live-match');
    const [a, b] = await botCareers(2);
    const ra = await quickMatch(a!.userId, a!.pt);
    const rb = await quickMatch(b!.userId, b!.pt);
    expect(ra.ok && rb.ok).toBe(true);
    if (!ra.ok || !rb.ok) return;
    rooms.push(ra.id, rb.id);
    expect(rb.id).toBe(ra.id);
    expect((await loadLiveMatch(ra.id))?.state).toBe('ready');
  });

  it('test_quick_match_simultaneous_presses_converge_on_one_room', async () => {
    const { quickMatch, loadLiveMatch } = await import('../src/lib/server/live-match');
    const [, , c, d] = await botCareers(4);
    const [rc, rd] = await Promise.all([quickMatch(c!.userId, c!.pt), quickMatch(d!.userId, d!.pt)]);
    expect(rc.ok && rd.ok).toBe(true);
    if (!rc.ok || !rd.ok) return;
    rooms.push(rc.id, rd.id);
    expect(rc.id).toBe(rd.id);
    expect((await loadLiveMatch(rc.id))?.state).toBe('ready');
  });

  it('test_season_forced_finish_records_podium_pays_and_soft_resets', async () => {
    const { db, playthroughs, worldSnapshots, eloSeasons, eloSeasonResults, eq, and, desc } = await import('@smt/db');
    const { currentSeason, seasonTick, softReset } = await import('../src/lib/server/elo-season');
    const balance = async (pt: string) => {
      const [ws] = await db.select({ s: worldSnapshots.worldState }).from(worldSnapshots).where(eq(worldSnapshots.playthroughId, pt)).orderBy(desc(worldSnapshots.week)).limit(1);
      return Number((ws?.s as { financial_balance?: number } | undefined)?.financial_balance ?? 0);
    };
    const before = await currentSeason();
    const [top] = await db.select({ id: playthroughs.id, elo: playthroughs.eloRating }).from(playthroughs).where(eq(playthroughs.isPublic, true)).orderBy(desc(playthroughs.eloRating), playthroughs.createdAt).limit(1);
    const bal0 = top ? await balance(top.id) : 0;

    const r = await seasonTick(new Date(), true);

    expect(r.finished).toBe(before.number);
    const next = await currentSeason();
    expect(next.number).toBe(before.number + 1);
    expect((await db.select().from(eloSeasons).where(eq(eloSeasons.id, before.id)))[0]?.state).toBe('finished');
    if (top) {
      const [res] = await db.select().from(eloSeasonResults).where(and(eq(eloSeasonResults.seasonId, before.id), eq(eloSeasonResults.rank, 1)));
      expect(res).toMatchObject({ playthroughId: top.id, elo: top.elo, prizeK: 50 });
      const [after] = await db.select({ elo: playthroughs.eloRating }).from(playthroughs).where(eq(playthroughs.id, top.id));
      expect(after?.elo).toBe(softReset(top.elo));
      expect(await balance(top.id)).toBeCloseTo(bal0 + 50);
    }
  });
});
