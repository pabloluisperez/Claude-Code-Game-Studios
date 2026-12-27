/**
 * Career creation (extracted from /game so bots can create careers through
 * the exact same path as players): user club + roster, AI group rivals,
 * full league pyramid, world snapshot, manager profile, staff, season events.
 */
import {
  db,
  clubs,
  playthroughs,
  players,
  worldSnapshots,
  managerProfiles,
  leagues,
  calendarEvents,
  staff,
  eq,
} from '@smt/db';
import {
  defaultWorldState,
  generateRoster,
  generateAiClubs,
  initManagerSkills,
  createSeededRng,
  pickTraits,
  STAFF_WEEKLY_WAGE_EURK,
  LEAGUE_KICKOFF_WEEK,
} from '@smt/shared';
import { persistPyramid } from './league-pyramid';

// User starts in 3ª RFEF group 1 with 17 AI rivals (Tier 5 has 18 clubs/group).
const USER_TIER = 5 as const;
const USER_GROUP_INDEX = 0 as const;
const USER_GROUP_CLUB_COUNT = 18; // matches PYRAMID Tier 5 clubsPerGroup
const AI_CLUBS_IN_USER_GROUP = USER_GROUP_CLUB_COUNT - 1; // 17 AI clubs in user's group
// Season schedule (in-game weeks):
//   0..4   pretemporada (no matches)
//   5..26  liga (matchdays 1..22)
//   27+    cierre + nueva temporada (handled by season-rollover)
const SEASON_START_WEEK = LEAGUE_KICKOFF_WEEK; // 5

const INITIAL_STAFF_NAMES: Readonly<Record<string, string>> = {
  groundskeeper: 'Antonio García',
  fitness_coach: 'Marta Aguilar',
  head_coach: 'Luis Pérez',
};

export interface NewCareer {
  clubName: string;
  city: string;
  managerName: string;
  kitPrimaryColor: string;
  kitSecondaryColor: string;
}

