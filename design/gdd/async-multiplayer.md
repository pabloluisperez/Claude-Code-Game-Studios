# Multijugador asíncrono: visitas, aficionados y retos

## 1. Overview
Capa social que conecta carreras sin compartir calendario. Cada manager puede
hacer pública su carrera; otros la visitan (club, estadio, plantilla, liga),
se hacen aficionados con una visita diaria que da dinero y afición al club, y
lo retan a un partido arcade contra su "fantasma" (su once manejado por la CPU
con su táctica), con ranking ELO.

## 2. Player Fantasy
"Mi club existe para otros": amigos que vienen a diario llenan mi grada; yo
voy al estadio de un rival a ganarle en su casa y subo en el ranking, sin que
nadie tenga que esperar a nadie.

## 3. Detailed Rules
- Perfil público opcional con código de 6 caracteres (`/comunidad/<código>`).
- Visita: solo lectura. Muestra ELO, aficionados online, media del once,
  afluencia y césped, últimos resultados, plantilla y clasificación.
- Visita de aficionado: 1 por usuario y club por día UTC. Sigue al club
  automáticamente. Premia si el club no ha superado el tope diario y la
  carrera del visitante tiene ≥ 1 semana jugada; si no, solo suma racha.
- No puedes ser aficionado ni retar a tu propio club.
- Reto: el retador debe ser público y tener ≥ 1 semana jugada; máx. 5 retos
  al día y 1 por rival al día. Juega de visitante, 4/6/10 min, dificultad CPU
  fija Normal. Abandonar tras el saque = derrota 3–0. Sin efecto en carreras.
- El retado ve "Te retó" en Comunidad con un botón para devolver el reto.

## 4. Formulas
- ELO: `E = 1 / (1 + 10^((Rdef − Rret)/400))`; `S` = 1/0.5/0 (retador);
  `ΔRret = round(32·(S−E))`, `ΔRdef = −round(16·(S−E))`; mínimo 100.
- Grada: `crowd = fan_attendance/100 + min(0.1, 0.004 · aficionados)`.
- Visita premiada: `financial_balance += 1` (k€), `fan_base += 1`.

## 5. Edge Cases
- Doble clic en visita: fila bloqueada `FOR UPDATE`; la segunda devuelve "ya has venido hoy".
- Doble envío/abandono simultáneo de un reto: `settle` bloquea la fila y solo cierra una vez.
- Carrera que pasa a privada: desaparece del ranking y no se puede visitar; los retos ya jugados solo los ven sus dos carreras.
- Club sin once disponible (lesiones/sanciones): no se puede crear el reto.
- Versión de motor distinta: el resultado se mantiene, la repetición se oculta.

## 6. Dependencies
Arcade engine (ADR-034), WorldState (`financial_balance`, `fan_attendance`),
`clubs.fan_base`, league view, auth/sesiones.

## 7. Tuning Knobs
| Knob | Valor | Rango seguro | Archivo |
|---|---|---|---|
| FAN_DAILY_CAP | 20 | 5–50 | `apps/web/src/lib/server/community.ts` |
| FAN_VISIT_EUR_K | 1 | 0.5–3 | ídem |
| FAN_VISIT_FANBASE | 1 | 1–3 | ídem |
| FAN_CROWD_PER_FAN / MAX | 0.004 / 0.1 | 0.002–0.01 / 0.05–0.15 | `arcade-match.ts` |
| CHALLENGES_PER_DAY | 5 | 3–10 | `community.ts` |
| ELO K retador/defensor | 32 / 16 | 16–40 / 8–24 | ídem |
| GHOST_DIFFICULTY | normal | normal–dificil | ídem |

## 8. Acceptance Criteria
- Visitar un club público y hacerse aficionado le suma 1.000 € y 1 aficionado; repetir el mismo día da error.
- Retar requiere carrera pública; el reto se juega de visitante con la grada del rival.
- El servidor rehace el partido con las pulsaciones; el ELO de ambos cambia en sentidos opuestos.
- Recargar un reto empezado = derrota 3–0; un reto terminado redirige al resultado.
- El retado ve el reto y puede devolverlo.
- Cubierto por `apps/web/tests/community.test.ts` y `apps/web/tests/e2e/community.spec.ts`.

## Live 1v1 (amistoso en directo) — ADR-036
- **Rules**: host creates a room from Comunidad (4/6/10 min) or invites a
  public club from its profile; shares link/code; the guest accepts; both
  press "¡Saltar al campo!". Host plays at home in his stadium. Each side has
  2 pauses of up to 45 s (auto-resume; only the pauser resumes early): play
  freezes on both screens and both managers can make substitutions and change
  formation/mentality (5 subs max, as single-player). Leaving > 20 s
  (disconnect or frozen tab) = 0–3 loss; time spent paused doesn't count.
  Reconnecting within 20 s resumes exactly where the match is.
- **Rematch**: after full time either player can press "Pedir la revancha":
  a new room opens hosted by the asker (their stadium), invite-only for the
  old rival, whose result screen shows "¡Tu rival pide la revancha!" within
  ~4 s. If both press at once they land in the same room.
- **Effects**: none on careers, no ELO; the result and replay stay in the room.
- **Tuning**: `LIVE_INPUT_DELAY` 6 ticks (range 3–10), `LIVE_RECONNECT_MS`
  20 000 (10 000–60 000), `LIVE_FORFEIT_GOALS` 3, `LIVE_PAUSES_PER_SIDE` 2
  (0–5), `LIVE_PAUSE_MS` 45 000 (15 000–120 000) — `packages/shared/src/types/live.ts`.
