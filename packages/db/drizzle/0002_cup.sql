CREATE TABLE IF NOT EXISTS "cup_entries" (
	"cup_id" uuid NOT NULL,
	"playthrough_id" uuid NOT NULL,
	"seed" integer,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cup_entries_cup_id_playthrough_id_pk" PRIMARY KEY("cup_id","playthrough_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "cup_ties" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cup_id" uuid NOT NULL,
	"round" integer NOT NULL,
	"slot" integer NOT NULL,
	"a_playthrough_id" uuid,
	"b_playthrough_id" uuid,
	"leg_a_id" uuid,
	"leg_b_id" uuid,
	"a_goals" integer,
	"b_goals" integer,
	"penalties" text,
	"winner_playthrough_id" uuid
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "cups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" integer NOT NULL,
	"size" integer DEFAULT 8 NOT NULL,
	"length_minutes" integer DEFAULT 4 NOT NULL,
	"state" text DEFAULT 'open' NOT NULL,
	"round" integer DEFAULT 0 NOT NULL,
	"round_deadline" timestamp with time zone,
	"winner_playthrough_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "ghost_challenges" ADD COLUMN "cup_tie_id" uuid;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "cup_entries" ADD CONSTRAINT "cup_entries_cup_id_cups_id_fk" FOREIGN KEY ("cup_id") REFERENCES "public"."cups"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "cup_entries" ADD CONSTRAINT "cup_entries_playthrough_id_playthroughs_id_fk" FOREIGN KEY ("playthrough_id") REFERENCES "public"."playthroughs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "cup_ties" ADD CONSTRAINT "cup_ties_cup_id_cups_id_fk" FOREIGN KEY ("cup_id") REFERENCES "public"."cups"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "cup_ties" ADD CONSTRAINT "cup_ties_a_playthrough_id_playthroughs_id_fk" FOREIGN KEY ("a_playthrough_id") REFERENCES "public"."playthroughs"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "cup_ties" ADD CONSTRAINT "cup_ties_b_playthrough_id_playthroughs_id_fk" FOREIGN KEY ("b_playthrough_id") REFERENCES "public"."playthroughs"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "cups" ADD CONSTRAINT "cups_winner_playthrough_id_playthroughs_id_fk" FOREIGN KEY ("winner_playthrough_id") REFERENCES "public"."playthroughs"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "cup_ties_by_cup" ON "cup_ties" USING btree ("cup_id","round","slot");