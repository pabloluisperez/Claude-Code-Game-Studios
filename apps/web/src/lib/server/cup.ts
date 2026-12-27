/**
 * Copa Comunidad (ADR-038) — async knockout cup between public careers.
 *
 * 8 entrants (seeded by ELO). Each tie has two legs, both ghost challenges
 * (community.ts) tagged with the tie: A plays away at B's ground, B away at
 * A's. A round has a deadline; legs still unplayed when it passes are played
 * by the assistant (human-proxy bot) so nobody waits for anybody. Aggregate
 * score, then a seeded penalty shoot-out. Cup legs don't change ELO or count
 * against the daily challenge limit. The champion gets a trophy + a prize.
 */
import { notifyCareer } from './push';
import { db, cups, cupEntries, cupTies, ghostChallenges, playthroughs, users, clubs, eq, and, desc, asc, inArray, isNull, sql } from '@smt/db';
import { arcade } from '@smt/shared';
import { careerRefById, createChallenge, loadChallenge, autoPlayChallenge, forfeitStale, creditBalance } from './community';

export const CUP_SIZE = 8;
export const CUP_ROUND_HOURS = 48;
/** An open cup with at least CUP_MIN_START entrants starts after this long. */
export const CUP_OPEN_MAX_HOURS = 24;
export const CUP_MIN_START = 4;
export const CUP_PRIZE_EUR_K = 20;
/** Skill of the assistant that plays your leg if the deadline passes. */
export const CUP_ASSISTANT_SKILL = 0.45;

// ── Pure helpers (unit tested) ─────────────────────────────────────────────

/** Standard seeded bracket: n=8 → [[1,8],[4,5],[2,7],[3,6]] (1 and 2 only meet in the final). */
export function bracketPairs(n: number): [number, number][] {
  let order = [1];
  while (order.length < n) {
    const m = order.length * 2 + 1;
    order = order.flatMap((s) => [s, m - s]);
  }
  const out: [number, number][] = [];
  for (let i = 0; i < order.length; i += 2) out.push([order[i]!, order[i + 1]!]);
  return out;
}

/** Largest power of two ≤ n (bracket size when a cup starts not full). */
export function bracketSize(n: number): number {
  let p = 1;
  while (p * 2 <= n) p *= 2;
  return p;
}

export interface LegScore {
  homeScore: number;
  awayScore: number;
}

/**
 * Tie result. legA: A played away (A's goals = awayScore); legB: B played
 * away (A's goals = homeScore). Level on aggregate → seeded penalties.
 */
export function tieOutcome(tieId: string, legA: LegScore, legB: LegScore): { aGoals: number; bGoals: number; winner: 'a' | 'b'; penalties: string | null } {
  const aGoals = legA.awayScore + legB.homeScore;
  const bGoals = legA.homeScore + legB.awayScore;
  if (aGoals !== bGoals) return { aGoals, bGoals, winner: aGoals > bGoals ? 'a' : 'b', penalties: null };
  let r = arcade.hashSeed(`pens:${tieId}`);
  const rnd = () => ((r = (r * 1664525 + 1013904223) >>> 0) / 4294967296);
  let pa = 0;
  let pb = 0;
  for (let k = 0; k < 5; k++) {
    if (rnd() < 0.75) pa++;
    if (rnd() < 0.75) pb++;
  }
  while (pa === pb) {
    if (rnd() < 0.75) pa++;
    if (rnd() < 0.75) pb++;
  }
  return { aGoals, bGoals, winner: pa > pb ? 'a' : 'b', penalties: `${pa}-${pb}` };
}

// ── Lifecycle ──────────────────────────────────────────────────────────────

type CupRow = typeof cups.$inferSelect;
type TieRow = typeof cupTies.$inferSelect;

/** The cup in play (open or running), creating a new open one if none. */
export async function currentCup(): Promise<CupRow> {
  const [live] = await db.select().from(cups).where(inArray(cups.state, ['open', 'running'])).orderBy(desc(cups.createdAt)).limit(1);
  if (live) return live;
  const [last] = await db.select({ n: cups.number }).from(cups).orderBy(desc(cups.number)).limit(1);
  const [row] = await db.insert(cups).values({ number: (last?.n ?? 0) + 1, size: CUP_SIZE }).returning();
  return row!;
}

export type JoinCupResult = { ok: true; started: boolean } | { ok: false; error: string };

