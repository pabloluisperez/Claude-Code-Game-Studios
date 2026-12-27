/**
 * Async multiplayer (ADR-035): fans (daily visits) and ghost challenges.
 *
 * Careers never share a calendar: a visit or a challenge reads a frozen view
 * of another career and only writes small, capped effects back to it.
 */

import { integer, jsonb, pgTable, primaryKey, text, timestamp, uuid, date, boolean, index } from 'drizzle-orm/pg-core';
import { users } from './users.js';
import { playthroughs } from './playthroughs.js';

/**
 * A user who follows a public career. One row per (fan, career). Each fan can
 * make one rewarded "visita de aficionado" per UTC day — `lastVisitDay` is that
 * day, so the per-career daily cap is a count of rows with lastVisitDay = today.
 */
export const clubFans = pgTable(
  'club_fans',
  {
    fanUserId: uuid('fan_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    playthroughId: uuid('playthrough_id')
      .notNull()
      .references(() => playthroughs.id, { onDelete: 'cascade' }),
    lastVisitDay: date('last_visit_day'),
    /** Whether the visit on lastVisitDay paid out (false when over the daily cap). */
    lastVisitRewarded: boolean('last_visit_rewarded').notNull().default(false),
    visitDays: integer('visit_days').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.fanUserId, t.playthroughId] }),
    byTargetDay: index('club_fans_by_target_day').on(t.playthroughId, t.lastVisitDay),
  }),
);

/**
 * Ghost challenge: the challenger plays an arcade match AWAY at the target's
 * ground against a frozen copy of the target's XI driven by the CPU with the
 * target's tactics. `config` is the full frozen ArcadeConfig; the server
 * replays `inputLog` + `commands` to decide the score (as in ADR-034).
 * state: ready → started → completed | forfeit.
 */
export const ghostChallenges = pgTable(
  'ghost_challenges',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    challengerPlaythroughId: uuid('challenger_playthrough_id')
      .notNull()
      .references(() => playthroughs.id, { onDelete: 'cascade' }),
    targetPlaythroughId: uuid('target_playthrough_id')
      .notNull()
      .references(() => playthroughs.id, { onDelete: 'cascade' }),
    config: jsonb('config').notNull(),
    state: text('state').notNull().default('ready'),
    homeScore: integer('home_score'),
    awayScore: integer('away_score'),
    inputLog: text('input_log'),
    commands: jsonb('commands'),
    /** ELO change applied to the challenger . */
    /** Set for Copa Comunidad legs (no ELO, no daily limits). */
    cupTieId: uuid('cup_tie_id'),
    eloDelta: integer('elo_delta'),
    /** ELO change applied to the defender's career. */
    defenderEloDelta: integer('defender_elo_delta'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (t) => ({
    byChallenger: index('ghost_challenges_by_challenger').on(t.challengerPlaythroughId, t.createdAt),
    byTarget: index('ghost_challenges_by_target').on(t.targetPlaythroughId, t.createdAt),
  }),
);

/**
 * Live 1v1 friendly (ADR-036). The host creates a room (optionally inviting
 * one user); the guest joins; both XIs are frozen into `config` (humanSide
 * 'both', host at home in his stadium). The /live socket namespace relays
 * inputs in lockstep, steps its own engine and stores both input logs + the
 * official score. No effect on either career.
 * state: waiting → ready (guest joined) → playing → completed | abandoned | cancelled.
 */
export const liveMatches = pgTable(
  'live_matches',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: text('code').notNull().unique(),
    hostUserId: uuid('host_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    hostPlaythroughId: uuid('host_playthrough_id')
      .notNull()
      .references(() => playthroughs.id, { onDelete: 'cascade' }),
    guestUserId: uuid('guest_user_id').references(() => users.id, { onDelete: 'cascade' }),
    guestPlaythroughId: uuid('guest_playthrough_id').references(() => playthroughs.id, { onDelete: 'cascade' }),
    /** Only this user may join (invite from a profile); null = anyone with the link. */
    invitedUserId: uuid('invited_user_id').references(() => users.id, { onDelete: 'cascade' }),
    lengthMinutes: integer('length_minutes').notNull().default(4),
    config: jsonb('config'),
    state: text('state').notNull().default('waiting'),
    homeLog: text('home_log'),
    awayLog: text('away_log'),
    homeScore: integer('home_score'),
    awayScore: integer('away_score'),
    forfeitSide: text('forfeit_side'),
    /** Quick-match room ("Buscar rival"): open to the first queued manager. */
    quick: boolean('quick').notNull().default(false),
    /** Subs/tactics commands made during live pauses (ArcadeCommand[] with side+tick), for server replay. */
    commands: jsonb('commands'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (t) => ({
    byHost: index('live_matches_by_host').on(t.hostUserId, t.createdAt),
    byGuest: index('live_matches_by_guest').on(t.guestUserId, t.createdAt),
    byInvited: index('live_matches_by_invited').on(t.invitedUserId, t.state),
  }),
);

/**
 * Copa Comunidad (ADR-038): async knockout cup between public careers.
 * 8 entrants seeded by ELO; each tie = two ghost-challenge legs (each side
 * plays away at the other's ground); round deadline, unplayed legs are
 * auto-played by the assistant bot; aggregate, then penalties (seeded).
 * state: open → running → finished.
 */
export const cups = pgTable('cups', {
  id: uuid('id').primaryKey().defaultRandom(),
  number: integer('number').notNull(),
  size: integer('size').notNull().default(8),
  lengthMinutes: integer('length_minutes').notNull().default(4),
  state: text('state').notNull().default('open'),
  round: integer('round').notNull().default(0),
  roundDeadline: timestamp('round_deadline', { withTimezone: true }),
  winnerPlaythroughId: uuid('winner_playthrough_id').references(() => playthroughs.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  startedAt: timestamp('started_at', { withTimezone: true }),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
});

export const cupEntries = pgTable(
  'cup_entries',
  {
    cupId: uuid('cup_id')
      .notNull()
      .references(() => cups.id, { onDelete: 'cascade' }),
    playthroughId: uuid('playthrough_id')
      .notNull()
      .references(() => playthroughs.id, { onDelete: 'cascade' }),
    seed: integer('seed'),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.cupId, t.playthroughId] }) }),
);

