/** Landing — public stats + top of the challenge ranking (ADR-035). */
import type { PageServerLoad } from './$types';
import { db, playthroughs, ghostChallenges, eq, sql } from '@smt/db';
import { ranking } from '$lib/server/community';

export const load: PageServerLoad = async () => {
  try {
    const [top, [careers], [publicCareers], [played]] = await Promise.all([
      ranking(5),
      db.select({ n: sql<number>`COUNT(*)::int` }).from(playthroughs),
      db.select({ n: sql<number>`COUNT(*)::int` }).from(playthroughs).where(eq(playthroughs.isPublic, true)),
      db.select({ n: sql<number>`COUNT(*)::int` }).from(ghostChallenges).where(eq(ghostChallenges.state, 'completed')),
    ]);
    return {
      top: top.map((c) => ({ code: c.code, clubName: c.clubName, username: c.username, elo: c.elo, kitPrimary: c.kitPrimary, kitSecondary: c.kitSecondary, division: c.division })),
      stats: { careers: careers?.n ?? 0, publicCareers: publicCareers?.n ?? 0, challenges: played?.n ?? 0 },
    };
  } catch {
    // The landing must render even if the DB is down.
    return { top: [], stats: null };
  }
};
