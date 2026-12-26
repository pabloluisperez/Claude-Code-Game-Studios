# GDD: Arcade Match (Jugar el partido)

*Status: Implemented (v1 on `feature/arcade-match`) · Architecture: ADR-034*

## 1. Overview

On the user's matchday, before kick-off, the player chooses between **Dirigir
desde el banquillo** (manager mode, ADR-033) and **Jugarlo tú**: a real-time,
top-down football match in the spirit of Sensible Soccer. The user controls
one footballer at a time (auto-switching to the most relevant one), the CPU
drives everybody else. Every player's database attributes shape how he runs,
dribbles, passes, shoots, tackles or saves. The server replays the submitted
inputs to fix the official result, which then feeds the league like any other
match. Played matches can be re-watched; simulated matches show their goals
re-enacted on the same 2D pitch.

## 2. Player Fantasy

"I built this squad — now I put my boots on." Fast, readable, slightly
chaotic arcade football where your 90-pace winger actually leaves the full
back behind, your playmaker threads the needle and your clumsy centre-back
gives away penalties. The challenge is real: a stronger rival on Leyenda will
punish lazy play.

## 3. Detailed Rules

- **Pitch** 105 × 68 m, goals 7.32 × 2.44 m, boxes, penalty spot at 11 m.
  Top-down camera; play runs vertically on screen.
- **Length**: 4, 6 or 10 real minutes (two halves, sides swap). Clock shows 1–90'.
- **Controls**: move (arrows/WASD, stick, virtual joystick); **Pasar** (X/J/
  Space, A): tap = ground pass to the best teammate in the aimed cone, hold =
  lofted pass/through ball with power; **Tirar** (Z/K, B): hold to charge,
  release to shoot; aim with the stick; **aftertouch** after a human kick bends
  the ball sideways and lifts/dips it; **Sprint** (Shift/L, RT) drains energy.
- **Defending**: Pasar = switch to the player nearest the ball; Tirar = slide
  tackle in the movement direction. Running into the carrier = standing
  challenge. When a teammate (not the keeper) has the ball, Pasar = "¡pásala!"
  (he passes to you).
- **First-time finishes**: holding Tirar when a ball arrives = volley/header;
  holding Pasar = first-time pass.
- **Auto-switch**: control follows your pass to the receiver; on defence it
  switches to a clearly closer player (throttled).
- **Keepers** are always CPU-controlled (positioning, reaction, dives, rushes).
- **Restarts**: kick-off, throw-in, corner, goal kick, free kick, penalty
  (foul inside the box), keeper distribution. Human takers aim and use
  Pasar/Tirar; a 5 s timeout auto-plays.
- **Fouls**: failed slide challenges can be fouls (more likely from behind and
  for aggressive players) → yellow / second-yellow red / rare straight red.
  Sent-off players leave the pitch.
- **No offside** (classic arcade rule).
- **One attempt**: after kick-off, leaving the page forfeits the arcade
  attempt; the match is then resolved in manager mode.
- **Difficulty** (Fácil · Normal · Difícil · Leyenda): CPU reaction delay,
  decision noise, number of pressers, attribute bonus.

## 4. Formulas

All attributes normalised a ∈ [0,1] from DB 0-100 values; specific stats
(speed, finishing, passing, dribbling, tackling, strength, vision, reflexes,
handling, kicking) are preferred, the Spanish axes (velocidad, resistencia,
agresividad, calidad) fill gaps (`attributes.ts`).

