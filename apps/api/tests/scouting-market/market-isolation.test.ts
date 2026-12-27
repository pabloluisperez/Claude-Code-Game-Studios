/**
 * Career isolation for the transfer market: every career (playthrough) owns
 * its own world, so the market and offers must never reach players of
 * another career. Real DB; auto-skips when Postgres is unreachable.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import {
  db,
  users,
  clubs,
  playthroughs,
  worldSnapshots,
  players,
  leagues,
  divisions,
  seasons,
  standings,
  transferOffers,
  eq,
  inArray,
  or,
} from '@smt/db';
import { getMarket, makeOffer, scoutPlayer } from '../../src/modules/scouting-market/service.js';

const dbReachable = await db
  .select({ ok: users.id })
  .from(users)
  .limit(1)
  .then(() => true)
  .catch(() => false);

const describeDB = dbReachable ? describe : describe.skip;

const createdUsers: string[] = [];
const createdClubs: string[] = [];

/** A career: user club + one AI club linked through league/division/season/standings. */
async function createCareer(): Promise<{ playthroughId: string; userClubId: string; aiClubId: string }> {
  const userId = randomUUID();
  await db.insert(users).values({
    id: userId,
    email: `iso-${userId}@test.com`,
    username: `iso-${userId.slice(0, 8)}`,
    passwordHash: 'fake-hash',
  });
  createdUsers.push(userId);
  const [userClub] = await db
    .insert(clubs)
    .values({ managerId: userId, name: `Iso ${userId.slice(0, 6)}`, city: 'Madrid', budget: 99999 })
    .returning({ id: clubs.id });
  const [aiClub] = await db
    .insert(clubs)
    .values({ managerId: null, name: `IsoAI ${userId.slice(0, 6)}`, city: 'Soria', budget: 99999 })
    .returning({ id: clubs.id });
  createdClubs.push(userClub!.id, aiClub!.id);
  const [pt] = await db
    .insert(playthroughs)
    .values({ userId, clubId: userClub!.id, name: 'iso', currentWeek: 10 })
    .returning({ id: playthroughs.id });
  await db.insert(worldSnapshots).values({ playthroughId: pt!.id, week: 1, worldState: { financial_balance: 10000 } });
  const [lg] = await db.insert(leagues).values({ playthroughId: pt!.id, name: 'iso' }).returning({ id: leagues.id });
  const [dv] = await db.insert(divisions).values({ leagueId: lg!.id, tier: 5, name: 'iso' }).returning({ id: divisions.id });
  const [ss] = await db
    .insert(seasons)
    .values({ leagueId: lg!.id, divisionId: dv!.id, seasonNumber: 1, status: 'active', startWeek: 5, endWeek: 38 })
    .returning({ id: seasons.id });
  await db.insert(standings).values([
    { seasonId: ss!.id, divisionId: dv!.id, clubId: userClub!.id },
    { seasonId: ss!.id, divisionId: dv!.id, clubId: aiClub!.id },
  ]);
  return { playthroughId: pt!.id, userClubId: userClub!.id, aiClubId: aiClub!.id };
}

async function createPlayer(clubId: string, playthroughId: string, contractStatus = 'free_agent'): Promise<string> {
  const [p] = await db
    .insert(players)
    .values({
      clubId,
      playthroughId,
      firstName: 'Iso',
      lastName: 'Player',
      birthWeek: 0,
      position: 'MID',
      skill: 50,
      salaryEurK: 5,
      contractStartWeek: 1,
      contractEndWeek: 100,
      contractStatus,
      wageExpectationEurKWeek: 10,
      weeksUnsigned: 0,
    })
    .returning({ id: players.id });
  return p!.id;
}

