/**
 * /comunidad/[code] — visit another manager's PUBLIC career (ADR-035):
 * their club, stadium conditions, squad and league (read-only), the daily fan
 * visit, and the ghost challenge.
 */

import type { PageServerLoad, Actions } from './$types';
import { error, fail, redirect } from '@sveltejs/kit';
import { db, players, playthroughs, eq, desc } from '@smt/db';
import { loadLeagueView } from '$lib/server/league-view';
import { headToHead } from '$lib/server/head-to-head';
import { seasonPodiums } from '$lib/server/elo-season';
import { stadiumAmbience, ARCADE_LENGTHS, parseLength } from '$lib/server/arcade-match';
import {
  findPublicCareer,
  fanCount,
  fanRow,
  fanVisit,
  unfollow,
  squadRating,
  createChallenge,
  activeCareerId,
  challengeBlockers,
  todayUtc,
  FAN_VISIT_EUR_K,
} from '$lib/server/community';

export const load: PageServerLoad = async ({ params, locals, url }) => {
  if (!locals.user) throw redirect(303, '/login');
  const career = await findPublicCareer(params.code);
  if (!career) throw error(404, 'Este club no existe o su carrera es privada.');
  const [league, squad, fans, fan, rating, ambience, mine] = await Promise.all([
    loadLeagueView({ id: career.playthroughId, clubId: career.clubId, currentWeek: career.currentWeek }, url),
    db
      .select({ id: players.id, firstName: players.firstName, lastName: players.lastName, position: players.position, skill: players.skill })
      .from(players)
      .where(eq(players.clubId, career.clubId))
      .orderBy(desc(players.skill))
      .limit(25),
    fanCount(career.playthroughId),
    fanRow(locals.user.id, career.playthroughId),
    squadRating(career.clubId),
    stadiumAmbience(career.playthroughId, career.clubId, career.clubId),
    activeCareerId(locals.user.id),
  ]);
  const myResults =
    'pastFixtures' in league
      ? league.pastFixtures
          .filter((f) => f.homeClubId === career.clubId || f.awayClubId === career.clubId)
          .slice(-5)
          .reverse()
          .map((f) => ({ id: f.id, week: f.week, homeName: f.homeName, awayName: f.awayName, homeScore: f.homeScore, awayScore: f.awayScore }))
      : [];
  const [h2h, seasons] = await Promise.all([
    mine && career.userId !== locals.user.id
      ? headToHead({ playthroughId: mine.id, userId: locals.user.id }, { playthroughId: career.playthroughId, userId: career.userId })
      : Promise.resolve(null),
    seasonPodiums({ playthroughId: career.playthroughId }),
  ]);
  const [myCareer] = mine
    ? await db.select({ isPublic: playthroughs.isPublic, currentWeek: playthroughs.currentWeek }).from(playthroughs).where(eq(playthroughs.id, mine.id)).limit(1)
    : [];
  const { userId: _u, playthroughId: _p, ...publicCareer } = career;
  return {
    career: publicCareer,
    isMine: career.userId === locals.user.id,
    hasCareer: Boolean(mine),
    challengeBlockers: myCareer ? challengeBlockers({ isPublic: Boolean(myCareer.isPublic), currentWeek: myCareer.currentWeek }) : [],
    league: {
      divisionName: league.divisionName,
      standings: 'standings' in league ? league.standings : [],
      clubId: career.clubId,
    },
    recent: myResults,
    squad: squad.map((p) => ({ name: `${p.firstName} ${p.lastName}`, position: p.position, skill: p.skill })),
    squadRating: rating,
    fans,
    fan: fan ? { visitDays: fan.visitDays, visitedToday: fan.lastVisitDay === todayUtc() } : null,
    ambience,
    lengths: ARCADE_LENGTHS,
    eurK: FAN_VISIT_EUR_K,
    h2h,
    seasons: seasons.map((x) => ({ number: x.number, rank: x.rank, elo: x.elo })),
  };
};

export const actions: Actions = {
  visit: async ({ params, locals }) => {
    if (!locals.user) throw redirect(303, '/login');
    const career = await findPublicCareer(params.code);
    if (!career) return fail(404, { error: 'Este club ya no es público.' });
    const r = await fanVisit(locals.user.id, career);
    if (!r.ok) return fail(400, { error: r.error });
    return { visited: true, rewarded: r.rewarded };
  },
  unfollow: async ({ params, locals }) => {
    if (!locals.user) throw redirect(303, '/login');
    const career = await findPublicCareer(params.code);
    if (career) await unfollow(locals.user.id, career.playthroughId);
    return { unfollowed: true };
  },
  challenge: async ({ params, locals, request }) => {
    if (!locals.user) throw redirect(303, '/login');
    const career = await findPublicCareer(params.code);
    if (!career) return fail(404, { error: 'Este club ya no es público.' });
    const me = await activeCareerId(locals.user.id);
    if (!me) return fail(400, { error: 'No tienes una carrera activa.' });
    const form = await request.formData();
    const r = await createChallenge(me.id, career, parseLength(String(form.get('min') ?? '4')));
    if (!r.ok) return fail(400, { error: r.error });
    throw redirect(303, `/comunidad/reto/${r.id}/jugar`);
  },
};
