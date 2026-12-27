/**
 * Copa Comunidad (ADR-038).
 * Pure: seeded bracket, bracket size, aggregate + penalties.
 * DB (needs DATABASE_URL): a 4-club cup played to the end — semis played by
 * the clubs, the final resolved by the deadline assistant — champion + prize.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { bracketPairs, bracketSize, tieOutcome } from '../src/lib/server/cup';

describe('cup rules', () => {
  it('test_cup_bracket_keeps_top_seeds_apart', () => {
    expect(bracketPairs(8)).toEqual([[1, 8], [4, 5], [2, 7], [3, 6]]);
    expect(bracketPairs(4)).toEqual([[1, 4], [2, 3]]);
    expect(bracketPairs(2)).toEqual([[1, 2]]);
  });
  it('test_cup_bracket_size_is_largest_power_of_two', () => {
    expect([2, 3, 4, 5, 7, 8, 9].map(bracketSize)).toEqual([2, 2, 4, 4, 4, 8, 8]);
  });
  it('test_cup_aggregate_counts_each_side_goals_in_both_legs', () => {
    // A away at B: 1-2 (A scored 2). B away at A: 0-1 (A scored 0 at home, B 1).
    const o = tieOutcome('t1', { homeScore: 1, awayScore: 2 }, { homeScore: 0, awayScore: 1 });
    expect(o).toMatchObject({ aGoals: 2, bGoals: 2 });
    expect(o.penalties).toMatch(/^\d+-\d+$/);
    const [pa, pb] = o.penalties!.split('-').map(Number);
    expect(pa).not.toBe(pb);
    expect(o.winner).toBe(pa! > pb! ? 'a' : 'b');
    expect(tieOutcome('t1', { homeScore: 1, awayScore: 2 }, { homeScore: 0, awayScore: 1 })).toEqual(o); // deterministic
    expect(tieOutcome('t2', { homeScore: 0, awayScore: 3 }, { homeScore: 1, awayScore: 1 })).toMatchObject({ aGoals: 4, bGoals: 1, winner: 'a', penalties: null });
  });
});

const hasDb = !!process.env['DATABASE_URL'];

describe.skipIf(!hasDb)('cup lifecycle (DB)', () => {
  const botIds: string[] = [];
  let cupId = '';

  afterAll(async () => {
    const { db, users, cups, inArray, eq } = await import('@smt/db');
    if (cupId) await db.delete(cups).where(eq(cups.id, cupId));
    if (botIds.length) await db.delete(users).where(inArray(users.id, botIds));
  }, 120_000); // cascades 4 whole worlds

  it('test_cup_four_clubs_played_to_a_champion_with_prize', async () => {
    const { db, cups, cupTies, playthroughs, worldSnapshots, eq, and, inArray, desc } = await import('@smt/db');
    const { seedBots } = await import('../src/lib/server/bots');
    const { startCup, legFor, cupTick, cupView } = await import('../src/lib/server/cup');
    const { autoPlayChallenge } = await import('../src/lib/server/community');

    botIds.push(...(await seedBots({ count: 4, maxWeeks: 1, challenges: 0, seed: Date.now() & 0xffff })));
    const pts = await db.select({ id: playthroughs.id }).from(playthroughs).where(inArray(playthroughs.userId, botIds));
    expect(pts).toHaveLength(4);

    // Our cup must be the current one: close any other open/running cup in the test DB.
    await db.update(cups).set({ state: 'finished' }).where(inArray(cups.state, ['open', 'running']));
    const [cup] = await db.insert(cups).values({ number: 9000 + (Date.now() % 999), size: 4 }).returning();
    cupId = cup!.id;
    const { cupEntries } = await import('@smt/db');
    await db.insert(cupEntries).values(pts.map((p) => ({ cupId, playthroughId: p.id })));
    await startCup(cupId, new Date());

    // Semis: every club plays its own leg.
    const semis = await db.select().from(cupTies).where(and(eq(cupTies.cupId, cupId), eq(cupTies.round, 1)));
    expect(semis).toHaveLength(2);
    for (const t of semis) {
      for (const pt of [t.aPlaythroughId!, t.bPlaythroughId!]) {
        const leg = await legFor(t.id, pt);
        expect(leg.ok).toBe(true);
        if (leg.ok) expect((await autoPlayChallenge(leg.challengeId, pt, 0.6, 7)).ok).toBe(true);
      }
    }
    const [afterSemis] = await db.select().from(cups).where(eq(cups.id, cupId));
    expect(afterSemis!.round).toBe(2);

    // Final: nobody plays → deadline passes → the assistant plays both legs.
    const champBalanceBefore = new Map<string, number>();
    for (const p of pts) {
      const [ws] = await db.select({ s: worldSnapshots.worldState }).from(worldSnapshots).where(eq(worldSnapshots.playthroughId, p.id)).orderBy(desc(worldSnapshots.week)).limit(1);
      champBalanceBefore.set(p.id, Number((ws?.s as Record<string, number>)['financial_balance'] ?? 0));
    }
    await db.update(cups).set({ roundDeadline: new Date(Date.now() - 1000) }).where(eq(cups.id, cupId));
    await cupTick(new Date());

    const [done] = await db.select().from(cups).where(eq(cups.id, cupId));
    expect(done!.state).toBe('finished');
    expect(done!.winnerPlaythroughId).toBeTruthy();
    const view = await cupView(cupId, null);
    const final = view!.ties.find((t) => t.round === 2)!;
    expect(final.winner).toBe(done!.winnerPlaythroughId);
    expect(final.legA?.state).toBe('completed');
    expect(final.legB?.state).toBe('completed');
    const [ws] = await db.select({ s: worldSnapshots.worldState }).from(worldSnapshots).where(eq(worldSnapshots.playthroughId, done!.winnerPlaythroughId!)).orderBy(desc(worldSnapshots.week)).limit(1);
    expect(Number((ws?.s as Record<string, number>)['financial_balance'])).toBeCloseTo(champBalanceBefore.get(done!.winnerPlaythroughId!)! + 20, 5);
  }, 240_000);
});
