# ADR-034: Arcade match engine (playable top-down matches + 2D viewer)

**Status**: Accepted (implemented on `feature/arcade-match`)
**Date**: 2026-12-26
**Related**: ADR-002 (simulation determinism), ADR-013 (match session pattern), ADR-033 (interactive match), GDD `design/gdd/arcade-match.md`

## Context

The user's fixture could only be *managed* (statistical engine + halftime and
sub-window decisions, ADR-033). The owner asked for the match to be **playable
in real time, Sensible Soccer style (top-down)**, "super divertido y retante",
with **player qualities visibly mattering**, plus a **2D viewer** of matches.

Constraints from the project:

- Server-authoritative: no client-side mutation of game state.
- Determinism: seeded PRNG only, never `Math.random` in sim code.
- The statistical engine keeps deciding all simulated fixtures (AI vs AI and
  the user's match in manager mode); cascades/economy are tuned to it.

## Decision

1. **New pure engine** `packages/shared/src/sim/arcade/` (60 Hz fixed step,
   metres, mulberry32 PRNG stored on the state). Shared by browser and server.
2. **Two engines coexist (option A)**. The arcade engine only decides the
   user's fixture when the user chooses "Jugarlo tú". Everything else still
   goes through the statistical engine.
3. **Server authority by replay**. The browser records one input bitmask per
   engine step and submits it run-length encoded. The server decodes it
   (bounded, validated), **replays the full match** with the config it froze
   at session creation, and persists only the replayed score. A tampered log
   can only produce another legal match. Replay cost ≈ 50 ms per 6-minute match.
4. **Cross-engine bit-exactness**: the engine only uses IEEE-exact operations
   (`+ - * /`, `Math.sqrt/abs/min/max/floor/round/imul`). `sin/cos/atan2/pow/
   exp/log/hypot/random` are forbidden; a unit test greps the sources.
   Rotations use a Taylor series for small angles.
5. **Session lifecycle** reuses `match_sessions` with `state = 'arcade'`
   (no migration): row stores both frozen `ArcadeTeamInput`s, difficulty and
   half length. `current_tick` 0 = not started, 1 = kicked off. Kick-off
   commits the attempt; an abandoned match is resolved in manager mode (no
   retry-until-win). The manager flow fails any leftover arcade row.
6. **Persistence** goes through `persistFixtureResult` (standings,
   suspensions from red cards, fatigue/morale, injuries) + 
   `emitUserMatchResultEffects` (press, fans), exactly like other fixtures.
   `matchOutcomeData.arcade = { config, inputLog, stats }` enables a full
   re-watch.
7. **2D viewer**: arcade matches replay deterministically; simulated matches
   show their goals **re-enacted** — the arcade engine stages an attack and
   deterministically searches a variant where the scoring side scores
   (preferably the real scorer). Display only.
8. **Difficulty** = CPU reaction delay, decision noise, pressing intensity and
   a small attribute bonus/malus. The CPU never gets extra speed beyond its
   players' attributes.
9. **Manager commands in the replay (2026-12-26)**. Substitutions (real
   bench, max 5) and tactic changes (formation, mentality) from the pause
   menu are `ArcadeCommand`s logged with the tick they apply at. The client
   submits them as JSON next to the input log; the server validates the shape
   (`parseArcadeCommands`: own side only, ascending ticks, ≤ 40 entries) and
   `runArcade` re-applies them through `applyArcadeCommand`, which re-checks
   legality (bench membership, sub count, not sent off). CPU substitutions are
   deterministic inside the engine (no log needed). Commands are stored in
   `matchOutcomeData.arcade.commands` and re-applied by the 2D viewer.
10. **Stadium conditions (2026-12-26)**. `ArcadeConfig.ambience = { crowd,
    pitch, mowing? }` (0..1) is frozen in the session's pre-match snapshot:
    at the user's ground from the latest world snapshot (`fan_attendance`,
    `field_quality`), at AI grounds from club strength. `pitch` also has a
    small gameplay effect (rolling resistance, bad touches), so it is part of
    the replayed config; `crowd` and `mowing` are visual/audio only.
11. **Presentation (2026-12-26)**. Classic 16-bit overhead look: upright
    procedural pixel sprites, 3/4 perspective goals depth-sorted with players,
    a baked pixel pitch surface (six mowing patterns, wear as trampled earth),
    stands whose density follows attendance; interpolated rendering between
    engine ticks; camera turns at half-time so the human attacks upward.
    Restarts walk in (ball-boy return, taker runs to the ball, kick-off
    walk-back) instead of teleporting.

## Consequences

- (+) Playable mode with real player differentiation; no new infra; anti-cheat
  by construction; replays and goal clips for free.
- (+) Engine is testable headlessly (determinism, attribute impact, replay
  equality) — see `packages/shared/tests/arcade/`.
- (−) Two engines must stay roughly calibrated so playing is not a shortcut
  vs managing (tuning knobs in `constants.ts`; difficulty "Normal" keeps CPU
  attributes unchanged).
- (~) Of the manager-mode pre-match world state, fan attendance and field
  quality now reach the arcade match (decision 10); other modifiers do not.
  Player form/morale/fitness apply via attributes.
- (~) Substitutes who came on are passed with the starters to
  `persistFixtureResult` (match fatigue/morale), mirroring manager mode's
  final-lineup behaviour; per-minute appearance tracking does not exist in
  either mode.
- (~) Engine changes alter what an old input log replays to. Each session
  stores `engineVersion` (`ARCADE_ENGINE_VERSION`); the viewer only
  re-simulates replays recorded on the current version and otherwise falls
  back to re-enacted goal clips. Bump the constant on any behaviour change.
- (−) Offside not implemented (as in classic Sensible Soccer arcade modes).

## Alternatives considered

- **Single positional engine for everything (option B)**: coherent but ~200
  matches/week of CPU on the server and a full re-calibration of cascades.
  Deferred; the arcade engine is fast enough (~50 ms/match) to make it viable later.
- **Trust the client score**: rejected (server-authoritative rule).
- **Isometric view**: rejected by the owner in favour of Sensible-style top-down.

## ADR Dependencies

- ADR-002 (determinism) — extends it with the "IEEE-exact operations only" rule.
- ADR-013 (match session) — reuses `match_sessions` with a new `'arcade'` state.
- ADR-033 (interactive match) — manager mode remains the alternative path and resolves abandoned arcade attempts.
- ADR-021 (canvas pipeline) / ADR-012 (DOM↔canvas frontier) — PixiJS 8 canvas for the pitch, DOM overlay for HUD.

## Engine Compatibility

Web stack (SvelteKit 2 + Svelte 5 runes, PixiJS 8, TypeScript strict). Engine
code is framework-free TypeScript in `@smt/shared`, runs identically in Node
(server replay) and browsers (V8/SpiderMonkey/JSC) because it avoids
implementation-approximated Math functions.

## GDD Requirements Addressed

`design/gdd/arcade-match.md` — §3 rules (controls, restarts, fouls, one
attempt), §4 formulas (attribute-driven movement, passing, shooting,
tackling, keeping), §8 acceptance criteria (determinism, replay authority,
attribute impact).