describeDB('scouting market — career isolation', () => {
  afterAll(async () => {
    if (createdClubs.length) {
      await db
        .delete(transferOffers)
        .where(or(inArray(transferOffers.buyerClubId, createdClubs), inArray(transferOffers.sellerClubId, createdClubs)));
    }
    // playthroughs (→ leagues → seasons/standings, players, snapshots) cascade from users.
    if (createdUsers.length) await db.delete(users).where(inArray(users.id, createdUsers));
    if (createdClubs.length) await db.delete(clubs).where(inArray(clubs.id, createdClubs));
  });

  it('test_market_isolation_lists_only_players_of_the_same_career', async () => {
    const a = await createCareer();
    const b = await createCareer();
    const aPlayer = await createPlayer(a.aiClubId, a.playthroughId, 'in_contract');
    const bPlayer = await createPlayer(b.aiClubId, b.playthroughId, 'in_contract');
    // getMarket caps at 50 rows; the scoped query only sees career A's own player.
    const pool = await getMarket(a.userClubId, { limit: 50 });
    const ids = pool.map((p) => p.id);
    expect(ids).toContain(aPlayer);
    expect(ids).not.toContain(bPlayer);
  });

  it('test_market_isolation_offer_and_scout_on_other_career_player_are_not_found', async () => {
    const a = await createCareer();
    const b = await createCareer();
    const bFreeAgent = await createPlayer(b.aiClubId, b.playthroughId);
    const offer = await makeOffer({ clubId: a.userClubId, playerId: bFreeAgent, feeEurK: 0, wageOfferEurKWeek: 20, contractWeeks: 52 });
    expect(offer).toEqual({ ok: false, error: 'PLAYER_NOT_FOUND' });
    const scout = await scoutPlayer({ clubId: a.userClubId, playerId: bFreeAgent, actionType: 'scout' });
    expect(scout).toEqual({ ok: false, error: 'PLAYER_NOT_FOUND' });
    // An AI club of career A can't poach career B either (membership via standings).
    const aiOffer = await makeOffer({ clubId: a.aiClubId, playerId: bFreeAgent, feeEurK: 0, wageOfferEurKWeek: 20, contractWeeks: 52 });
    expect(aiOffer).toEqual({ ok: false, error: 'PLAYER_NOT_FOUND' });
  });

  it('test_market_isolation_same_career_offers_still_work_for_user_and_ai_clubs', async () => {
    const a = await createCareer();
    const fa1 = await createPlayer(a.aiClubId, a.playthroughId);
    const fa2 = await createPlayer(a.userClubId, a.playthroughId);
    const userOffer = await makeOffer({ clubId: a.userClubId, playerId: fa1, feeEurK: 0, wageOfferEurKWeek: 20, contractWeeks: 52 });
    expect(userOffer.ok).toBe(true);
    const aiOffer = await makeOffer({ clubId: a.aiClubId, playerId: fa2, feeEurK: 0, wageOfferEurKWeek: 20, contractWeeks: 52 });
    expect(aiOffer.ok).toBe(true);
  });

  it('test_market_isolation_expiring_uses_server_week_not_client', async () => {
    const a = await createCareer(); // currentWeek = 10
    const seller = a.aiClubId;
    const [p] = await db
      .insert(players)
      .values({
        clubId: seller,
        playthroughId: a.playthroughId,
        firstName: 'Exp',
        lastName: 'Iring',
        birthWeek: 0,
        position: 'MID',
        skill: 50,
        salaryEurK: 5,
        contractStartWeek: 1,
        contractEndWeek: 14, // ≤ 8 weeks from server week 10 → expiring → no fee
        contractStatus: 'in_contract',
        wageExpectationEurKWeek: 10,
        weeksUnsigned: 0,
      })
      .returning({ id: players.id });
    const r = await makeOffer({ clubId: a.userClubId, playerId: p!.id, feeEurK: 0, wageOfferEurKWeek: 20, contractWeeks: 52 });
    expect(r.ok && r.value.kind).toBe('accepted');
    const [row] = await db.select({ fee: transferOffers.feeEurK }).from(transferOffers).where(eq(transferOffers.playerId, p!.id));
    expect(row?.fee).toBe(0);
  });
});