export const cupTies = pgTable(
  'cup_ties',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    cupId: uuid('cup_id')
      .notNull()
      .references(() => cups.id, { onDelete: 'cascade' }),
    round: integer('round').notNull(),
    slot: integer('slot').notNull(),
    aPlaythroughId: uuid('a_playthrough_id').references(() => playthroughs.id, { onDelete: 'set null' }),
    bPlaythroughId: uuid('b_playthrough_id').references(() => playthroughs.id, { onDelete: 'set null' }),
    /** Leg where A plays away at B's ground (A is the challenger). */
    legAId: uuid('leg_a_id'),
    /** Leg where B plays away at A's ground. */
    legBId: uuid('leg_b_id'),
    aGoals: integer('a_goals'),
    bGoals: integer('b_goals'),
    penalties: text('penalties'),
    winnerPlaythroughId: uuid('winner_playthrough_id'),
  },
  (t) => ({ byCup: index('cup_ties_by_cup').on(t.cupId, t.round, t.slot) }),
);

/** Web Push subscriptions (one per browser/device). Dead endpoints (404/410) are deleted on send. */
export const pushSubscriptions = pgTable('push_subscriptions', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  endpoint: text('endpoint').notNull().unique(),
  p256dh: text('p256dh').notNull(),
  auth: text('auth').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Monthly ELO seasons. At `endsAt` the top careers get a prize and a palmarés
 * line, then every ELO is softly reset toward 1000.
 * state: active → finished.
 */
export const eloSeasons = pgTable('elo_seasons', {
  id: uuid('id').primaryKey().defaultRandom(),
  number: integer('number').notNull().unique(),
  startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
  endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
  state: text('state').notNull().default('active'),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
});

export const eloSeasonResults = pgTable(
  'elo_season_results',
  {
    seasonId: uuid('season_id')
      .notNull()
      .references(() => eloSeasons.id, { onDelete: 'cascade' }),
    playthroughId: uuid('playthrough_id')
      .notNull()
      .references(() => playthroughs.id, { onDelete: 'cascade' }),
    rank: integer('rank').notNull(),
    elo: integer('elo').notNull(),
    prizeK: integer('prize_k').notNull().default(0),
  },
  (t) => ({ pk: primaryKey({ columns: [t.seasonId, t.playthroughId] }) }),
);
