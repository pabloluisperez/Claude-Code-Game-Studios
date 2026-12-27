# ADR-036: Live 1v1 friendlies — deterministic lockstep over Socket.IO

**Status**: Accepted (implemented on `feature/async-multiplayer`)
**Date**: 2026-12-26
**Related**: ADR-034 (arcade engine, server replay), ADR-035 (async multiplayer), GDD `design/gdd/async-multiplayer.md` §Live

## Context

After async visits and ghost challenges (ADR-035), the owner asked for live
1v1: two managers playing the same arcade match at the same time, each with
their own career squad, without touching either career's pace.

The arcade engine is deterministic (seeded PRNG, IEEE-exact math, fixed
60 Hz step), so two clients fed the same inputs compute the same match.

## Decision

1. **Engine**: `humanSide: 'both'`; per-side human control state
   (`state.ctl.home/away`); `stepArcade(state, mask, mask2)`; `runArcade(…,
   inputs2)`. Single-player output is bit-identical to before (golden check).
   No CPU handicap applies when both sides are human.
2. **Netcode: input-delay lockstep** (not rollback). Each client sends its mask
   for tick t (sequential) up to `LIVE_INPUT_DELAY + 1` (= 7) ticks ahead of the
   frames it has; ticks 1..delay are pre-filled with 0. The server relays each
   tick once it holds both masks; clients step only on relayed frames
   (stall → "Esperando al rival…"). 100 ms delay is invisible on LAN/good
   links and needs no rollback/re-simulation machinery.
3. **Server authority**: the API `/live` namespace runs its own engine copy in
   lockstep (`LiveRoom`, pure + unit tested), decides full time and the score,
   and stores both input logs (`live_matches.home_log/away_log`) — the replay
   is `runArcade(config, home, commands, away)`.
4. **Resilience**: socket.io auto-reconnect / page reload → `live:join` again
   → full frame history → the client fast-forwards (deterministic) and plays
   on. Disconnected or not sending (frozen tab) for `LIVE_RECONNECT_MS` (20 s)
   → forfeit 0–3. A server restart mid-match restarts the match (rooms are
   in memory; acceptable for friendlies).
5. **Rooms** (`live_matches`, SvelteKit side): host creates (link + 6-char
   code, or an invite for one user from a profile); the guest joins and both
   XIs are frozen then (host at home, host's stadium ambience).
   Friendlies have no career effects and no ELO.
7. **Pause + manager commands** (server-authoritative): `live:pause` →
   the room stops relaying frames (lockstep freezes both screens at the same
   tick), the stall watchdog is off and a disconnect timer that fires during
   the pause re-arms. `LIVE_PAUSES_PER_SIDE` (2) per side, each auto-resumes
   after `LIVE_PAUSE_MS` (45 s); only the pauser resumes early. While paused
   BOTH sides may send subs/tactics for their own side (`live:command`); the
   server stamps the current engine tick, applies it to its engine (refusing
   illegal ones), relays it and logs it in `live_matches.commands`. Clients
   apply it before that tick's step — the same rule as `runArcade`, so the
   replay reproduces the official score. Rejoin gets commands + pause state.
6. The `/live` namespace authenticates the session cookie itself (namespaces
   don't inherit the default namespace middleware).

## Consequences

- Input latency = delay + RTT/2; high-latency links (> ~150 ms) will feel
  sluggish → adaptive delay or rollback is the upgrade path if needed.
- Bandwidth: ~60 small messages/s per client each way; fine for 1v1.
- Desync is checked in E2E (state fingerprints every 300 ticks compared across
  both browsers, including after a rejoin).
