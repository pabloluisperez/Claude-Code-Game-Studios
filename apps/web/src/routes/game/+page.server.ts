/**
 * Onboarding hub — list user's playthroughs + form action to create a new career.
 *
 * The "create career" action bootstraps everything a new MVP run needs:
 *   1. user's club + 25-player roster + manager profile
 *   2. 11 AI clubs (each with an 18-player roster) so the league is even (12)
 *   3. league + division (D5) + active season (matchdays 1..22 → weeks 1..22)
 *   4. double round-robin fixture schedule (132 fixtures)
 *   5. 12 standings rows (all zeros)
 *   6. initial worldSnapshot at week 0 + manager profile
 *
 * Everything runs in a single transaction so partial failures roll back cleanly.
 *
 * Story: Onboarding + league seeding (HUD-UI / LEAGUE-SYSTEM follow-up)
 * Control Manifest: 2026-05-19
 */

import type { Actions, PageServerLoad } from './$types';
import { fail, redirect } from '@sveltejs/kit';
import { db, clubs, playthroughs, eq, and, desc } from '@smt/db';
import { isUuid } from '$lib/uuid';
import { createCareer } from '$lib/server/career';
import { isOffensiveName } from '@smt/shared';

export const load: PageServerLoad = async ({ parent }) => {
  const { user } = await parent();
  if (!user) throw redirect(303, '/login');

  const rows = await db
    .select({
      playthroughId: playthroughs.id,
      clubId: clubs.id,
      clubName: clubs.name,
      city: clubs.city,
      currentWeek: playthroughs.currentWeek,
      updatedAt: playthroughs.updatedAt,
    })
    .from(playthroughs)
    .innerJoin(clubs, eq(clubs.id, playthroughs.clubId))
    .where(eq(playthroughs.userId, user.id))
    .orderBy(desc(playthroughs.updatedAt));

  return { careers: rows };
};

export const actions: Actions = {
  /** Open a career: the active one is the most recently updated (root layout). */
  resume: async ({ request, locals }) => {
    if (!locals.user) throw redirect(303, '/login');
    const id = String((await request.formData()).get('id') ?? '');
    if (!isUuid(id)) return fail(400, { error: 'Carrera no válida.' });
    await db
      .update(playthroughs)
      .set({ updatedAt: new Date() })
      .where(and(eq(playthroughs.id, id), eq(playthroughs.userId, locals.user.id)));
    throw redirect(303, '/dashboard');
  },
  create: async ({ request, locals }) => {
    if (!locals.user) throw redirect(303, '/login');

    const form = await request.formData();
    const clubName = String(form.get('clubName') ?? '').trim();
    const city = String(form.get('city') ?? '').trim();
    const managerName = String(form.get('managerName') ?? '').trim();
    const kitPrimaryRaw = String(form.get('kitPrimaryColor') ?? '#1e3a8a').trim();
    const kitSecondaryRaw = String(form.get('kitSecondaryColor') ?? '#f8fafc').trim();
    const HEX = /^#[0-9a-fA-F]{6}$/;
    const kitPrimaryColor = HEX.test(kitPrimaryRaw) ? kitPrimaryRaw : '#1e3a8a';
    const kitSecondaryColor = HEX.test(kitSecondaryRaw) ? kitSecondaryRaw : '#f8fafc';

    if (clubName.length < 2 || clubName.length > 50) {
      return fail(400, { error: 'El nombre del club debe tener entre 2 y 50 caracteres.' });
    }
    if (city.length < 2 || city.length > 50) {
      return fail(400, { error: 'La ciudad debe tener entre 2 y 50 caracteres.' });
    }
    if (managerName.length < 2 || managerName.length > 50) {
      return fail(400, { error: 'Tu nombre de mánager debe tener entre 2 y 50 caracteres.' });
    }

    if ([clubName, city, managerName].some(isOffensiveName)) {
      return fail(400, { error: 'Alguno de los nombres no está permitido: se ve en la comunidad y el ranking.' });
    }

    const userId = locals.user.id;

    const newPlaythroughId = await createCareer(userId, { clubName, city, managerName, kitPrimaryColor, kitSecondaryColor });

    throw redirect(303, `/dashboard?new=${newPlaythroughId}`);
  },
};