export async function joinCup(playthroughId: string): Promise<JoinCupResult> {
  const cup = await currentCup();
  if (cup.state !== 'open') return { ok: false, error: 'La copa ya ha empezado. Apúntate a la siguiente.' };
  const [pt] = await db.select({ isPublic: playthroughs.isPublic, week: playthroughs.currentWeek }).from(playthroughs).where(eq(playthroughs.id, playthroughId)).limit(1);
  if (!pt?.isPublic) return { ok: false, error: 'Haz pública tu carrera para jugar la copa.' };
  if (pt.week < 1) return { ok: false, error: 'Juega al menos una semana de tu carrera antes de apuntarte.' };
  await db.insert(cupEntries).values({ cupId: cup.id, playthroughId }).onConflictDoNothing();
  const [n] = await db.select({ n: sql<number>`COUNT(*)::int` }).from(cupEntries).where(eq(cupEntries.cupId, cup.id));
  if ((n?.n ?? 0) >= cup.size) {
    await startCup(cup.id, new Date());
    return { ok: true, started: true };
  }
  return { ok: true, started: false };
}

export async function leaveCup(playthroughId: string): Promise<void> {
  const cup = await currentCup();
  if (cup.state === 'open') await db.delete(cupEntries).where(and(eq(cupEntries.cupId, cup.id), eq(cupEntries.playthroughId, playthroughId)));
}

/** Seed by ELO, build round 1 and open its deadline. */
export async function startCup(cupId: string, now: Date): Promise<void> {
  const entries = await db
    .select({ pt: cupEntries.playthroughId, elo: playthroughs.eloRating, joinedAt: cupEntries.joinedAt })
    .from(cupEntries)
    .innerJoin(playthroughs, eq(playthroughs.id, cupEntries.playthroughId))
    .where(eq(cupEntries.cupId, cupId))
    .orderBy(asc(cupEntries.joinedAt));
  const size = bracketSize(Math.min(entries.length, CUP_SIZE));
  if (size < 2) return;
  // First come first served if over-subscribed, then seed by ELO.
  const field = entries.slice(0, size).sort((a, b) => b.elo - a.elo);
  const claimed = await db
    .update(cups)
    .set({ state: 'running', round: 1, size, startedAt: now, roundDeadline: new Date(now.getTime() + CUP_ROUND_HOURS * 3_600_000) })
    .where(and(eq(cups.id, cupId), eq(cups.state, 'open')))
    .returning({ id: cups.id });
  if (claimed.length === 0) return; // someone else started it
  // Late joiners beyond the bracket are dropped from this edition.
  const dropped = entries.slice(size).map((e) => e.pt);
  if (dropped.length) await db.delete(cupEntries).where(and(eq(cupEntries.cupId, cupId), inArray(cupEntries.playthroughId, dropped)));
  for (let i = 0; i < field.length; i++) {
    await db.update(cupEntries).set({ seed: i + 1 }).where(and(eq(cupEntries.cupId, cupId), eq(cupEntries.playthroughId, field[i]!.pt)));
  }
  await db.insert(cupTies).values(
    bracketPairs(size).map(([sa, sb], slot) => ({ cupId, round: 1, slot, aPlaythroughId: field[sa - 1]!.pt, bPlaythroughId: field[sb - 1]!.pt })),
  );  notifyTies(field.map((e) => e.pt), 1);
}

/** Push: the tie in `round` is now playable (fire-and-forget; bots never subscribe). */
function notifyTies(pts: (string | null)[], round: number): void {
  for (const pt of pts) {
    if (pt) notifyCareer(pt, { title: 'Copa Comunidad', body: `Tu eliminatoria de la ronda ${round} ya se puede jugar (${CUP_ROUND_HOURS} h).`, url: '/comunidad/copa' });
  }
}

/**
 * Create (or reuse) the leg this career has to play in a tie, as a ghost
 * challenge tagged with the tie. Returns the challenge id to play.
 */
export async function legFor(tieId: string, playthroughId: string): Promise<{ ok: true; challengeId: string } | { ok: false; error: string }> {
  const [tie] = await db.select().from(cupTies).where(eq(cupTies.id, tieId)).limit(1);
  if (!tie || tie.winnerPlaythroughId) return { ok: false, error: 'Eliminatoria cerrada.' };
  const isA = tie.aPlaythroughId === playthroughId;
  if (!isA && tie.bPlaythroughId !== playthroughId) return { ok: false, error: 'No juegas esta eliminatoria.' };
  const existing = isA ? tie.legAId : tie.legBId;
  if (existing) {
    const row = await loadChallenge(existing);
    if (row && row.state === 'ready') return { ok: true, challengeId: existing };
    return { ok: false, error: 'Ya has jugado tu partido de esta eliminatoria.' };
  }
  const rival = await careerRefById((isA ? tie.bPlaythroughId : tie.aPlaythroughId)!);
  if (!rival) return { ok: false, error: 'Rival no encontrado.' };
  const [cup] = await db.select({ len: cups.lengthMinutes }).from(cups).where(eq(cups.id, tie.cupId)).limit(1);
  const created = await createChallenge(playthroughId, rival, cup?.len ?? 4, { cupTieId: tieId });
  if (!created.ok) return created;
  await db.update(cupTies).set(isA ? { legAId: created.id } : { legBId: created.id }).where(eq(cupTies.id, tieId));
  return { ok: true, challengeId: created.id };
}

