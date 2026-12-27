/** Ghost challenge result + full replay (ADR-035). */

import type { PageServerLoad } from './$types';
import { error, redirect } from '@sveltejs/kit';
import { db, playthroughs, inArray } from '@smt/db';
import { arcade } from '@smt/shared';
import { loadChallenge, activeCareerId } from '$lib/server/community';

export const load: PageServerLoad = async ({ params, locals }) => {
  if (!locals.user) throw redirect(303, '/login');
  const row = await loadChallenge(params.id);
  if (!row) throw error(404, 'Reto no encontrado.');
  const me = await activeCareerId(locals.user.id);
  const pts = await db
    .select({ id: playthroughs.id, code: playthroughs.publicCode, isPublic: playthroughs.isPublic })
    .from(playthroughs)
    .where(inArray(playthroughs.id, [row.challengerPlaythroughId, row.targetPlaythroughId]));
  const codeOf = (id: string) => {
    const p = pts.find((x) => x.id === id);
    return p?.isPublic ? p.code : null;
  };
  const config = row.config as unknown as arcade.ArcadeConfig;
  const role = me?.id === row.challengerPlaythroughId ? 'challenger' : me?.id === row.targetPlaythroughId ? 'defender' : 'spectator';
  // A private challenge stays private: only its two careers (or public ones) can see it.
  if (role === 'spectator' && (!codeOf(row.challengerPlaythroughId) || !codeOf(row.targetPlaythroughId))) throw error(404, 'Reto no encontrado.');
  return {
    id: row.id,
    state: row.state,
    homeScore: row.homeScore,
    awayScore: row.awayScore,
    eloDelta: role === 'defender' ? row.defenderEloDelta : row.eloDelta,
    role,
    config,
    inputLog: row.state === 'completed' ? row.inputLog : null,
    commands: row.state === 'completed' ? ((row.commands ?? []) as arcade.ArcadeCommand[]) : [],
    replayable: row.state === 'completed' && config.engineVersion === arcade.ARCADE_ENGINE_VERSION,
    cup: Boolean(row.cupTieId),
    challengerCode: codeOf(row.challengerPlaythroughId),
    targetCode: codeOf(row.targetPlaythroughId),
  };
};