- **Acceptance**: two browsers play the same match (identical fingerprints),
  a rejoin resumes, both see the server's score, the replay plays both logs
  (+ commands), a pause freezes both at the same tick and a sub made in it
  applies on both screens,
  a rematch asked by one side reaches the other and can be accepted —
  `apps/web/tests/e2e/live.spec.ts`, `apps/api/tests/live/room.test.ts`,
  `packages/shared/tests/arcade/arcade_live_test.test.ts`.

## Launch bots — ADR-037
- **Purpose**: the community looks alive from day one (ranking, visits, challenges).
- **Rules**: bots are flagged users with public careers; they advance weeks
  (≤ 3 per real day of age), visit 1–3 clubs a day, and challenge clubs of
  similar ELO (same daily limits as people), playing with the human-proxy bot
  so their matches have real replays. Active only during their hours (Madrid).
- **Tuning**: activity 0.25–0.9, skill 0.2–0.9, per-tick odds (advance 0.35,
  visits 0.6, challenge 0.25), tick every ~15 min ±30 % — `apps/web/src/lib/server/bots.ts`.
- **Acceptance**: `bots seed N` creates N public bot careers with history;
  `bots tick` produces visits/challenges/advances; bots can't log in;
  `bots purge --yes` removes them all — `apps/web/tests/bots.test.ts` + manual run.

## Copa Comunidad — ADR-038
- **Rules**: sign up from /comunidad/copa (public career, ≥ 1 week played).
  8 clubs seeded by ELO; quarter-finals, semi-finals, final, each a two-leg
  tie where each manager plays their own match away at the rival's ground.
  48 h per round; unplayed legs are played by the assistant at the deadline.
  Level on aggregate → penalties. Cup matches don't change ELO.
- **Reward**: trophy in the cup's palmarés + 20.000 € for the champion.
- **Tuning** (`apps/web/src/lib/server/cup.ts`): `CUP_SIZE` 8 (4–16),
  `CUP_ROUND_HOURS` 48 (24–72), `CUP_OPEN_MAX_HOURS` 24, `CUP_MIN_START` 4,
  `CUP_PRIZE_EUR_K` 20 (10–50), `CUP_ASSISTANT_SKILL` 0.45.
- **Acceptance**: a full cup reaches a champion with the prize credited even
  if nobody plays the final (`apps/web/tests/cup.test.ts`); a manager joins,
  completes the draw and plays their leg from the bracket (`tests/e2e/cup.spec.ts`).

## Buscar rival (emparejamiento rápido) — ADR-036
- **Rules**: "⚡ Buscar rival" on /comunidad joins the oldest open quick room
  of another manager opened in the last 3 min; if there is none it opens a
  quick room (6 min, anyone can enter) and waits. Two managers pressing at
  once converge: the newer room cancels itself and joins the older one. After
  3 min without a rival the room says nobody is available (still shareable).
  The card shows how many managers are searching. Bots don't play live.
- **Tuning**: `QUICK_WINDOW_MS` 3 min (1–10), `QUICK_LENGTH_MIN` 6 —
  `apps/web/src/lib/server/live-match.ts`.
- **Acceptance**: two browsers press "Buscar rival" and land in the same room
  (`tests/e2e/quick-match.spec.ts`); simultaneous presses converge
  (`tests/elo-season.test.ts`).

## Cara a cara
- **Rules**: another club's profile shows every finished meeting between the
  two managers — retos both ways, Copa legs (labelled) and live friendlies —
  with W/D/L from the viewer's side and the last 10 with links. In a reto the
  challenger plays away, so the viewer's goals are the away score when they
  challenged and the home score when they defended.
- **Acceptance**: after a reto the challenger's view of the rival shows
  "en 1 partido" (`tests/e2e/community.spec.ts`).

## Temporadas de ranking (ELO mensual) — ADR-040
- **Rules**: each UTC calendar month is a season. At the end the top 10
  public careers are recorded, the podium earns 50 / 30 / 20 k€ and every
  ELO moves halfway back to 1000 (`elo' = round(1000 + (elo − 1000) · 0.5)`;
  e.g. 1200 → 1100, 800 → 900). /ranking shows "Temporada N · termina en X
  días" and past podiums; profiles list their season finishes.
- **Tuning**: `SEASON_PRIZES_K` [50, 30, 20], `SEASON_RESET_KEEP` 0.5 (0–1),
  `SEASON_TOP_RECORDED` 10 — `apps/web/src/lib/server/elo-season.ts`.
- **Acceptance**: a forced finish records rank 1 with its ELO and 50 k€,
  credits the balance, soft-resets ELO and opens season N+1
  (`tests/elo-season.test.ts`).

## Avisos push — ADR-039
- **Rules**: opt-in en Comunidad ("Avisarme fuera de la app"). Avisa de: un reto completado contra
  tu club (con el marcador), una invitación o revancha de directo, y que tu eliminatoria de la Copa
  ya se puede jugar. Al tocar el aviso se abre la pantalla correspondiente.
- **Edge cases**: permiso denegado → mensaje y el interruptor vuelve a apagado; dispositivo dado de
  baja por el servicio (404/410) → se borra la suscripción; sin claves VAPID → función oculta; un
  fallo de envío nunca bloquea el reto, la sala ni la Copa.
- **Tuning**: TTL del aviso 3600 s (`push.ts`).
- **Acceptance**: suscribirse crea una fila en `push_subscriptions`; `sendPush` envía a todos los
  dispositivos y poda los muertos — `apps/web/tests/push.test.ts`.

