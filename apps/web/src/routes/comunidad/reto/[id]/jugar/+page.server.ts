/**
 * Play a ghost challenge (ADR-035). Same commit rule as league arcade
 * (ADR-034): once kicked off, reloading forfeits; the server replays the
 * submitted input log to decide the score.
 */

import type { PageServerLoad, Actions } from './$types';
import { error, fail, redirect } from '@sveltejs/kit';
import { loadChallenge, startChallenge, submitChallenge, forfeitChallenge, activeCareerId } from '$lib/server/community';
import type { arcade } from '@smt/shared';

export const load: PageServerLoad = async ({ params, locals }) => {
  if (!locals.user) throw redirect(303, '/login');
  const me = await activeCareerId(locals.user.id);
  const row = await loadChallenge(params.id);
  if (!row || !me || row.challengerPlaythroughId !== me.id) throw error(404, 'Reto no encontrado.');
  if (row.state === 'started') {
    await forfeitChallenge(row);
    throw redirect(303, `/comunidad/reto/${row.id}?abandono=1`);
  }
  if (row.state !== 'ready') throw redirect(303, `/comunidad/reto/${row.id}`);
  return { id: row.id, config: row.config as unknown as arcade.ArcadeConfig };
};

export const actions: Actions = {
  start: async ({ params, locals }) => {
    if (!locals.user) throw redirect(303, '/login');
    const me = await activeCareerId(locals.user.id);
    if (!me) return fail(400, { error: 'No hay carrera activa.' });
    return (await startChallenge(params.id, me.id)) ? { started: true } : fail(400, { error: 'Reto no válido.' });
  },
  submit: async ({ params, locals, request }) => {
    if (!locals.user) throw redirect(303, '/login');
    const me = await activeCareerId(locals.user.id);
    if (!me) return fail(400, { error: 'No hay carrera activa.' });
    const form = await request.formData();
    const r = await submitChallenge(params.id, me.id, String(form.get('inputLog') ?? ''), form.get('commands') ? String(form.get('commands')) : null);
    if (!r.ok) return fail(400, { error: r.error });
    return r;
  },
};
