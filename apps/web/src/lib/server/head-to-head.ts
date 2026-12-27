/**
 * Cara a cara: every finished meeting between two managers — ghost challenges
 * in both directions (incl. Copa Comunidad legs) and live friendlies.
 * Scores are returned from the viewer's perspective.
 */
import { db, ghostChallenges, liveMatches, eq, and, or, desc, inArray, isNotNull } from '@smt/db';

export interface H2HItem {
  kind: 'reto' | 'copa' | 'directo';
  id: string;
  mine: number;
  theirs: number;
  /** Who played away/attacked: in a reto, the challenger. */
  iChallenged: boolean;
  at: Date | null;
}

export function h2hSummary(items: Pick<H2HItem, 'mine' | 'theirs'>[]) {
  let w = 0, d = 0, l = 0;
  for (const i of items) {
    if (i.mine > i.theirs) w++;
    else if (i.mine < i.theirs) l++;
    else d++;
  }
  return { w, d, l };
}

export async function headToHead(me: { playthroughId: string; userId: string }, them: { playthroughId: string; userId: string }, limit = 10) {
  const [challenges, lives] = await Promise.all([
    db
      .select({ id: ghostChallenges.id, challenger: ghostChallenges.challengerPlaythroughId, home: ghostChallenges.homeScore, away: ghostChallenges.awayScore, cupTieId: ghostChallenges.cupTieId, at: ghostChallenges.completedAt })
      .from(ghostChallenges)
      .where(
        and(
          inArray(ghostChallenges.state, ['completed', 'forfeit']),
          isNotNull(ghostChallenges.homeScore),
          or(
            and(eq(ghostChallenges.challengerPlaythroughId, me.playthroughId), eq(ghostChallenges.targetPlaythroughId, them.playthroughId)),
            and(eq(ghostChallenges.challengerPlaythroughId, them.playthroughId), eq(ghostChallenges.targetPlaythroughId, me.playthroughId)),
          ),
        ),
      )
      .orderBy(desc(ghostChallenges.createdAt))
      .limit(50),
    db
      .select({ id: liveMatches.id, host: liveMatches.hostUserId, home: liveMatches.homeScore, away: liveMatches.awayScore, at: liveMatches.completedAt })
      .from(liveMatches)
      .where(
        and(
          inArray(liveMatches.state, ['completed', 'abandoned']),
          isNotNull(liveMatches.homeScore),
          or(
            and(eq(liveMatches.hostUserId, me.userId), eq(liveMatches.guestUserId, them.userId)),
            and(eq(liveMatches.hostUserId, them.userId), eq(liveMatches.guestUserId, me.userId)),
          ),
        ),
      )
      .orderBy(desc(liveMatches.createdAt))
      .limit(50),
  ]);
  // Reto: the challenger plays AWAY at the target's ground.
  const items: H2HItem[] = [
    ...challenges.map((c) => {
      const iChallenged = c.challenger === me.playthroughId;
      return { kind: c.cupTieId ? ('copa' as const) : ('reto' as const), id: c.id, iChallenged, mine: (iChallenged ? c.away : c.home) ?? 0, theirs: (iChallenged ? c.home : c.away) ?? 0, at: c.at };
    }),
    ...lives.map((m) => {
      const iHost = m.host === me.userId;
      return { kind: 'directo' as const, id: m.id, iChallenged: !iHost, mine: (iHost ? m.home : m.away) ?? 0, theirs: (iHost ? m.away : m.home) ?? 0, at: m.at };
    }),
  ].sort((a, b) => (b.at?.getTime() ?? 0) - (a.at?.getTime() ?? 0));
  return { summary: h2hSummary(items), total: items.length, items: items.slice(0, limit) };
}
