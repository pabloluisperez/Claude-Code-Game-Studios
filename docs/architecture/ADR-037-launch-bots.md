# ADR-037: Launch bots — AI managers that keep the community alive

**Status**: Accepted (implemented on `feature/async-multiplayer`)
**Date**: 2026-12-26
**Related**: ADR-035 (async multiplayer), ADR-036 (live 1v1), GDD `design/gdd/async-multiplayer.md` §Launch bots

## Context

At launch the community (ranking, fans, challenges) would be empty, which
makes it feel dead. The owner asked for bots that make activity look real.

## Decision

1. **Bots are real users** (`users.is_bot = true`) with an unusable password
   (login rejects bots explicitly; `verifyPassword` never throws on a
   malformed hash) and **real careers** created through the extracted
   `createCareer` (same path as the /game form). They are public, so they
   appear in rankings and can be visited/challenged like anyone.
2. **Bots only act through player code paths and rules**: `botAdvanceWeek`
   mirrors the dashboard advance (own fixture resolved in manager mode, STOP
   decisions closed with the default), `fanVisit` (daily, capped), and
   `createChallenge/startChallenge/submitChallenge` (daily limits, ELO,
   server replay). Bot challenges are played to the final whistle by the
   human-proxy arcade bot (`arcade.makeArcadeBot`, deterministic per seed),
   so every bot match has a genuine, watchable replay.
3. **Believable rhythm**: stable personality per bot (activity 0.25–0.9,
   play skill 0.2–0.9, active hours in Europe/Madrid, some night owls);
   back-dated sign-up (1–45 days); a bot never advances more than ~3 weeks
   per real day of "age"; the `run` loop has ±30 % jitter.
4. **Operation**: CLI `pnpm -F @smt/web bots seed|tick|run|status|purge`.
   `run` is meant to be a long-lived process next to the API (or a cron
   calling `tick` every ~15 min). `purge --yes` deletes every bot and
   cascades to their careers/fans/challenges.

## Consequences

- Real players get "Te retó" entries and fan visits from bots (capped by the
  same limits, so the economy impact is bounded: ≤ 20 k€/day per club).
- Seeding cost: ~10 s per advanced week per bot against a remote DB
  (league weeks simulate the whole pyramid) — 20 bots × 4–8 weeks ≈ 20 min,
  one-off. `maxWeeks` trades realism for seeding time.
- Bots don't play live 1v1 (would need a realtime server-side player).
- Transparency: bots are flagged in the DB (analytics can exclude them).
  Recommended product decision: a line in the Terms such as "algunos clubes
  de la comunidad están gestionados por la IA del juego".