/** Both legs settled → decide the tie; a finished round opens the next one (or ends the cup). */
export async function resolveTie(tieId: string): Promise<void> {
  const [tie] = await db.select().from(cupTies).where(eq(cupTies.id, tieId)).limit(1);
  if (!tie || tie.winnerPlaythroughId || !tie.legAId || !tie.legBId) return;
  const [a, b] = await Promise.all([loadChallenge(tie.legAId), loadChallenge(tie.legBId)]);
  const done = (r: typeof a) => !!r && (r.state === 'completed' || r.state === 'forfeit') && r.homeScore != null && r.awayScore != null;
  if (!done(a) || !done(b)) return;
  const o = tieOutcome(tie.id, { homeScore: a!.homeScore!, awayScore: a!.awayScore! }, { homeScore: b!.homeScore!, awayScore: b!.awayScore! });
  const winner = o.winner === 'a' ? tie.aPlaythroughId : tie.bPlaythroughId;
  const upd = await db
    .update(cupTies)
    .set({ aGoals: o.aGoals, bGoals: o.bGoals, penalties: o.penalties, winnerPlaythroughId: winner })
    .where(and(eq(cupTies.id, tie.id), isNull(cupTies.winnerPlaythroughId)))
    .returning({ id: cupTies.id });
  if (upd.length) await advanceRound(tie.cupId, tie.round);
}

async function advanceRound(cupId: string, round: number): Promise<void> {
  const ties = await db.select().from(cupTies).where(and(eq(cupTies.cupId, cupId), eq(cupTies.round, round))).orderBy(asc(cupTies.slot));
  if (ties.some((t) => !t.winnerPlaythroughId)) return;
  if (ties.length === 1) {
    const champ = ties[0]!.winnerPlaythroughId!;
    const fin = await db
      .update(cups)
      .set({ state: 'finished', winnerPlaythroughId: champ, finishedAt: new Date(), roundDeadline: null })
      .where(and(eq(cups.id, cupId), eq(cups.state, 'running')))
      .returning({ id: cups.id });
    if (fin.length) await creditBalance(champ, CUP_PRIZE_EUR_K);
    return;
  }
  const claimed = await db
    .update(cups)
    .set({ round: round + 1, roundDeadline: new Date(Date.now() + CUP_ROUND_HOURS * 3_600_000) })
    .where(and(eq(cups.id, cupId), eq(cups.round, round)))
    .returning({ id: cups.id });
  if (!claimed.length) return;
  const next: (typeof cupTies.$inferInsert)[] = [];
  for (let i = 0; i < ties.length; i += 2) {
    next.push({ cupId, round: round + 1, slot: i / 2, aPlaythroughId: ties[i]!.winnerPlaythroughId, bPlaythroughId: ties[i + 1]!.winnerPlaythroughId });
  }
  await db.insert(cupTies).values(next);
  notifyTies(ties.map((t) => t.winnerPlaythroughId), round + 1);
}

/**
 * Periodic upkeep (bots loop + cup page loads): keep an open cup, start it
 * when full or after CUP_OPEN_MAX_HOURS with enough entrants, and when a
 * round's deadline passes have the assistant play every missing leg.
 * Serialised with a Postgres advisory lock (concurrent page loads).
 */
export async function cupTick(now = new Date()): Promise<void> {
  await db.transaction(async (tx) => {
    const res = await tx.execute<{ locked: boolean }>(sql`SELECT pg_try_advisory_xact_lock(4242038) AS locked`);
    if (!res.rows[0]?.locked) return;
    const cup = await currentCup();
    if (cup.state === 'open') {
      const [n] = await db.select({ n: sql<number>`COUNT(*)::int` }).from(cupEntries).where(eq(cupEntries.cupId, cup.id));
      const count = n?.n ?? 0;
      const old = now.getTime() - cup.createdAt.getTime() > CUP_OPEN_MAX_HOURS * 3_600_000;
      if (count >= cup.size || (old && count >= CUP_MIN_START)) await startCup(cup.id, now);
      return;
    }
    if (cup.state !== 'running' || !cup.roundDeadline || now < cup.roundDeadline) return;
    const ties = await db.select().from(cupTies).where(and(eq(cupTies.cupId, cup.id), eq(cupTies.round, cup.round), isNull(cupTies.winnerPlaythroughId)));
    for (const t of ties) await assistTie(t);
  });
}