- Condition multiplier `c = clamp(0.9 + 0.08·(form−30)/60 + 0.04·morale/100 + 0.04·fitness/100, 0.86, 1.08)`; skill attrs `= clamp(a·c + bonus, 0.02, 1)`.
- Top speed `v = lerp(5.6, 8.2, pace) · (sprint ? 1.16 : 1) · (withBall ? lerp(0.8, 0.96, dribbling) : 1) · lerp(0.78, 1, min(1, 1.4·energy))` m/s.
- Acceleration `lerp(14, 26, accel)` m/s², ×`lerp(0.55,1,dribbling)` with the ball.
- Energy drain/s: sprint 0.018, run 0.0035, scaled by `(1.4 − stamina)`; recovery 0.006/s.
- Pass angular error σ = `lerp(0.2, 0.025, passing) · pressure · cpuErr · (1 + d/60)`; pressure `= 1 + 0.6·max(0,(3−dOpp)/3) + 0.5·(1−energy)`.
- Shot speed `lerp(15, 33, power·(0.55 + 0.45·powerAttr))` m/s; σ = `lerp(0.17, 0.03, shooting)·(0.7+0.6·power)·pressure·cpuErr`.
- Trap: max clean speed `lerp(13, 24, control)`; bad touch p = `clamp((rel−max)/8 + (z>1.1 ? 0.3(1−control) : 0), 0, 0.9)`.
- Cutting out an opposition pass (rel speed > 8): p = `clamp(0.3 + 0.35·control + 0.15·tackling − 0.035(rel−8), 0.08, 0.75)`.
- Slide win p = `clamp(0.32 + 0.55·tackling − 0.38·dribbling(carrier) + 0.15[ball first] − 0.35[from behind], 0.05, 0.9)`; foul p on failure = `clamp(0.3 + 0.4[behind] + 0.2·aggression − 0.25·dribbling, 0.05, 0.95)`.
- Standing steal p = `clamp(0.16 + 0.42(tackling − dribbling) + 0.22(strength − strength_c), 0.04, 0.6)` every 14 ticks in reach.
- Yellow p = `0.12 + 0.15·aggression + 0.25[behind]`; straight red `[behind] · (0.04 + 0.06·aggression)`.
- Keeper: reaction `lerp(16, 3, reflexes)` ticks; dive reach `lerp(2.0, 3.6, reflexes)` m; beaten-despite-reach p = `clamp(0.045(speed−21) − 0.25·reflexes, 0, 0.5)`; catch p = `clamp(0.3 + 0.65·handling − 0.03(speed−14) − 0.15[dive], 0.05, 0.95)`, else parry.

## 5. Edge Cases

- Fewer than 11 available players → arcade unavailable (manager mode only).
- Manual XI without a keeper → best available GK is moved to slot 0.
- Kit clash → away team switches to its secondary (or white/black).
- Red card on the controlled player → control switches automatically.
- Tab closed after kick-off → `arcade` row with tick 1 → "abandoned" banner →
  manager mode resolves the fixture.
- Submission fails (network) → retry button keeps the log in memory.
- Malformed / oversized log → rejected (bounded by the max match length).
- Short log (client stopped early) → server replays with no input for the
  remainder; still a legal result.
- Highlight search finds no goal for a clip → the clip is skipped.

## 6. Dependencies

- Statistical match engine + ADR-033 interactive flow (manager mode).
- `match-day-runner.persistFixtureResult`, `user-match-result` hooks.
- Players' attributes (training, morale, form, fitness, suspensions, injuries).
- `match_sessions` table (state `'arcade'`).

## 7. Tuning Knobs

All in `packages/shared/src/sim/arcade/constants.ts`: speeds, acceleration,
energy, ball friction/bounce, aftertouch strength, pass/shot speed & error
ranges, trap limits, slide/tackle reach and timing, keeper reaction/reach,
card base rate, restart waits, celebration/halftime length, default half
length, and the `DIFFICULTY` table (reactTicks, errorMult, blunder,
pressers, attrBonus). Formation shapes in `formations.ts`.

## 8. Acceptance Criteria

- Same config + same inputs ⇒ identical events (unit test).
- Server replay of a client session reproduces the score and events exactly (unit test).
- A clearly stronger team (78 vs 42) wins ≥ 6/8 CPU-vs-CPU matches (unit test).
- Pace/form/morale changes the derived attributes measurably (unit test).
- Difficulty changes CPU attributes but never the human team's (unit test).
- No implementation-defined Math functions in engine sources (unit test).
- Kick-off taker is human-controlled; pass releases the ball (unit test).
- Highlight search yields a clip ending in a goal for the scoring side (unit test).
- Manual: the user can play a full match in the browser, the recap shows the
  server-replayed score, standings update, "Ver repetición" replays it.
