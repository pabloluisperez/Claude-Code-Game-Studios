/**
 * "Primeros pasos" checklist (dashboard). Each step is derived from real game
 * state, so it ticks itself when the player does the thing — no extra table.
 */
import { db, clubs, fixtures, playthroughs, clubFans, ghostChallenges, stadiumUpgradeItems, eq, and, or, sql } from '@smt/db';

export interface OnboardingStep {
  key: string;
  title: string;
  hint: string;
  href: string;
  cta: string;
  done: boolean;
}

/** Pure: ordered steps from the facts (unit-tested). */
export function buildSteps(f: {
  lineupSet: boolean;
  advanced: boolean;
  matchPlayed: boolean;
  isPublic: boolean;
  visitedClub: boolean;
  challenged: boolean;
  stadiumStarted: boolean;
}): OnboardingStep[] {
  return [
    { key: 'lineup', title: 'Elige tu once', hint: 'Revisa la plantilla y coloca a tus titulares en la alineación.', href: '/lineup', cta: 'Alineación', done: f.lineupSet },
    { key: 'advance', title: 'Avanza el calendario', hint: 'El juego avanza cuando tú quieres: pulsa «Avanzar semana» en el panel para llegar al siguiente partido.', href: '/dashboard#avanzar', cta: 'Ir al botón', done: f.advanced },
    { key: 'match', title: 'Juega tu primer partido', hint: 'El día de partido puedes jugarlo tú mismo (modo arcade) o dejar que se simule.', href: '/dashboard', cta: 'Panel', done: f.matchPlayed },
    { key: 'public', title: 'Haz pública tu carrera', hint: 'En Comunidad, activa «carrera pública» para que otros te visiten, se hagan aficionados y te reten.', href: '/comunidad', cta: 'Comunidad', done: f.isPublic },
    { key: 'visit', title: 'Visita otro club', hint: 'Hazte aficionado de otro manager: una visita al día le da dinero y aficionados a su club.', href: '/comunidad', cta: 'Buscar clubes', done: f.visitedClub },
    { key: 'challenge', title: 'Reta a un rival', hint: 'Juega en el campo de otro manager contra su once. Ganar sube tu ELO del ranking.', href: '/comunidad', cta: 'Retar', done: f.challenged },
    { key: 'stadium', title: 'Mejora tu estadio', hint: 'Las obras tardan semanas: empieza pronto para atraer más público e ingresos.', href: '/stadium', cta: 'Estadio', done: f.stadiumStarted },
  ];
}

export async function onboardingSteps(userId: string, playthroughId: string, clubId: string): Promise<OnboardingStep[]> {
  const one = sql<number>`1`;
  const [[club], [pt], [played], [fan], [ch], [obra]] = await Promise.all([
    db.select({ lineup: clubs.startingLineupPlayerIds }).from(clubs).where(eq(clubs.id, clubId)).limit(1),
    db.select({ isPublic: playthroughs.isPublic, day: playthroughs.currentDayOfSeason }).from(playthroughs).where(eq(playthroughs.id, playthroughId)).limit(1),
    db.select({ x: one }).from(fixtures).where(and(eq(fixtures.status, 'played'), or(eq(fixtures.homeClubId, clubId), eq(fixtures.awayClubId, clubId)))).limit(1),
    db.select({ x: one }).from(clubFans).where(eq(clubFans.fanUserId, userId)).limit(1),
    db.select({ x: one }).from(ghostChallenges).where(eq(ghostChallenges.challengerPlaythroughId, playthroughId)).limit(1),
    db.select({ x: one }).from(stadiumUpgradeItems).where(eq(stadiumUpgradeItems.clubId, clubId)).limit(1),
  ]);
  return buildSteps({
    lineupSet: Array.isArray(club?.lineup) && club.lineup.length > 0,
    advanced: (pt?.day ?? 0) > 0 || Boolean(played),
    matchPlayed: Boolean(played),
    isPublic: Boolean(pt?.isPublic),
    visitedClub: Boolean(fan),
    challenged: Boolean(ch),
    stadiumStarted: Boolean(obra),
  });
}