/** Deadline passed: play whatever leg is missing with the assistant, then resolve. */
async function assistTie(t: TieRow): Promise<void> {
  for (const [side, pt, legId] of [['a', t.aPlaythroughId, t.legAId], ['b', t.bPlaythroughId, t.legBId]] as const) {
    if (!pt) continue;
    let id = legId;
    if (id) {
      const row = await loadChallenge(id);
      if (row?.state === 'started') await forfeitStale(pt); // abandoned mid-match long ago → 3-0
      if (row && row.state !== 'ready') continue;
    } else {
      const leg = await legFor(t.id, pt);
      if (!leg.ok) continue;
      id = leg.challengeId;
    }
    await autoPlayChallenge(id!, pt, CUP_ASSISTANT_SKILL, arcade.hashSeed(`${t.id}:${side}`));
  }
  await resolveTie(t.id);
}

// ── Read model for the cup page ────────────────────────────────────────────

export async function cupView(cupId: string, myPlaythroughId: string | null) {
  const [cup] = await db.select().from(cups).where(eq(cups.id, cupId)).limit(1);
  if (!cup) return null;
  const entries = await db
    .select({ pt: cupEntries.playthroughId, seed: cupEntries.seed, clubName: clubs.name, kitPrimary: clubs.kitPrimaryColor, kitSecondary: clubs.kitSecondaryColor, username: users.username, code: playthroughs.publicCode, elo: playthroughs.eloRating })
    .from(cupEntries)
    .innerJoin(playthroughs, eq(playthroughs.id, cupEntries.playthroughId))
    .innerJoin(clubs, eq(clubs.id, playthroughs.clubId))
    .innerJoin(users, eq(users.id, playthroughs.userId))
    .where(eq(cupEntries.cupId, cupId))
    .orderBy(asc(cupEntries.seed), asc(cupEntries.joinedAt));
  const byPt = new Map(entries.map((e) => [e.pt, e]));
  const ties = await db.select().from(cupTies).where(eq(cupTies.cupId, cupId)).orderBy(asc(cupTies.round), asc(cupTies.slot));
  const legIds = ties.flatMap((t) => [t.legAId, t.legBId]).filter((x): x is string => !!x);
  const legs = legIds.length
    ? await db.select({ id: ghostChallenges.id, state: ghostChallenges.state, homeScore: ghostChallenges.homeScore, awayScore: ghostChallenges.awayScore }).from(ghostChallenges).where(inArray(ghostChallenges.id, legIds))
    : [];
  const legById = new Map(legs.map((l) => [l.id, l]));
  const legInfo = (id: string | null) => {
    const l = id ? legById.get(id) : undefined;
    return l ? { id: l.id, state: l.state, homeScore: l.homeScore, awayScore: l.awayScore } : null;
  };
  const rounds = Math.round(Math.log2(cup.size));
  return {
    cup: { id: cup.id, number: cup.number, state: cup.state, round: cup.round, rounds, size: cup.size, roundDeadline: cup.roundDeadline?.toISOString() ?? null, winner: cup.winnerPlaythroughId ? byPt.get(cup.winnerPlaythroughId) ?? null : null },
    entries,
    joined: !!myPlaythroughId && byPt.has(myPlaythroughId),
    ties: ties.map((t) => ({
      id: t.id,
      round: t.round,
      slot: t.slot,
      a: t.aPlaythroughId ? byPt.get(t.aPlaythroughId) ?? null : null,
      b: t.bPlaythroughId ? byPt.get(t.bPlaythroughId) ?? null : null,
      legA: legInfo(t.legAId),
      legB: legInfo(t.legBId),
      aGoals: t.aGoals,
      bGoals: t.bGoals,
      penalties: t.penalties,
      winner: t.winnerPlaythroughId,
      mine: !!myPlaythroughId && (t.aPlaythroughId === myPlaythroughId || t.bPlaythroughId === myPlaythroughId),
      myLeg: myPlaythroughId === t.aPlaythroughId ? legInfo(t.legAId) : myPlaythroughId === t.bPlaythroughId ? legInfo(t.legBId) : null,
    })),
  };
}

export async function pastChampions(limit = 5) {
  return db
    .select({ number: cups.number, clubName: clubs.name, username: users.username, code: playthroughs.publicCode, finishedAt: cups.finishedAt })
    .from(cups)
    .innerJoin(playthroughs, eq(playthroughs.id, cups.winnerPlaythroughId))
    .innerJoin(clubs, eq(clubs.id, playthroughs.clubId))
    .innerJoin(users, eq(users.id, playthroughs.userId))
    .where(eq(cups.state, 'finished'))
    .orderBy(desc(cups.number))
    .limit(limit);
}
