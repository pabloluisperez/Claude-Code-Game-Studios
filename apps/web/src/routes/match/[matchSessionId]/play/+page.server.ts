/**
 * Arcade play page for the user's scheduled fixture (ADR-034).
 *
 * GET  → freeze the XIs into an arcade session and hand the config to the
 *        browser (query: ?dif=facil|normal|dificil|leyenda&min=4|6|10).
 * POST ?/start  → kick-off happened (attempt is now committed).
 * POST ?/submit → input log; the server replays it and persists the result.
 */

import type { PageServerLoad, Actions } from './$types';
import { error, fail, redirect } from '@sveltejs/kit';
import { db, playthroughs, eq, desc } from '@smt/db';
import {
  markArcadeStarted,
  parseDifficulty,
  parseLength,
  prepareArcadeSession,
  submitArcadeResult,
} from '$lib/server/arcade-match';
import { isUuid } from '$lib/uuid';

export const load: PageServerLoad = async ({ params, parent, url }) => {
  const { user, activePlaythrough } = await parent();
  if (!user) throw redirect(303, '/login');
  if (!activePlaythrough) throw redirect(303, '/dashboard');
  if (!isUuid(params.matchSessionId)) throw error(404, 'Partido no encontrado');

  const difficulty = parseDifficulty(url.searchParams.get('dif'));
  const lengthMinutes = parseLength(url.searchParams.get('min'));
  const prep = await prepareArcadeSession({
    playthroughId: activePlaythrough.id,
    clubId: activePlaythrough.clubId,
    fixtureId: params.matchSessionId,
    difficulty,
    lengthMinutes,
  });
  if (prep.kind === 'abandoned') throw redirect(303, `/match/${params.matchSessionId}?return=dashboard&arcade=abandoned`);
  // Not due yet / already played / not ours: the match page explains why.
  if (prep.kind === 'unavailable') throw redirect(303, `/match/${params.matchSessionId}`);
  return { sessionId: prep.sessionId, config: prep.config, difficulty, lengthMinutes, fixtureId: params.matchSessionId };
};

async function activeFor(userId: string) {
  const [pt] = await db
    .select({ id: playthroughs.id, clubId: playthroughs.clubId })
    .from(playthroughs)
    .where(eq(playthroughs.userId, userId))
    .orderBy(desc(playthroughs.updatedAt))
    .limit(1);
  return pt ?? null;
}

export const actions: Actions = {
  start: async ({ request, locals }) => {
    if (!locals.user) throw redirect(303, '/login');
    const pt = await activeFor(locals.user.id);
    if (!pt) return fail(400, { error: 'No hay carrera activa.' });
    const form = await request.formData();
    const ok = await markArcadeStarted(String(form.get('sessionId') ?? ''), pt.id);
    return ok ? { started: true } : fail(400, { error: 'Sesión no válida.' });
  },
  submit: async ({ request, locals }) => {
    if (!locals.user) throw redirect(303, '/login');
    const pt = await activeFor(locals.user.id);
    if (!pt) return fail(400, { error: 'No hay carrera activa.' });
    const form = await request.formData();
    const res = await submitArcadeResult({
      sessionId: String(form.get('sessionId') ?? ''),
      playthroughId: pt.id,
      clubId: pt.clubId,
      inputLog: String(form.get('inputLog') ?? ''),
      commands: form.get('commands') ? String(form.get('commands')) : null,
    });
    if (!res.ok) return fail(400, { error: res.error });
    return { homeScore: res.homeScore, awayScore: res.awayScore, fixtureId: res.fixtureId };
  },
};
