# ADR-038: Copa Comunidad — async knockout cup on top of ghost challenges

**Status**: Accepted (implemented on `feature/async-multiplayer`)
**Date**: 2026-12-26
**Related**: ADR-035 (ghost challenges), ADR-037 (bots), GDD `design/gdd/async-multiplayer.md` §Copa

## Context

Third async layer: a recurring competition between managers that nobody has
to wait for, built without a shared calendar.

## Decision

1. **Tables** `cups`, `cup_entries`, `cup_ties`; `ghost_challenges.cup_tie_id`.
2. **Format**: 8 public careers (week ≥ 1), first come first served, seeded by
   ELO into a standard bracket (1 and 2 only meet in the final). An open cup
   also starts after 24 h with ≥ 4 entrants (largest power of two).
3. **Ties = two ghost-challenge legs** reusing ADR-035 end to end (frozen XIs,
   away at the rival's ground, server replay): no new match code. Cup legs
   skip the daily limits and **don't change ELO**. Aggregate score, then a
   penalty shoot-out seeded by the tie id (deterministic, auditable).
4. **Deadlines instead of waiting**: 48 h per round; when it passes, every
   missing leg is played by the *assistant* (human-proxy bot, skill 0.45) so
   the cup always progresses. `cupTick` runs from the bots loop and (non-
   blocking) on cup page loads, serialised with a Postgres advisory lock.
   Settling a cup leg calls `resolveTie` (dynamic import to avoid a cycle);
   a finished round opens the next, the final crowns the champion.
5. **Stakes**: trophy (palmarés) + 20 k€ to the champion's career — small
   next to league income, same money path as the transfer market.
6. Bots sign up and play their legs, so editions fill at launch.

## Consequences

- A cup edition lasts ≤ 6 days (3 rounds × 48 h) even with absent players.
- An abandoned started leg is a 0–3 forfeit (same rule as challenges).
- If a lineup is unavailable when a leg is created, that leg is retried by the
  assistant at the deadline; persistent unavailability leaves the tie open
  (edge case, logged for now).
