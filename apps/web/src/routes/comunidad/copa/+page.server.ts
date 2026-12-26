/** /comunidad/copa — Copa Comunidad (ADR-038): sign-up, bracket, play your leg. */
import type { PageServerLoad, Actions } from './$types';
import { fail, redirect } from '@sveltejs/kit';
import { cupTick, currentCup, cupView, pastChampions, joinCup, leaveCup, legFor, CUP_PRIZE_EUR_K, CUP_ROUND_HOURS } from '$lib/server/cup';
import { activeCareerId } from '$lib/server/community';

export const load: PageServerLoad = async ({ locals }) => {
  if (!locals.user) throw redirect(303, '/login');
  // Deadlines/starts are also handled by the bots loop; nudge it without blocking the page.
  void cupTick().catch(() => {});
  const me = await activeCareerId(locals.user.id);
  const cup = await currentCup();
  const [view, past] = await Promise.all([cupView(cup.id, me?.id ?? null), pastChampions()]);
  return { view: view!, past, myPlaythroughId: me?.id ?? null, prize: CUP_PRIZE_EUR_K, roundHours: CUP_ROUND_HOURS };
};

export const actions: Actions = {
  join: async ({ locals }) => {
    if (!locals.user) throw redirect(303, '/login');
    const me = await activeCareerId(locals.user.id);
    if (!me) return fail(400, { error: 'Necesitas una carrera.' });
    const r = await joinCup(me.id);
    return r.ok ? { joined: true, started: r.started } : fail(400, { error: r.error });
  },
  leave: async ({ locals }) => {
    if (!locals.user) throw redirect(303, '/login');
    const me = await activeCareerId(locals.user.id);
    if (me) await leaveCup(me.id);
    return { left: true };
  },
  play: async ({ locals, request }) => {
    if (!locals.user) throw redirect(303, '/login');
    const me = await activeCareerId(locals.user.id);
    if (!me) return fail(400, { error: 'Necesitas una carrera.' });
    const form = await request.formData();
    const r = await legFor(String(form.get('tieId') ?? ''), me.id);
    if (!r.ok) return fail(400, { error: r.error });
    throw redirect(303, `/comunidad/reto/${r.challengeId}/jugar`);
  },
};
