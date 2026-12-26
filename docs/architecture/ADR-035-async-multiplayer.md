# ADR-035: Async multiplayer — public careers, fans and ghost challenges

**Status**: Accepted (implemented on `feature/async-multiplayer`)
**Date**: 2026-12-26
**Related**: ADR-005 (WorldState persistence), ADR-034 (arcade engine + server replay), GDD `design/gdd/async-multiplayer.md`

## Context

The owner wants multiplayer **without limiting how fast anyone progresses**:
every career advances whenever its owner wants. A shared league with
synchronised matchdays (Hattrick-style) would force everyone to one pace.
Each career is its own world (`playthroughs` + per-career clubs/players).

## Decision

1. **No shared calendar.** Multiplayer only *reads* a frozen view of another
   career and writes small, capped effects back. Careers stay single-player.
2. **Opt-in public profile** on `playthroughs` (`is_public`, unique
   `public_code`, `elo_rating`). Private careers can't be visited or challenged.
3. **Fans** (`club_fans`, PK fan×career): one *visita de aficionado* per UTC
   day. A rewarded visit adds `FAN_VISIT_EUR_K` to the latest world snapshot's
   `financial_balance` (same `jsonb_set` path as the transfer market) and
   `+1 clubs.fan_base`. Per-career cap `FAN_DAILY_CAP` rewarded visits/day;
   visitors whose own career has < `MIN_ACTIVE_WEEKS` don't pay out (anti
   alt-account farming). The fan count also adds a capped crowd bonus to the
   career's home ground in arcade matches (`fanCrowdBonus`).
4. **Ghost challenges** (`ghost_challenges`): both XIs are frozen into a full
   `ArcadeConfig`; the challenger plays **away at the target's ground** (their
   crowd/pitch), the target's XI is CPU-driven with the target's formation at a
   fixed difficulty (`GHOST_DIFFICULTY`). Same rules as league arcade: kick-off
   commits, reload = forfeit 3–0, unsubmitted started challenges forfeit after
   match length + 15 min, the server replays input log + commands
   (`runArcade`) to decide the score. No effect on fixtures, fatigue or money.
5. **ELO**: challenger K=32, defender K=16 (their ghost played, not them);
   both rows locked in one transaction; floor 100. Limits: 5 challenges/day,
   1 per rival per day; challenger must be public (so it can be returned).

## Consequences

- Nobody waits for anybody; multiplayer never blocks or paces a career.
- Squad strength differs across divisions; ELO absorbs it and profiles show
  the XI average so players choose rivals knowingly. "Equalised squads" mode
  is deferred until playtests show it's needed.
- Replays are engine-versioned like ADR-034 (`engineVersion` in the config).
- Live 1v1 (two humans, lockstep over Socket.IO) and an async online cup are
  the next layers; they reuse the same frozen-config + replay validation.
- Migration `0045_community.sql` was hand-written: drizzle-kit can't load the
  schema (`.js` import specifiers), so no `0045_snapshot.json` was generated.
