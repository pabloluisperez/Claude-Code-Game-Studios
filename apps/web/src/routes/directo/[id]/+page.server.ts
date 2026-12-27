/** /directo/[id] — live 1v1 room: lobby, play (socket /live) and result (ADR-036). */
import type { PageServerLoad, Actions } from './$types';
import { error, fail, redirect } from '@sveltejs/kit';
import type { arcade } from '@smt/shared';
import { loadLiveMatch, joinLiveMatch, cancelLiveMatch, liveParticipants, rematchFor, pendingRematch, QUICK_WINDOW_MS } from '$lib/server/live-match';
import { activeCareerId } from '$lib/server/community';

export const load: PageServerLoad = async ({ params, locals }) => {
  if (!locals.user) throw redirect(303, '/login');
  const row = await loadLiveMatch(params.id);
  if (!row || row.state === 'cancelled') throw error(404, 'Esta sala no existe o se ha cerrado.');
  const role = row.hostUserId === locals.user.id ? 'host' : row.guestUserId === locals.user.id ? 'guest' : 'visitor';
  if (role === 'visitor' && row.state !== 'waiting' && row.state !== 'completed' && row.state !== 'abandoned') throw error(403, 'Este partido ya tiene rival.');
  const people = await liveParticipants(row);
  const done = row.state === 'completed' || row.state === 'abandoned';
  const rival = role === 'host' ? row.guestUserId : role === 'guest' ? row.hostUserId : null;
  const rematch = done && rival
    ? (await pendingRematch(rival, locals.user.id, row.createdAt)) ?? (await pendingRematch(locals.user.id, rival, row.createdAt))
    : null;
  return {
    rematch: rematch ? { id: rematch.id, mine: rematch.hostUserId === locals.user.id } : null,
    id: row.id,
    code: row.code,
    state: row.state,
    role,
    lengthMinutes: row.lengthMinutes,
    invitedOnly: Boolean(row.invitedUserId),
    quick: row.quick ? { expired: Date.now() - row.createdAt.getTime() > QUICK_WINDOW_MS } : null,
    canJoin: role === 'visitor' && row.state === 'waiting' && (!row.invitedUserId || row.invitedUserId === locals.user.id),
    host: people.host,
    guest: people.guest,
    result: done ? { homeScore: row.homeScore ?? 0, awayScore: row.awayScore ?? 0, forfeitSide: row.forfeitSide as 'home' | 'away' | null } : null,
    replay: row.state === 'completed' && row.config && row.homeLog != null && row.awayLog != null
      ? { config: row.config as unknown as arcade.ArcadeConfig, homeLog: row.homeLog, awayLog: row.awayLog, commands: (row.commands ?? []) as arcade.ArcadeCommand[] }
      : null,
  };
};

export const actions: Actions = {
  join: async ({ params, locals }) => {
    if (!locals.user) throw redirect(303, '/login');
    const row = await loadLiveMatch(params.id);
    const me = await activeCareerId(locals.user.id);
    if (!row || !me) return fail(400, { error: 'No se pudo entrar en la sala.' });
    const r = await joinLiveMatch(row, locals.user.id, me.id);
    if (!r.ok) return fail(400, { error: r.error });
    return { joined: true };
  },
  rematch: async ({ params, locals }) => {
    if (!locals.user) throw redirect(303, '/login');
    const row = await loadLiveMatch(params.id);
    const next = row ? await rematchFor(row, locals.user.id) : null;
    if (!next) return fail(400, { error: 'No se pudo pedir la revancha.' });
    throw redirect(303, `/directo/${next.id}`);
  },
  cancel: async ({ params, locals }) => {
    if (!locals.user) throw redirect(303, '/login');
    await cancelLiveMatch(params.id, locals.user.id);
    throw redirect(303, '/comunidad');
  },
};
