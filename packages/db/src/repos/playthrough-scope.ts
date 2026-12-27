/**
 * Career (playthrough) scoping helpers.
 *
 * Every career owns its own world: leagues(playthrough_id) → seasons →
 * fixtures / standings. `clubs` has no playthrough_id — a club belongs to the
 * career whose standings it appears in (each club is in exactly one career).
 * Any query that filters clubs/fixtures by tier, week, status… instead of by
 * id MUST add one of these, or it leaks across careers.
 */
import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';

/** Subquery: ids of every season (any status) of a career's world. */
export function playthroughSeasonIds(playthroughId: string): SQL {
  return sql`(SELECT s.id FROM seasons s JOIN leagues l ON l.id = s.league_id WHERE l.playthrough_id = ${playthroughId})`;
}

/** `col IN (seasons of the career)` — e.g. `inPlaythroughSeasons(fixtures.seasonId, id)`. */
export function inPlaythroughSeasons(col: SQLWrapper, playthroughId: string): SQL {
  return sql`${col} IN ${playthroughSeasonIds(playthroughId)}`;
}

/** `col IN (clubs of the career)` — e.g. `inPlaythroughClubs(clubs.id, id)`. */
export function inPlaythroughClubs(col: SQLWrapper, playthroughId: string): SQL {
  return sql`${col} IN (SELECT st.club_id FROM standings st WHERE st.season_id IN ${playthroughSeasonIds(playthroughId)})`;
}