/** Create a career for `userId`; returns the new playthrough id. */
export async function createCareer(userId: string, c: NewCareer): Promise<string> {
  const { clubName, city, managerName, kitPrimaryColor, kitSecondaryColor } = c;
  return db.transaction(async (tx) => {
      // ── 1. User club + playthrough ────────────────────────────────────
      const [newClub] = await tx
        .insert(clubs)
        .values({
          managerId: userId,
          name: clubName,
          city,
          division: 'fifth',
          tier: USER_TIER,
          groupIndex: USER_GROUP_INDEX,
          strengthRating: 35,
          prestige: 1,
          budget: 10000,
          fanBase: 500,
          cityTier: 1,
          currentSeason: 1,
          kitPrimaryColor,
          kitSecondaryColor,
        })
        .returning({ id: clubs.id });

      const [newPlaythrough] = await tx
        .insert(playthroughs)
        .values({ userId, clubId: newClub.id, currentWeek: 0 })
        .returning({ id: playthroughs.id });
      await tx.update(clubs).set({ playthroughId: newPlaythrough.id }).where(eq(clubs.id, newClub.id));

      const rng = createSeededRng(newPlaythrough.id);

      // ── 2. User roster ────────────────────────────────────────────────
      const userRoster = generateRoster({
        ctx: { rng, currentWeek: 0, hasMatchThisWeek: false, prevState: defaultWorldState() },
        clubBaseSkill: 50,
        clubSlug: clubName.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        currentWeek: 0,
      });

      const salaries = normalizeSalaries(userRoster.map((p) => p.salaryEurK));
      await tx.insert(players).values(
        userRoster.map((p, i) => ({
          clubId: newClub.id,
          playthroughId: newPlaythrough.id,
          firstName: p.firstName,
          lastName: p.lastName,
          nationality: p.nationality,
          birthWeek: p.birthWeek,
          position: p.position,
          skill: p.skill,
          fitness: p.fitness,
          morale: p.morale,
          form: p.form,
          stamina: p.stamina,
          velocidad: p.velocidad,
          resistencia: p.resistencia,
          agresividad: p.agresividad,
          calidad: p.calidad,
          salaryEurK: salaries[i]!,
          contractStartWeek: p.contractStartWeek,
          contractEndWeek: p.contractEndWeek,
          traits: [...pickTraits(`${newPlaythrough.id}:user:${i}:${p.firstName}${p.lastName}`)],
        })),
      );

      // ── 3. AI rivals in user's group + full rosters ───────────────────
      // Only the user's tier-5 group gets per-player rosters. Other 26
      // divisions get lightweight clubs (strength_rating only).
      const aiSeeds = generateAiClubs({
        rng,
        count: AI_CLUBS_IN_USER_GROUP,
        currentWeek: 0,
        excludeNames: new Set([clubName]),
      });

      const aiClubRows = await tx
        .insert(clubs)
        .values(
          aiSeeds.map((s) => ({
            managerId: null,
            playthroughId: newPlaythrough.id,
            name: s.name,
            city: s.city,
            division: 'fifth' as const,
            tier: USER_TIER,
            groupIndex: USER_GROUP_INDEX,
            strengthRating: 35,
            prestige: 1,
            budget: 8000,
            fanBase: 300,
            cityTier: 1,
            currentSeason: 1,
          })),
        )
        .returning({ id: clubs.id });

      // Persist AI rosters (concat all in one insert for speed).
      const aiPlayerRows = aiSeeds.flatMap((seed, i) => {
        const aiClubId = aiClubRows[i]!.id;
        return seed.roster.map((p, j) => ({
          clubId: aiClubId,
          playthroughId: newPlaythrough.id,
          firstName: p.firstName,
          lastName: p.lastName,
          nationality: p.nationality,
          birthWeek: p.birthWeek,
          position: p.position,
          skill: p.skill,
          fitness: p.fitness,
          morale: p.morale,
          form: p.form,
          stamina: p.stamina,
          velocidad: p.velocidad,
          resistencia: p.resistencia,
          agresividad: p.agresividad,
          calidad: p.calidad,
          salaryEurK: 1,
          contractStartWeek: p.contractStartWeek,
          contractEndWeek: p.contractEndWeek,
          traits: [...pickTraits(`${newPlaythrough.id}:ai${i}:${j}:${p.firstName}${p.lastName}`)],
        }));
      });
      if (aiPlayerRows.length > 0) await tx.insert(players).values(aiPlayerRows);

      // ── 4. League + full pyramid (27 divisions, ~496 clubs) ───────────
      const [league] = await tx
        .insert(leagues)
        .values({ playthroughId: newPlaythrough.id, name: 'Liga TSM', country: 'ES' })
        .returning({ id: leagues.id });

      // Build the full pyramid: spawns all 27 divisions + 482 AI clubs
      // (Tier 1-4 + Tier 5 groups 1-17) + fixtures + standings.
      // The user + 17 AI clubs in Tier 5 group 0 are added inside.
      await persistPyramid(tx, {
        leagueId: league.id,
        playthroughId: newPlaythrough.id,
        userClubId: newClub.id,
        userTier: USER_TIER,
        userGroupIndex: USER_GROUP_INDEX,
        rng,
        seasonStartWeek: SEASON_START_WEEK,
        excludeClubNames: new Set([clubName, ...aiSeeds.map((s) => s.name)]),
        // The 17 rivals above (full rosters) ARE the user's group — before,
        // the pyramid generated 17 other ones and these never played.
        userGroupAiClubIds: aiClubRows.map((r) => r.id),
      });

      // Season objective for the player (persisted as a NOTIFY event so the
      // dashboard + end-of-season screen can read it).
      const objective = {
        kind: 'season_objective',
        seasonNumber: 1,
        target: 'permanencia',
        targetLabel: 'Permanencia (no quedar último)',
        targetRule: 'top_13_of_18',
      };

      // ── 7. WorldSnapshot + manager profile ───────────────────────────
      await tx.insert(worldSnapshots).values({
        playthroughId: newPlaythrough.id,
        week: 0,
        worldState: defaultWorldState(),
        delayedEffectsBuffer: [],
      });

      await tx.insert(managerProfiles).values({
        playthroughId: newPlaythrough.id,
        name: managerName,
        skills: initManagerSkills(),
      });

      // ── 7b. Initial staff (3 tier-1 hires so messages flow from week 1) ──
      await tx.insert(staff).values(
        (['groundskeeper', 'fitness_coach', 'head_coach'] as const).map((role) => ({
          playthroughId: newPlaythrough.id,
          clubId: newClub.id,
          role,
          qualityTier: 1,
          weeklyEurK: STAFF_WEEKLY_WAGE_EURK[1],
          name: INITIAL_STAFF_NAMES[role] ?? 'Staff inicial',
          hiredWeek: 0,
          status: 'active',
        })),
      );

      // ── 8. Calendar events for the season ────────────────────────────
      // Mix of NOTIFY (informational) and STOP (decision-blocking) events.
      // Sample sponsor + board review give the player something to decide.
      await tx.insert(calendarEvents).values([
        {
          playthroughId: newPlaythrough.id,
          week: SEASON_START_WEEK,
          season: 1,
          type: 'season_start',
          priority: 'NOTIFY',
          status: 'pending',
          metadata: { kind: 'season_start', objective },
        },
        {
          playthroughId: newPlaythrough.id,
          week: SEASON_START_WEEK,
          season: 1,
          type: 'transfer_window_open',
          priority: 'NOTIFY',
          status: 'pending',
          metadata: { kind: 'transfer_window_open' },
        },
        {
          playthroughId: newPlaythrough.id,
          week: SEASON_START_WEEK + 3,
          season: 1,
          type: 'sponsor_offer',
          priority: 'STOP',
          status: 'pending',
          metadata: {
            kind: 'sponsor_offer',
            slot: 'kit',
            brand: 'Pueblo Bakery',
            weeklyAmountEurK: 2,
            contractWeeks: 22,
            qualityDelta: 3,
            description: 'Panadería local, oferta conservadora pero estable.',
          },
        },
        {
          playthroughId: newPlaythrough.id,
          week: SEASON_START_WEEK + 3,
          season: 1,
          type: 'sponsor_offer',
          priority: 'STOP',
          status: 'pending',
          metadata: {
            kind: 'sponsor_offer',
            slot: 'kit',
            brand: 'Tienda Garcés',
            weeklyAmountEurK: 4,
            contractWeeks: 18,
            qualityDelta: 5,
            description: 'Cadena de electrodomésticos. Pagan bien pero contrato más corto.',
          },
        },
        {
          playthroughId: newPlaythrough.id,
          week: SEASON_START_WEEK + 3,
          season: 1,
          type: 'sponsor_offer',
          priority: 'STOP',
          status: 'pending',
          metadata: {
            kind: 'sponsor_offer',
            slot: 'kit',
            brand: 'Casinos Verdes',
            weeklyAmountEurK: 6,
            contractWeeks: 22,
            qualityDelta: -4,
            description: 'Oferta jugosa pero la afición no va a estar contenta.',
          },
        },
        // ── Stadium boards offers (multiple slots) ───────────────────────
        {
          playthroughId: newPlaythrough.id,
          week: SEASON_START_WEEK + 3,
          season: 1,
          type: 'sponsor_offer',
          priority: 'STOP',
          status: 'pending',
          metadata: {
            kind: 'sponsor_offer',
            slot: 'stadium_boards',
            brand: 'Bar Lolo',
            weeklyAmountEurK: 1,
            contractWeeks: 22,
            qualityDelta: 1,
            description: 'Cartel pequeño en la valla. El bar de toda la vida.',
          },
        },
        {
          playthroughId: newPlaythrough.id,
          week: SEASON_START_WEEK + 3,
          season: 1,
          type: 'sponsor_offer',
          priority: 'STOP',
          status: 'pending',
          metadata: {
            kind: 'sponsor_offer',
            slot: 'stadium_boards',
            brand: 'Autoescuela Reyes',
            weeklyAmountEurK: 1,
            contractWeeks: 18,
            qualityDelta: 1,
            description: 'Autoescuela local, contrato a 18 semanas.',
          },
        },
        {
          playthroughId: newPlaythrough.id,
          week: SEASON_START_WEEK + 3,
          season: 1,
          type: 'sponsor_offer',
          priority: 'STOP',
          status: 'pending',
          metadata: {
            kind: 'sponsor_offer',
            slot: 'stadium_boards',
            brand: 'Pollos Esther',
            weeklyAmountEurK: 2,
            contractWeeks: 22,
            qualityDelta: 1,
            description: 'Asadero conocido. Pagan algo más por mejor visibilidad.',
          },
        },
        // ── Press room offer ─────────────────────────────────────────────
        {
          playthroughId: newPlaythrough.id,
          week: SEASON_START_WEEK + 3,
          season: 1,
          type: 'sponsor_offer',
          priority: 'STOP',
          status: 'pending',
          metadata: {
            kind: 'sponsor_offer',
            slot: 'press_room',
            brand: 'Cervezas Cascada',
            weeklyAmountEurK: 2,
            contractWeeks: 22,
            qualityDelta: 2,
            description: 'Marca de la cerveza local detrás del director técnico en ruedas de prensa.',
          },
        },
        {
          playthroughId: newPlaythrough.id,
          week: SEASON_START_WEEK + 9,
          season: 1,
          type: 'board_meeting',
          priority: 'STOP',
          status: 'pending',
          metadata: {
            kind: 'board_meeting',
            reason: 'mid_season_review',
            options: {
              ambitious: { label: 'Promete ascenso', description: '+20% expectativas, +reputación si cumples.' },
              cautious: { label: 'Estabilizar', description: 'Sin upside, sin downside.' },
              defensive: { label: 'Pedir paciencia', description: 'Salida segura si pierdes confianza.' },
            },
            defaultOption: 'cautious',
          },
        },
        {
          playthroughId: newPlaythrough.id,
          week: SEASON_START_WEEK + 10,
          season: 1,
          type: 'transfer_window_close',
          priority: 'NOTIFY',
          status: 'pending',
          metadata: { kind: 'transfer_window_close' },
        },
        {
          playthroughId: newPlaythrough.id,
          week: SEASON_START_WEEK + 17,
          season: 1,
          type: 'transfer_window_open',
          priority: 'NOTIFY',
          status: 'pending',
          metadata: { kind: 'transfer_window_open' },
        },
        {
          playthroughId: newPlaythrough.id,
          week: SEASON_START_WEEK + 34 - 1,
          season: 1,
          type: 'transfer_window_close',
          priority: 'NOTIFY',
          status: 'pending',
          metadata: { kind: 'transfer_window_close' },
        },
        {
          playthroughId: newPlaythrough.id,
          week: SEASON_START_WEEK + 34 - 1,
          season: 1,
          type: 'season_end',
          priority: 'NOTIFY',
          status: 'pending',
          metadata: { kind: 'season_end' },
        },
      ]);

      return newPlaythrough.id;
    });

}

/** Starting wage bill per player (k€/week): 22 players → 44 k€/week. */
export const USER_SALARY_MEAN_EUR_K = 2;

/**
 * Keep the generator's chollo/paquete spread (world-gen computeSalary) but
 * rescale it so the squad's total stays at mean × n — the economy is tuned to
 * that bill. Every player earns ≥ 1 k€; rounding is largest-remainder so the
 * total lands within n of the target even when the floor kicks in.
 */
export function normalizeSalaries(raw: number[], mean = USER_SALARY_MEAN_EUR_K): number[] {
  const sum = raw.reduce((a, b) => a + b, 0);
  if (!raw.length || sum <= 0) return raw.map(() => mean);
  const target = mean * raw.length;
  const exact = raw.map((r) => (r / sum) * target);
  const out = exact.map((e) => Math.max(1, Math.floor(e)));
  let left = target - out.reduce((a, b) => a + b, 0);
  const order = exact.map((e, i) => [e - Math.floor(e), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) {
    if (left <= 0) break;
    out[i]! += 1;
    left -= 1;
  }
  return out;
}
