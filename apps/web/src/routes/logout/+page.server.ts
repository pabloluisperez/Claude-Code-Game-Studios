/** POST /logout — end the session (topbar + public nav "Salir"). */
import { redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { invalidateSession } from '@smt/db/auth';

export const load: PageServerLoad = () => redirect(302, '/');

export const actions: Actions = {
  default: async ({ locals, cookies }) => {
    if (locals.session) await invalidateSession(locals.session.id);
    cookies.delete('session', { path: '/' });
    redirect(303, '/');
  },
};
