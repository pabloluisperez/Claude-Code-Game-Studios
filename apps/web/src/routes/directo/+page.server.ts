/** /directo — create a live 1v1 room, or jump to one by code (ADR-036). */
import type { PageServerLoad, Actions } from './$types';
import { fail, redirect } from '@sveltejs/kit';
import { createLiveMatch, loadLiveMatch, quickMatch } from '$lib/server/live-match';
import { activeCareerId, findPublicCareer } from '$lib/server/community';

export const load: PageServerLoad = async ({ url, locals }) => {
  if (!locals.user) throw redirect(303, '/login');
  const code = url.searchParams.get('codigo');
  if (code) {
    const row = await loadLiveMatch(code);
    if (row) throw redirect(303, `/directo/${row.id}`);
    return { error: 'No hay ninguna sala con ese código.' };
  }
  throw redirect(303, '/comunidad');
};

export const actions: Actions = {
  quick: async ({ locals }) => {
    if (!locals.user) throw redirect(303, '/login');
    const me = await activeCareerId(locals.user.id);
    if (!me) return fail(400, { error: 'Necesitas una carrera para jugar.' });
    const r = await quickMatch(locals.user.id, me.id);
    if (!r.ok) return fail(400, { error: r.error });
    throw redirect(303, `/directo/${r.id}`);
  },
  create: async ({ request, locals }) => {
    if (!locals.user) throw redirect(303, '/login');
    const me = await activeCareerId(locals.user.id);
    if (!me) return fail(400, { error: 'Necesitas una carrera para jugar.' });
    const form = await request.formData();
    const inviteCode = String(form.get('invite') ?? '').trim();
    let invited: string | null = null;
    if (inviteCode) {
      const target = await findPublicCareer(inviteCode);
      if (!target) return fail(404, { error: 'Ese club no es público.' });
      invited = target.userId;
    }
    const row = await createLiveMatch(locals.user.id, me.id, Number(form.get('min') ?? 4), invited);
    if (!row) return fail(400, { error: 'No se pudo crear la sala.' });
    throw redirect(303, `/directo/${row.id}`);
  },
};
