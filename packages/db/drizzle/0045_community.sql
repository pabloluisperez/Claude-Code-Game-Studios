ALTER TABLE "playthroughs" ADD COLUMN IF NOT EXISTS "is_public" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "playthroughs" ADD COLUMN IF NOT EXISTS "public_code" text;--> statement-breakpoint
ALTER TABLE "playthroughs" ADD COLUMN IF NOT EXISTS "elo_rating" integer DEFAULT 1000 NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "playthroughs_public_code_unique" ON "playthroughs" ("public_code");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "club_fans" (
	"fan_user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE cascade,
	"playthrough_id" uuid NOT NULL REFERENCES "playthroughs"("id") ON DELETE cascade,
	"last_visit_day" date,
	"last_visit_rewarded" boolean DEFAULT false NOT NULL,
	"visit_days" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "club_fans_fan_user_id_playthrough_id_pk" PRIMARY KEY("fan_user_id","playthrough_id")
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "club_fans_by_target_day" ON "club_fans" ("playthrough_id","last_visit_day");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ghost_challenges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"challenger_playthrough_id" uuid NOT NULL REFERENCES "playthroughs"("id") ON DELETE cascade,
	"target_playthrough_id" uuid NOT NULL REFERENCES "playthroughs"("id") ON DELETE cascade,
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
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ghost_challenges_by_challenger" ON "ghost_challenges" ("challenger_playthrough_id","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ghost_challenges_by_target" ON "ghost_challenges" ("target_playthrough_id","created_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "live_matches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL UNIQUE,
	"host_user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE cascade,
	"host_playthrough_id" uuid NOT NULL REFERENCES "playthroughs"("id") ON DELETE cascade,
	"guest_user_id" uuid REFERENCES "users"("id") ON DELETE cascade,
	"guest_playthrough_id" uuid REFERENCES "playthroughs"("id") ON DELETE cascade,
	"invited_user_id" uuid REFERENCES "users"("id") ON DELETE cascade,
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
	"completed_at" timestamp with time zone
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "live_matches_by_host" ON "live_matches" ("host_user_id","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "live_matches_by_guest" ON "live_matches" ("guest_user_id","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "live_matches_by_invited" ON "live_matches" ("invited_user_id","state");
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "is_bot" boolean DEFAULT false NOT NULL;