/**
 * 2D match viewer (ADR-034).
 *  - Arcade-played fixtures: full deterministic replay (config + input log).
 *  - Any played fixture (?goals=1 or no replay): staged goal clips — the stat
 *    engine's goals re-enacted by the arcade engine (display only).
 */

import type { PageServerLoad } from './$types';
import { error, redirect } from '@sveltejs/kit';
import { db, fixtures, clubs, players, seasons, leagues, eq, alias, inArray } from '@smt/db';
import { isUuid } from '$lib/uuid';
import { arcade } from '@smt/shared';
import { loadFixtureTeams } from '$lib/server/arcade-match';

interface StoredEvent {
  type: string;
  minute: number;
  team?: 'home' | 'away';
  player_id?: string;
  disallowed?: boolean;
}

export const load: PageServerLoad = async ({ params, parent, url }) => {
  const { user, activePlaythrough } = await parent();
  if (!user) throw redirect(303, '/login');
  if (!isUuid(params.matchSessionId)) throw error(404, 'Partido no encontrado');

  const homeClubs = alias(clubs, 'home_clubs');
  const awayClubs = alias(clubs, 'away_clubs');
  const [fx] = await db
    .select({
      id: fixtures.id,
      status: fixtures.status,
      homeName: homeClubs.name,
      awayName: awayClubs.name,
      homeScore: fixtures.homeScore,
      awayScore: fixtures.awayScore,
      matchOutcomeData: fixtures.matchOutcomeData,
      playthroughId: leagues.playthroughId,
    })
    .from(fixtures)
    .innerJoin(homeClubs, eq(homeClubs.id, fixtures.homeClubId))
    .innerJoin(awayClubs, eq(awayClubs.id, fixtures.awayClubId))
    .innerJoin(seasons, eq(seasons.id, fixtures.seasonId))
    .innerJoin(leagues, eq(leagues.id, seasons.leagueId))
    .where(eq(fixtures.id, params.matchSessionId))
    .limit(1);
  if (!fx || fx.playthroughId !== activePlaythrough?.id) throw error(404, 'Partido no encontrado');
  if (fx.status !== 'played') throw redirect(303, `/match/${fx.id}`);

  const od = (fx.matchOutcomeData ?? {}) as {
    events?: StoredEvent[];
    arcade?: { config: arcade.ArcadeConfig; inputLog: string; commands?: arcade.ArcadeCommand[] };
  };
  const header = { homeName: fx.homeName, awayName: fx.awayName, homeScore: fx.homeScore ?? 0, awayScore: fx.awayScore ?? 0 };

  // Replays only re-simulate on the engine version that recorded them.
  const replayable = !!od.arcade && od.arcade.config.engineVersion === arcade.ARCADE_ENGINE_VERSION;
  const staleReplay = !!od.arcade && !replayable;
  if (replayable && od.arcade && url.searchParams.get('goals') !== '1') {
    return { kind: 'replay' as const, fixtureId: fx.id, header, config: od.arcade.config, inputLog: od.arcade.inputLog, commands: od.arcade.commands ?? [] };
  }

  const goalsRaw = (od.events ?? []).filter((e) => e.type === 'goal' && !e.disallowed && (e.team === 'home' || e.team === 'away'));
  let config: arcade.ArcadeConfig;
  if (od.arcade) {
    config = { ...od.arcade.config, humanSide: null };
  } else {
    const teams = await loadFixtureTeams(fx.id);
    if (!teams) throw error(409, 'No hay plantillas suficientes para el visionado 2D de este partido.');
    config = { seed: `viewer:${fx.id}`, home: teams.home, away: teams.away, humanSide: null, difficulty: 'normal', halfSeconds: 180 };
  }
  const ids = goalsRaw.map((g) => g.player_id).filter((x): x is string => Boolean(x));
  const names = ids.length
    ? await db.select({ id: players.id, firstName: players.firstName, lastName: players.lastName }).from(players).where(inArray(players.id, ids))
    : [];
  const nameById = new Map(names.map((n) => [n.id, `${n.firstName} ${n.lastName}`.trim()]));
  const onPitch = new Set([...config.home.players, ...config.away.players].map((p) => p.id));
  const running = { home: 0, away: 0 };
  const goals = goalsRaw
    .slice()
    .sort((a, b) => a.minute - b.minute)
    .map((g) => {
      const side = g.team as 'home' | 'away';
      const scoreBefore = { ...running };
      running[side]++;
      return {
        minute: g.minute,
        side,
        scoreBefore,
        scorerId: g.player_id && onPitch.has(g.player_id) ? g.player_id : null,
        // Distant-division sims carry no scorer: label with the team instead.
        scorerName: (g.player_id && nameById.get(g.player_id)) || `Gol del ${side === 'home' ? fx.homeName : fx.awayName}`,
      };
    });
  return { kind: 'goals' as const, fixtureId: fx.id, header, config, goals, staleReplay };
};
