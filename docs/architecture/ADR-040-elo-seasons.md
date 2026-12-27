# ADR-040: Monthly ELO seasons

**Status**: Accepted (implemented on `feature/async-multiplayer`)
**Date**: 2026-12-27
**Related**: ADR-035 (ghost challenges + ELO), ADR-037 (bots), ADR-038 (cup — same tick pattern), GDD `design/gdd/async-multiplayer.md` §Temporadas

## Context

ELO from ghost challenges only grows apart over time: early players lock the
top and newcomers have no realistic target. A recurring reset gives everyone a
fresh race each month without a shared game calendar.

## Decision

1. **Tables** `elo_seasons(number, starts_at, ends_at, state)` and
   `elo_season_results(season_id, playthrough_id, rank, elo, prize_k)`.
2. **Season = one UTC calendar month.** Season #1 is created lazily for the
   current month. After downtime, skipped months are not replayed: the next
   season is always the current month.
3. **Close** (`seasonTick`, one transaction, advisory lock 4242040; runs from
   the bots loop and non-blocking on `/ranking` loads): record the top 10
   public careers, credit 50/30/20 k€ to the podium (same money path as cup
   and fan visits), then **soft reset every career**:
   `elo' = round(1000 + (elo − 1000) · 0.5)` — order is kept, gaps halve.
4. Results feed the `/ranking` season header + past podiums and a "Temporadas
   de ranking" list on each public profile.
5. Ops/testing: `pnpm -F @smt/web bots season-finish` force-closes now.

## Consequences

- No cron needed; a season closes on the first tick after month end.
- Bots compete and can take podium prizes (they are real careers, ADR-037).
- Tuning in `apps/web/src/lib/server/elo-season.ts`: `SEASON_PRIZES_K`,
  `SEASON_RESET_KEEP` (0 = full reset, 1 = none), `SEASON_TOP_RECORDED`.
