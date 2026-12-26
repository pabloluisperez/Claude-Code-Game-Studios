/** Test fixtures for the arcade engine: synthetic teams of a given quality. */
import type { ArcadeConfig, ArcadePlayerInput, ArcadeRole, ArcadeTeamInput } from '../../src/sim/arcade/index.js';

const ROLES: ArcadeRole[] = ['GK', 'DEF', 'DEF', 'DEF', 'DEF', 'MID', 'MID', 'MID', 'MID', 'FWD', 'FWD'];

export function makePlayer(id: string, role: ArcadeRole, q: number, over: Partial<ArcadePlayerInput> = {}): ArcadePlayerInput {
  return {
    id, name: id, number: 1, role,
    skill: q, fitness: 90, morale: 60, form: 60,
    velocidad: q, resistencia: q, agresividad: 50, calidad: q,
    ...over,
  };
}

export function makeTeam(prefix: string, q: number, over: Partial<ArcadePlayerInput> = {}): ArcadeTeamInput {
  return {
    clubId: prefix, name: prefix, shortName: prefix.slice(0, 3).toUpperCase(),
    kitPrimary: '#c00', kitSecondary: '#fff', formation: '4-4-2',
    players: ROLES.map((r, i) => ({ ...makePlayer(`${prefix}-${i}`, r, q, over), number: i + 1 })),
  };
}

export function makeConfig(seed: string, homeQ: number, awayQ: number, over: Partial<ArcadeConfig> = {}): ArcadeConfig {
  return {
    seed, home: makeTeam('home', homeQ), away: makeTeam('away', awayQ),
    humanSide: null, difficulty: 'normal', halfSeconds: 180, ...over,
  };
}
