CREATE TABLE IF NOT EXISTS "elo_season_results" (
	"season_id" uuid NOT NULL,
	"playthrough_id" uuid NOT NULL,
	"rank" integer NOT NULL,
	"elo" integer NOT NULL,
	"prize_k" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "elo_season_results_season_id_playthrough_id_pk" PRIMARY KEY("season_id","playthrough_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "elo_seasons" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" integer NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"state" text DEFAULT 'active' NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "elo_seasons_number_unique" UNIQUE("number")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "push_subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"endpoint" text NOT NULL,
	"p256dh" text NOT NULL,
	"auth" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "push_subscriptions_endpoint_unique" UNIQUE("endpoint")
);
--> statement-breakpoint
ALTER TABLE "live_matches" ADD COLUMN "quick" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "live_matches" ADD COLUMN "commands" jsonb;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "elo_season_results" ADD CONSTRAINT "elo_season_results_season_id_elo_seasons_id_fk" FOREIGN KEY ("season_id") REFERENCES "public"."elo_seasons"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "elo_season_results" ADD CONSTRAINT "elo_season_results_playthrough_id_playthroughs_id_fk" FOREIGN KEY ("playthrough_id") REFERENCES "public"."playthroughs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "push_subscriptions" ADD CONSTRAINT "push_subscriptions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
