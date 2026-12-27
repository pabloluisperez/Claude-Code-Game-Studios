/**
 * /comunidad — async multiplayer hub (ADR-035): my public profile, the clubs I
 * follow (daily fan visit), the ELO ranking, search, and my recent challenges.
 */

import type { PageServerLoad, Actions } from './$types';
import { fail, redirect } from '@sveltejs/kit';
import { db, playthroughs, eq } from '@smt/db';
import {
  setPublic,
  followedCareers,
  ranking,
  searchPublicCareers,
  recentChallenges,
  fanCount,
  findPublicCareer,
  fanVisit,
  unfollow,
  FAN_DAILY_CAP,
  FAN_VISIT_EUR_K,
  CHALLENGES_PER_DAY,
  activeCareerId,
  markCommunitySeen,
} from '$lib/server/community';
import { liveOverview } from '$lib/server/live-match';
import { vapidPublicKey } from '$lib/server/push';

export const load: PageServerLoad = async ({ parent, url, locals }) => {
  const { user, activePlaythrough } = await parent();
  if (!user || !locals.user) throw redirect(303, '/login');
  if (!activePlaythrough) return { hasPlaythrough: false as const };
  const [me] = await db
    .select({ isPublic: playthroughs.isPublic, code: playthroughs.publicCode, elo: playthroughs.eloRating })
    .from(playthroughs)
    .where(eq(playthroughs.id, activePlaythrough.id))
    .limit(1);
  const q = url.searchParams.get('q') ?? '';
  const [followed, top, results, challenges, fans, live] = await Promise.all([
    followedCareers(locals.user.id),
    ranking(25),
    q ? searchPublicCareers(q) : Promise.resolve([]),
    recentChallenges(activePlaythrough.id),
    fanCount(activePlaythrough.id),
    liveOverview(locals.user.id),
  ]);
  // Everything received before now is 'seen'; items newer than the previous mark get a 'Nuevo' tag.
  const seenBefore = await markCommunitySeen(activePlaythrough.id);
  return {
    hasPlaythrough: true as const,
    pushKey: vapidPublicKey(),
    seenBefore: seenBefore?.toISOString() ?? null,
    me: { isPublic: me?.isPublic ?? false, code: me?.code ?? null, elo: me?.elo ?? 1000, fans },
    myPlaythroughId: activePlaythrough.id,
    myUserId: locals.user.id,
    followed,
    ranking: top,
    q,
    results,
    challenges,
    live,
    rules: { cap: FAN_DAILY_CAP, eurK: FAN_VISIT_EUR_K, perDay: CHALLENGES_PER_DAY },
  };
};

export const actions: Actions = {
  visibility: async ({ request, locals }) => {
    if (!locals.user) throw redirect(303, '/login');
    const pt = await activeCareerId(locals.user.id);
    if (!pt) return fail(400, { error: 'No hay carrera activa.' });
    const form = await request.formData();
    await setPublic(pt.id, form.get('public') === '1');
    return { ok: true };
  },
  visit: async ({ request, locals }) => {
    if (!locals.user) throw redirect(303, '/login');
    const form = await request.formData();
    const target = await findPublicCareer(String(form.get('code') ?? ''));
    if (!target) return fail(404, { error: 'Ese club no existe o ya no es público.' });
    const r = await fanVisit(locals.user.id, target);
    if (!r.ok) return fail(400, { error: r.error });
    return { visited: target.clubName, rewarded: r.rewarded };
  },
  unfollow: async ({ request, locals }) => {
    if (!locals.user) throw redirect(303, '/login');
    const form = await request.formData();
    await unfollow(locals.user.id, String(form.get('playthroughId') ?? ''));
    return { ok: true };
  },
};
