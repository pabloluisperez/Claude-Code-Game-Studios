CREATE INDEX IF NOT EXISTS "leagues_by_playthrough" ON "leagues" USING btree ("playthrough_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "seasons_by_league" ON "seasons" USING btree ("league_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "fixtures_by_home_club" ON "fixtures" USING btree ("home_club_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "fixtures_by_away_club" ON "fixtures" USING btree ("away_club_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "standings_by_club" ON "standings" USING btree ("club_id");