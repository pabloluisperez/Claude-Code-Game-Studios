CREATE TYPE "public"."division" AS ENUM('fifth', 'fourth', 'third', 'second', 'first');--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"username" text NOT NULL,
	"is_bot" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deletion_requested_at" timestamp with time zone,
	CONSTRAINT "users_email_unique" UNIQUE("email"),
	CONSTRAINT "users_username_unique" UNIQUE("username")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "clubs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"manager_id" uuid,
	"name" text NOT NULL,
	"city" text NOT NULL,
	"division" "division" DEFAULT 'fifth' NOT NULL,
	"tier" integer DEFAULT 5 NOT NULL,
	"group_index" integer DEFAULT 0 NOT NULL,
	"strength_rating" integer DEFAULT 30 NOT NULL,
	"prestige" integer DEFAULT 1 NOT NULL,
	"budget" integer DEFAULT 10000 NOT NULL,
	"fan_base" integer DEFAULT 500 NOT NULL,
	"city_tier" integer DEFAULT 1 NOT NULL,
	"current_season" integer DEFAULT 1 NOT NULL,
	"kit_primary_color" text DEFAULT '#1e3a8a' NOT NULL,
	"kit_secondary_color" text DEFAULT '#f8fafc' NOT NULL,
	"season_ticket_price_eur" integer DEFAULT 35 NOT NULL,
	"season_ticket_holders" integer DEFAULT 100 NOT NULL,
	"last_season_ticket_paid_season" integer DEFAULT 0 NOT NULL,
	"boards_capacity" integer DEFAULT 4 NOT NULL,
	"season_ticket_price_locked_season" integer DEFAULT 0 NOT NULL,
	"season_ticket_holders_collected" integer DEFAULT 0 NOT NULL,
	"starting_lineup_player_ids" jsonb,
	"preferred_formation" text DEFAULT '4-4-2' NOT NULL,
	"merch_scarf_price" integer DEFAULT 15 NOT NULL,
	"merch_scarf_stock" integer DEFAULT 0 NOT NULL,
	"merch_cap_price" integer DEFAULT 12 NOT NULL,
	"merch_cap_stock" integer DEFAULT 0 NOT NULL,
	"merch_shirt_price" integer DEFAULT 40 NOT NULL,
	"merch_shirt_stock" integer DEFAULT 0 NOT NULL,
	"concession_food_price" integer DEFAULT 4 NOT NULL,
	"concession_soda_price" integer DEFAULT 3 NOT NULL,
	"concession_beer_price" integer DEFAULT 5 NOT NULL,
	"concession_water_price" integer DEFAULT 2 NOT NULL,
	"merch_scarf_mfg_qty" integer DEFAULT 0 NOT NULL,
	"merch_scarf_mfg_weeks_left" integer DEFAULT 0 NOT NULL,
	"merch_scarf_unit_cost" integer DEFAULT 6 NOT NULL,
	"merch_cap_mfg_qty" integer DEFAULT 0 NOT NULL,
	"merch_cap_mfg_weeks_left" integer DEFAULT 0 NOT NULL,
	"merch_cap_unit_cost" integer DEFAULT 5 NOT NULL,
	"merch_shirt_mfg_qty" integer DEFAULT 0 NOT NULL,
	"merch_shirt_mfg_weeks_left" integer DEFAULT 0 NOT NULL,
	"merch_shirt_unit_cost" integer DEFAULT 18 NOT NULL,
	"default_match_instruction" text DEFAULT 'HOLD_SHAPE' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "playthroughs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"club_id" uuid NOT NULL,
	"current_week" integer DEFAULT 0 NOT NULL,
	"is_public" boolean DEFAULT false NOT NULL,
	"public_code" text,
	"elo_rating" integer DEFAULT 1000 NOT NULL,
	"current_day_of_season" integer DEFAULT 0 NOT NULL,
	"training_intensity" integer DEFAULT 50 NOT NULL,
	"advance_resume_day" integer DEFAULT 0 NOT NULL,
	"tier_history" jsonb,
	"transfer_window_open" boolean DEFAULT false NOT NULL,
	"last_tick_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "playthroughs_public_code_unique" UNIQUE("public_code")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "world_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"playthrough_id" uuid NOT NULL,
	"week" integer NOT NULL,
	"world_state" jsonb NOT NULL,
	"delayed_effects_buffer" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"cascade_log" jsonb,
	"threshold_crossings" jsonb,
	"seed_state" text,
	"stadium_upgrade_count" integer DEFAULT 0 NOT NULL,
	"training_facility_level" integer DEFAULT 0 NOT NULL,
	"youth_academy_level" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "players" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"club_id" uuid NOT NULL,
	"playthrough_id" uuid NOT NULL,
	"first_name" text NOT NULL,
	"last_name" text NOT NULL,
	"nationality" text DEFAULT 'ES' NOT NULL,
	"birth_week" integer NOT NULL,
	"position" text NOT NULL,
	"skill" integer NOT NULL,
	"fitness" integer DEFAULT 90 NOT NULL,
	"morale" integer DEFAULT 60 NOT NULL,
	"form" integer DEFAULT 60 NOT NULL,
	"stamina" integer DEFAULT 75 NOT NULL,
	"velocidad" integer DEFAULT 50 NOT NULL,
	"resistencia" integer DEFAULT 50 NOT NULL,
	"agresividad" integer DEFAULT 50 NOT NULL,
	"calidad" integer DEFAULT 50 NOT NULL,
	"reflexes" integer,
	"handling" integer,
	"kicking" integer,
	"strength" integer,
	"tackling" integer,
	"positioning" integer,
	"passing" integer,
	"vision" integer,
	"work_rate" integer,
	"speed" integer,
	"finishing" integer,
	"dribbling" integer,
	"potential_ceiling" integer,
	"salary_eur_k" integer NOT NULL,
	"contract_start_week" integer NOT NULL,
	"contract_end_week" integer NOT NULL,
	"contract_status" text DEFAULT 'in_contract' NOT NULL,
	"weeks_unsigned" integer DEFAULT 0 NOT NULL,
	"wage_expectation_eur_k_week" integer DEFAULT 5 NOT NULL,
	"transfer_listed" boolean DEFAULT false NOT NULL,
	"training_focus" text,
	"prev_attrs" jsonb,
	"availability" text DEFAULT 'available' NOT NULL,
	"injured_until_week" integer,
	"suspended_matches_remaining" integer,
	"yellow_cards_season" integer DEFAULT 0 NOT NULL,
	"recent_ratings" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"traits" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "divisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"league_id" uuid NOT NULL,
	"tier" integer NOT NULL,
	"group_index" integer DEFAULT 0 NOT NULL,
	"name" text NOT NULL,
	"club_count" integer DEFAULT 20 NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "leagues" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"playthrough_id" uuid NOT NULL,
	"name" text NOT NULL,
	"country" text DEFAULT 'ES' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "seasons" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"league_id" uuid NOT NULL,
	"division_id" uuid NOT NULL,
	"season_number" integer NOT NULL,
	"status" text DEFAULT 'upcoming' NOT NULL,
	"start_week" integer NOT NULL,
	"end_week" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "fixtures" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"season_id" uuid NOT NULL,
	"division_id" uuid NOT NULL,
	"home_club_id" uuid NOT NULL,
	"away_club_id" uuid NOT NULL,
	"week" integer NOT NULL,
	"matchday" integer NOT NULL,
	"status" text DEFAULT 'scheduled' NOT NULL,
	"home_score" integer,
	"away_score" integer,
	"match_outcome_data" jsonb,
	"played_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "standings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"season_id" uuid NOT NULL,
	"division_id" uuid NOT NULL,
	"club_id" uuid NOT NULL,
	"played" integer DEFAULT 0 NOT NULL,
	"wins" integer DEFAULT 0 NOT NULL,
	"draws" integer DEFAULT 0 NOT NULL,
	"losses" integer DEFAULT 0 NOT NULL,
	"goals_for" integer DEFAULT 0 NOT NULL,
	"goals_against" integer DEFAULT 0 NOT NULL,
	"points" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "standings_club_per_season_div" UNIQUE("season_id","division_id","club_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "match_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"playthrough_id" uuid NOT NULL,
	"fixture_id" uuid NOT NULL,
	"current_tick" integer DEFAULT 0 NOT NULL,
	"events_accumulated" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"current_lineup_home" jsonb NOT NULL,
	"current_lineup_away" jsonb NOT NULL,
	"home_momentum" real DEFAULT 50 NOT NULL,
	"substitutions_used" integer DEFAULT 0 NOT NULL,
	"away_substitutions_used" integer DEFAULT 0 NOT NULL,
	"yellow_cards_by_player_id" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"current_formation_home" text NOT NULL,
	"current_formation_away" text NOT NULL,
	"active_instruction_home" text,
	"active_instruction_away" text,
	"prng_state" text NOT NULL,
	"state" text DEFAULT 'pre_match' NOT NULL,
	"timeout_job_id" text,
	"seed" text NOT NULL,
	"player_club_side" text NOT NULL,
	"player_club_id" uuid NOT NULL,
	"pre_match_snapshot" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "sponsors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"playthrough_id" uuid NOT NULL,
	"club_id" uuid NOT NULL,
	"name" text NOT NULL,
	"slot" text DEFAULT 'kit' NOT NULL,
	"tier" integer NOT NULL,
	"weekly_eur_k" integer NOT NULL,
	"quality_contribution" integer NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"cancellation_reason" text,
	"started_week" integer NOT NULL,
	"ends_week" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "manager_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"playthrough_id" uuid NOT NULL,
	"name" text NOT NULL,
	"skills" jsonb NOT NULL,
	"fan_loyalty" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "manager_profiles_playthrough_id_unique" UNIQUE("playthrough_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "skill_xp_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"playthrough_id" uuid NOT NULL,
	"week" integer NOT NULL,
	"season" integer NOT NULL,
	"skill_id" text NOT NULL,
	"xp_granted" integer NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "staff" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"playthrough_id" uuid NOT NULL,
	"club_id" uuid NOT NULL,
	"role" text NOT NULL,
	"quality_tier" integer DEFAULT 1 NOT NULL,
	"weekly_eur_k" integer NOT NULL,
	"name" text NOT NULL,
	"hired_week" integer NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "staff_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"playthrough_id" uuid NOT NULL,
	"staff_id" uuid NOT NULL,
	"week" integer NOT NULL,
	"season" integer NOT NULL,
	"priority" text NOT NULL,
	"template_key" text NOT NULL,
	"content" text NOT NULL,
	"is_read" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "calendar_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"playthrough_id" uuid NOT NULL,
	"week" integer NOT NULL,
	"scheduled_day_of_season" integer,
	"season" integer NOT NULL,
	"type" text NOT NULL,
	"priority" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"consumed" boolean DEFAULT false NOT NULL,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "career_milestones" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"playthrough_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"label" text NOT NULL,
	"description" text NOT NULL,
	"icon" text NOT NULL,
	"week" integer NOT NULL,
	"unlocked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "tv_contracts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"playthrough_id" uuid NOT NULL,
	"season" integer NOT NULL,
	"tier" text NOT NULL,
	"duration_seasons" integer NOT NULL,
	"season_in_contract" integer DEFAULT 1 NOT NULL,
	"weekly_rate_eur_k" numeric(10, 2) NOT NULL,
	"division_at_signing" text NOT NULL,
	"status" text DEFAULT 'NONE' NOT NULL,
	"signed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"cancelled_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tv_contracts_playthrough_season_unique" UNIQUE("playthrough_id","season")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "stadium_upgrade_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"club_id" uuid NOT NULL,
	"item_slug" text NOT NULL,
	"track" text NOT NULL,
	"tier" integer NOT NULL,
	"status" text NOT NULL,
	"cost_paid_eur_k" integer NOT NULL,
	"duration_weeks" integer NOT NULL,
	"weeks_remaining" integer,
	"director_skill_snapshot" integer,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ai_club_window_state" (
	"club_id" uuid NOT NULL,
	"window_id" uuid NOT NULL,
	"bargain_factor" real NOT NULL,
	"transfer_budget_used_eur_k" integer DEFAULT 0 NOT NULL,
	"rotation_completed" boolean DEFAULT false NOT NULL,
	CONSTRAINT "ai_club_window_state_club_id_window_id_pk" PRIMARY KEY("club_id","window_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "player_buyer_rejections" (
	"player_id" uuid NOT NULL,
	"buyer_club_id" uuid NOT NULL,
	"window_id" uuid NOT NULL,
	"reason" text NOT NULL,
	CONSTRAINT "player_buyer_rejections_player_id_buyer_club_id_window_id_pk" PRIMARY KEY("player_id","buyer_club_id","window_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "saved_searches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"club_id" uuid NOT NULL,
	"name" text NOT NULL,
	"filters_json" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "scouting_actions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"club_id" uuid NOT NULL,
	"player_id" uuid NOT NULL,
	"window_id" uuid NOT NULL,
	"action_type" text NOT NULL,
	"cost_paid_eur_k" integer NOT NULL,
	"initiated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completes_at_week" integer NOT NULL,
	"completed_at" timestamp with time zone,
	"refunded_eur_k" integer,
	"status" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "scouting_market_window_status" (
	"window_id" uuid PRIMARY KEY NOT NULL,
	"rotation_started_at" timestamp with time zone,
	"rotation_completed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "transfer_offers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"buyer_club_id" uuid NOT NULL,
	"seller_club_id" uuid,
	"player_id" uuid NOT NULL,
	"window_id" uuid NOT NULL,
	"fee_eur_k" integer NOT NULL,
	"wage_offer_eur_k_week" integer NOT NULL,
	"contract_weeks" integer NOT NULL,
	"status" text NOT NULL,
	"counter_offer_eur_k" integer,
	"bid_number" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "club_fans" (
	"fan_user_id" uuid NOT NULL,
	"playthrough_id" uuid NOT NULL,
	"last_visit_day" date,
	"last_visit_rewarded" boolean DEFAULT false NOT NULL,
	"visit_days" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "club_fans_fan_user_id_playthrough_id_pk" PRIMARY KEY("fan_user_id","playthrough_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ghost_challenges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"challenger_playthrough_id" uuid NOT NULL,
	"target_playthrough_id" uuid NOT NULL,
	"config" jsonb NOT NULL,
	"state" text DEFAULT 'ready' NOT NULL,
	"home_score" integer,
	"away_score" integer,
	"input_log" text,
	"commands" jsonb,
	"elo_delta" integer,
	"defender_elo_delta" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "live_matches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"host_user_id" uuid NOT NULL,
	"host_playthrough_id" uuid NOT NULL,
	"guest_user_id" uuid,
	"guest_playthrough_id" uuid,
	"invited_user_id" uuid,
	"length_minutes" integer DEFAULT 4 NOT NULL,
	"config" jsonb,
	"state" text DEFAULT 'waiting' NOT NULL,
	"home_log" text,
	"away_log" text,
	"home_score" integer,
	"away_score" integer,
	"forfeit_side" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	CONSTRAINT "live_matches_code_unique" UNIQUE("code")
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "clubs" ADD CONSTRAINT "clubs_manager_id_users_id_fk" FOREIGN KEY ("manager_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "playthroughs" ADD CONSTRAINT "playthroughs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "playthroughs" ADD CONSTRAINT "playthroughs_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "world_snapshots" ADD CONSTRAINT "world_snapshots_playthrough_id_playthroughs_id_fk" FOREIGN KEY ("playthrough_id") REFERENCES "public"."playthroughs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "players" ADD CONSTRAINT "players_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "players" ADD CONSTRAINT "players_playthrough_id_playthroughs_id_fk" FOREIGN KEY ("playthrough_id") REFERENCES "public"."playthroughs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "divisions" ADD CONSTRAINT "divisions_league_id_leagues_id_fk" FOREIGN KEY ("league_id") REFERENCES "public"."leagues"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "leagues" ADD CONSTRAINT "leagues_playthrough_id_playthroughs_id_fk" FOREIGN KEY ("playthrough_id") REFERENCES "public"."playthroughs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "seasons" ADD CONSTRAINT "seasons_league_id_leagues_id_fk" FOREIGN KEY ("league_id") REFERENCES "public"."leagues"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "seasons" ADD CONSTRAINT "seasons_division_id_divisions_id_fk" FOREIGN KEY ("division_id") REFERENCES "public"."divisions"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "fixtures" ADD CONSTRAINT "fixtures_season_id_seasons_id_fk" FOREIGN KEY ("season_id") REFERENCES "public"."seasons"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "fixtures" ADD CONSTRAINT "fixtures_division_id_divisions_id_fk" FOREIGN KEY ("division_id") REFERENCES "public"."divisions"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "fixtures" ADD CONSTRAINT "fixtures_home_club_id_clubs_id_fk" FOREIGN KEY ("home_club_id") REFERENCES "public"."clubs"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "fixtures" ADD CONSTRAINT "fixtures_away_club_id_clubs_id_fk" FOREIGN KEY ("away_club_id") REFERENCES "public"."clubs"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "standings" ADD CONSTRAINT "standings_season_id_seasons_id_fk" FOREIGN KEY ("season_id") REFERENCES "public"."seasons"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "standings" ADD CONSTRAINT "standings_division_id_divisions_id_fk" FOREIGN KEY ("division_id") REFERENCES "public"."divisions"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "standings" ADD CONSTRAINT "standings_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "match_sessions" ADD CONSTRAINT "match_sessions_playthrough_id_playthroughs_id_fk" FOREIGN KEY ("playthrough_id") REFERENCES "public"."playthroughs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "match_sessions" ADD CONSTRAINT "match_sessions_fixture_id_fixtures_id_fk" FOREIGN KEY ("fixture_id") REFERENCES "public"."fixtures"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "match_sessions" ADD CONSTRAINT "match_sessions_player_club_id_clubs_id_fk" FOREIGN KEY ("player_club_id") REFERENCES "public"."clubs"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "sponsors" ADD CONSTRAINT "sponsors_playthrough_id_playthroughs_id_fk" FOREIGN KEY ("playthrough_id") REFERENCES "public"."playthroughs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "sponsors" ADD CONSTRAINT "sponsors_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "manager_profiles" ADD CONSTRAINT "manager_profiles_playthrough_id_playthroughs_id_fk" FOREIGN KEY ("playthrough_id") REFERENCES "public"."playthroughs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "skill_xp_events" ADD CONSTRAINT "skill_xp_events_playthrough_id_playthroughs_id_fk" FOREIGN KEY ("playthrough_id") REFERENCES "public"."playthroughs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "staff" ADD CONSTRAINT "staff_playthrough_id_playthroughs_id_fk" FOREIGN KEY ("playthrough_id") REFERENCES "public"."playthroughs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "staff" ADD CONSTRAINT "staff_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "staff_messages" ADD CONSTRAINT "staff_messages_playthrough_id_playthroughs_id_fk" FOREIGN KEY ("playthrough_id") REFERENCES "public"."playthroughs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "staff_messages" ADD CONSTRAINT "staff_messages_staff_id_staff_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_playthrough_id_playthroughs_id_fk" FOREIGN KEY ("playthrough_id") REFERENCES "public"."playthroughs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "career_milestones" ADD CONSTRAINT "career_milestones_playthrough_id_playthroughs_id_fk" FOREIGN KEY ("playthrough_id") REFERENCES "public"."playthroughs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "tv_contracts" ADD CONSTRAINT "tv_contracts_playthrough_id_playthroughs_id_fk" FOREIGN KEY ("playthrough_id") REFERENCES "public"."playthroughs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "stadium_upgrade_items" ADD CONSTRAINT "stadium_upgrade_items_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "ai_club_window_state" ADD CONSTRAINT "ai_club_window_state_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "player_buyer_rejections" ADD CONSTRAINT "player_buyer_rejections_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "player_buyer_rejections" ADD CONSTRAINT "player_buyer_rejections_buyer_club_id_clubs_id_fk" FOREIGN KEY ("buyer_club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "saved_searches" ADD CONSTRAINT "saved_searches_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "scouting_actions" ADD CONSTRAINT "scouting_actions_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "scouting_actions" ADD CONSTRAINT "scouting_actions_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "transfer_offers" ADD CONSTRAINT "transfer_offers_buyer_club_id_clubs_id_fk" FOREIGN KEY ("buyer_club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "transfer_offers" ADD CONSTRAINT "transfer_offers_seller_club_id_clubs_id_fk" FOREIGN KEY ("seller_club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "transfer_offers" ADD CONSTRAINT "transfer_offers_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "club_fans" ADD CONSTRAINT "club_fans_fan_user_id_users_id_fk" FOREIGN KEY ("fan_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "club_fans" ADD CONSTRAINT "club_fans_playthrough_id_playthroughs_id_fk" FOREIGN KEY ("playthrough_id") REFERENCES "public"."playthroughs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "ghost_challenges" ADD CONSTRAINT "ghost_challenges_challenger_playthrough_id_playthroughs_id_fk" FOREIGN KEY ("challenger_playthrough_id") REFERENCES "public"."playthroughs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "ghost_challenges" ADD CONSTRAINT "ghost_challenges_target_playthrough_id_playthroughs_id_fk" FOREIGN KEY ("target_playthrough_id") REFERENCES "public"."playthroughs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "live_matches" ADD CONSTRAINT "live_matches_host_user_id_users_id_fk" FOREIGN KEY ("host_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "live_matches" ADD CONSTRAINT "live_matches_host_playthrough_id_playthroughs_id_fk" FOREIGN KEY ("host_playthrough_id") REFERENCES "public"."playthroughs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "live_matches" ADD CONSTRAINT "live_matches_guest_user_id_users_id_fk" FOREIGN KEY ("guest_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "live_matches" ADD CONSTRAINT "live_matches_guest_playthrough_id_playthroughs_id_fk" FOREIGN KEY ("guest_playthrough_id") REFERENCES "public"."playthroughs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "live_matches" ADD CONSTRAINT "live_matches_invited_user_id_users_id_fk" FOREIGN KEY ("invited_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "world_snapshots_playthrough_week" ON "world_snapshots" USING btree ("playthrough_id","week");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "players_by_club" ON "players" USING btree ("playthrough_id","club_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "players_by_playthrough" ON "players" USING btree ("playthrough_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "fixtures_season_week_home" ON "fixtures" USING btree ("season_id","week","home_club_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "match_sessions_active_playthrough" ON "match_sessions" USING btree ("playthrough_id") WHERE "match_sessions"."state" NOT IN ('completed', 'archived', 'failed');--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "match_sessions_by_playthrough_created" ON "match_sessions" USING btree ("playthrough_id","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sponsors_club_status" ON "sponsors" USING btree ("playthrough_id","club_id","status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "staff_club_status" ON "staff" USING btree ("playthrough_id","club_id","status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "staff_messages_week" ON "staff_messages" USING btree ("playthrough_id","week");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "calendar_events_pending_week" ON "calendar_events" USING btree ("playthrough_id","week","status");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "career_milestones_pt_kind" ON "career_milestones" USING btree ("playthrough_id","kind");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "tv_contracts_playthrough_status" ON "tv_contracts" USING btree ("playthrough_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_saved_search_club_name" ON "saved_searches" USING btree ("club_id","name");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_scout_window_club" ON "scouting_actions" USING btree ("window_id","club_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_scout_pending" ON "scouting_actions" USING btree ("status","completes_at_week");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_offers_buyer_window" ON "transfer_offers" USING btree ("buyer_club_id","window_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_offers_player_window" ON "transfer_offers" USING btree ("player_id","window_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "club_fans_by_target_day" ON "club_fans" USING btree ("playthrough_id","last_visit_day");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ghost_challenges_by_challenger" ON "ghost_challenges" USING btree ("challenger_playthrough_id","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ghost_challenges_by_target" ON "ghost_challenges" USING btree ("target_playthrough_id","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "live_matches_by_host" ON "live_matches" USING btree ("host_user_id","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "live_matches_by_guest" ON "live_matches" USING btree ("guest_user_id","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "live_matches_by_invited" ON "live_matches" USING btree ("invited_user_id","state");