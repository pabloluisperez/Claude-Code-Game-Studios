ALTER TABLE "fixtures" DROP CONSTRAINT "fixtures_home_club_id_clubs_id_fk";
--> statement-breakpoint
ALTER TABLE "fixtures" DROP CONSTRAINT "fixtures_away_club_id_clubs_id_fk";
--> statement-breakpoint
ALTER TABLE "match_sessions" DROP CONSTRAINT "match_sessions_player_club_id_clubs_id_fk";
--> statement-breakpoint
ALTER TABLE "clubs" ADD COLUMN "playthrough_id" uuid;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "clubs" ADD CONSTRAINT "clubs_playthrough_id_playthroughs_id_fk" FOREIGN KEY ("playthrough_id") REFERENCES "public"."playthroughs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "fixtures" ADD CONSTRAINT "fixtures_home_club_id_clubs_id_fk" FOREIGN KEY ("home_club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "fixtures" ADD CONSTRAINT "fixtures_away_club_id_clubs_id_fk" FOREIGN KEY ("away_club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "match_sessions" ADD CONSTRAINT "match_sessions_player_club_id_clubs_id_fk" FOREIGN KEY ("player_club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "clubs_by_playthrough" ON "clubs" USING btree ("playthrough_id");--> statement-breakpoint
-- Backfill: a club belongs to the career whose standings list it (or whose
-- playthrough row points at it). Clubs matching neither stay NULL (orphans).
UPDATE "clubs" c SET "playthrough_id" = x.pt
FROM (
  SELECT DISTINCT ON (st.club_id) st.club_id, l.playthrough_id AS pt
  FROM "standings" st JOIN "seasons" s ON s.id = st.season_id JOIN "leagues" l ON l.id = s.league_id
  ORDER BY st.club_id
) x
WHERE c.id = x.club_id AND c.playthrough_id IS NULL;--> statement-breakpoint
UPDATE "clubs" c SET "playthrough_id" = p.id FROM "playthroughs" p WHERE p.club_id = c.id AND c.playthrough_id IS NULL;
