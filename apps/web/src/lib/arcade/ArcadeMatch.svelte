<!--
  <ArcadeMatch> — playable / replayable top-down match (ADR-034).

  The engine is stepped at exactly 60 Hz with a fixed-timestep accumulator and
  ONE input mask is recorded per stepArcade call (the server replays that log).
  Instant replays and pause never step the engine, so nothing is recorded then.

  Props are read once at mount (remount with {#key} to change config).
-->
<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import {
    createArcadeMatch, stepArcade, matchMinute, encodeInputLog, decodeInputLog, maxMatchTicks, applyArcadeCommand, previewHumanPass, MAX_SUBS, positionOf, positionRating, deriveArcadeAttrs,
    createHighlightState, HIGHLIGHT_MAX_TICKS, SHOT_CHARGE_TICKS, PASS_HOLD_TICKS_MAX,
    type ArcadeConfig, type ArcadeEvent, type ArcadeState, type ArcadeAttrs, type ArcadePlayer,
    type HighlightContext, type ArcadeCommand, type ArcadeFormation, type ArcadeMentality, type ArcadePosition,
  } from '@smt/shared/sim/arcade/index';
  import { LIVE_PAUSES_PER_SIDE, type LiveCommandRequest } from '@smt/shared/types/live';
  import { createInput, type ArcadeInput } from './input';
  import { createSound } from './sound';
  import type { ArcadeRenderer } from './renderer';

  type Props = {
    config: ArcadeConfig;
    mode: 'play' | 'replay' | 'highlight' | 'live';
    /**
     * live mode (ADR-036): lockstep link. `frames` grows as the server relays
     * both sides' masks (index 0 = tick 1); `send(t, mask)` ships our mask for
     * tick t; `sent` = how many of our masks the server already has.
     */
    live?: {
      side: 'home' | 'away'; delay: number; frames: { home: number[]; away: number[] }; sent: number; send: (t: number, mask: number) => void;
      /** Server-accepted subs/tactics (tick-stamped); grows as they are relayed. */
      commands: ArcadeCommand[];
      pause: () => void; resume: () => void; command: (c: LiveCommandRequest) => void;
    };
    /** live: the active pause (`until` = local ms deadline) or null; reactive. */
    livePause?: { side: 'home' | 'away'; until: number } | null;
    /** live: pauses this side has already used. */
    livePausesUsed?: number;
    /** replay mode: RLE input log from encodeInputLog. */
    inputLog?: string;
    /** replay mode, live 1v1 (humanSide 'both'): away's input log. */
    inputLog2?: string;
    highlight?: { scoringSide: 'home' | 'away'; scorerId: string | null; variant: number; context?: HighlightContext };
    /** play mode: called once when "¡A jugar!" is pressed, right before the first step. */
    onStart?: () => void;
    /** replay mode: manager commands (subs/tactics) logged during play. */
    commands?: ArcadeCommand[];
    onFinish?: (r: { inputLog: string; homeScore: number; awayScore: number; commands: ArcadeCommand[] }) => void;
    onExit?: () => void;
  };
  let { config, mode, inputLog, inputLog2, commands: replayCommands, highlight, live, livePause = null, livePausesUsed = 0, onStart, onFinish, onExit }: Props = $props();

  const STEP_MS = 1000 / 60;
  const MAX_CATCHUP = 5;
  const CAP = 420; // snapshot ring (7 s)
  const REPLAY_BEFORE = 270; // 4.5 s before the goal
  const REPLAY_AFTER = 45;
  const REPLAY_RATE = 0.5;
  const ACTIONS = ['run', 'slide', 'down', 'dive', 'celebrate'] as const;
  const PL = 10; // floats per player in a snapshot

  const ROLE_ES = { GK: 'Portero', DEF: 'Defensa', MID: 'Centrocampista', FWD: 'Delantero' } as const;
  const ROLE_SHORT: Record<string, string> = { Portero: 'POR', Defensa: 'DEF', Centrocampista: 'MED', Delantero: 'DEL' };

  let root: HTMLElement;
  let host: HTMLElement;
  let ready = $state(false);
  let started = $state(false);
  let paused = $state(false);
  let replaying = $state(false);
  let ended = $state(false);
  let speed = $state(1);
  let muted = $state(false);
  let touchDevice = $state(false);
  let banner = $state<{ kind: 'goal' | 'info' | 'card-y' | 'card-r'; title: string; sub: string } | null>(null);
  let hud = $state({
    home: 0, away: 0, minute: 1, half: 1, charge: 0, chargeKind: 'shoot' as 'shoot' | 'pass', energy: 1, hint: '',
  });
  let ctl = $state.raw<{ id: string; name: string; number: number; role: string; attrs: { label: string; v: number }[] } | null>(null);
  // Manager commands (pause menu): applied at the current tick and logged for the server replay.
  const mySide: 'home' | 'away' = untrack(() => live?.side ?? (config.humanSide === 'away' ? 'away' : 'home'));
  const isLive = untrack(() => mode === 'live');
  let liveIdx = 0;
  let liveCmdIdx = 0;
  let nowMs = $state(Date.now());
  let sentUpTo = 0;
  let waiting = $state(false);
  const issued: ArcadeCommand[] = [];
  let cmdIdx = 0;
  let lastMask = 0;
  let pauseTab = $state<'menu' | 'subs' | 'tactics'>('menu');
  let subOut = $state<string | null>(null);
  let subIn = $state<string | null>(null);
  type BenchRow = { id: string; name: string; number: number; role: string; attrs: ArcadeAttrs };
  let squad = $state.raw<{
    onPitch: { id: string; name: string; number: number; pos: ArcadePosition; rating: number; energy: number; sentOff: boolean; yellow: boolean }[];
    bench: BenchRow[];
    made: { minute: number; out: string; in: string; pos: ArcadePosition }[];
    used: number; formation: ArcadeFormation; mentality: ArcadeMentality;
  } | null>(null);
  const FORMATION_OPTS: ArcadeFormation[] = ['4-4-2', '4-3-3', '3-5-2', '5-3-2'];
  const MENTALITY_OPTS: { v: ArcadeMentality; label: string }[] = [
    { v: 'defensive', label: 'Defensiva' }, { v: 'balanced', label: 'Equilibrada' }, { v: 'attacking', label: 'Ofensiva' },
  ];

  function refreshSquad(): void {
    if (!st) return;
    const used = st.subs[mySide];
    const team = config[mySide];
    const f = st.tactics[mySide].formation;
    const names = new Map([...team.players, ...(team.bench ?? [])].map((p) => [p.id, `${p.number} ${p.name}`]));
    const mine = st.players.filter((p) => p.side === mySide);
    squad = {
      onPitch: mine.map((p) => {
        const pos = positionOf(f, p.index);
        return { id: p.id, name: p.name, number: p.number, pos, rating: positionRating(p.attrs, pos), energy: p.energy, sentOff: p.sentOff, yellow: p.yellow > 0 };
      }),
      bench: (team.bench ?? []).filter((b) => !used.includes(b.id)).map((b) => ({ id: b.id, name: b.name, number: b.number, role: ROLE_ES[b.role], attrs: deriveArcadeAttrs(b) })),
      made: st.events.filter((e) => e.type === 'substitution' && e.side === mySide).map((e) => {
        const slot = mine.find((p) => p.id === e.playerId);
        return { minute: e.minute, out: names.get(e.assistId ?? '') ?? '?', in: names.get(e.playerId ?? '') ?? '?', pos: slot ? positionOf(f, slot.index) : 'MC' };
      }),
      used: used.length,
      formation: f,
      mentality: st.tactics[mySide].mentality,
    };
  }

  const outRow = $derived(squad?.onPitch.find((p) => p.id === subOut) ?? null);
  const inRow = $derived(squad?.bench.find((b) => b.id === subIn) ?? null);

  function issue(cmd: { kind: 'sub'; outId: string; inId: string } | { kind: 'formation'; formation: ArcadeFormation } | { kind: 'mentality'; mentality: ArcadeMentality }): void {
    if (isLive) {
      // Live: the server stamps the tick, applies it and relays it to both of us.
      live?.command(cmd);
      subOut = null;
      subIn = null;
      return;
    }
    const c = { ...cmd, tick: st.tick, side: mySide } as ArcadeCommand;
    if (applyArcadeCommand(st, c)) {
      issued.push(c);
      if (c.kind === 'sub') { say('info', 'Cambio', '', 1500); updateHud(); }
    }
    subOut = null;
    subIn = null;
    refreshSquad();
  }

  /** Live: apply relayed commands whose tick we've reached (before that tick's step, as runArcade). */
  function applyLiveCommands(): void {
    if (!live) return;
    let changed = false;
    while (liveCmdIdx < live.commands.length && live.commands[liveCmdIdx]!.tick <= st.tick) {
      const c = live.commands[liveCmdIdx++]!;
      if (applyArcadeCommand(st, c) && c.kind === 'sub') say('info', 'Cambio', st.config[c.side].shortName, 1500);
      changed = true;
    }
    if (changed) { updateHud(); if (paused) refreshSquad(); }
  }

  // Live: the server owns the pause; mirror it (both sides get the menu for changes).
  $effect(() => {
    const p = livePause;
    if (!isLive) return;
    untrack(() => {
      if (p && !paused) { paused = true; pauseTab = 'menu'; refreshSquad(); }
      else if (!p && paused) { paused = false; acc = 0; }
    });
    if (!p) return;
    const t = setInterval(() => (nowMs = Date.now()), 250);
    return () => clearInterval(t);
  });
  const pauseLeft = $derived(livePause ? Math.max(0, Math.ceil((livePause.until - nowMs) / 1000)) : 0);
  const pauseClock = $derived(`${Math.floor(pauseLeft / 60)}:${String(pauseLeft % 60).padStart(2, '0')}`);
  const myPause = $derived(livePause?.side === mySide);

  function openTab(t: 'subs' | 'tactics'): void { refreshSquad(); subOut = null; subIn = null; pauseTab = t; }
  let thumb = $state({ x: 0, y: 0 });

  let st: ArcadeState;
  let renderer: ArcadeRenderer | null = null;
  let viewHalf = 1;
  let input: ArcadeInput | null = null;
  const sound = createSound(untrack(() => config.ambience?.crowd ?? 0.7));
  let raf = 0;
  let last = 0;
  let acc = 0;
  let disposed = false;
  let bannerTimer: ReturnType<typeof setTimeout> | undefined;

  const masks: number[] = [];
  let replayMasks: Uint8Array | null = null;
  let replayMasks2: Uint8Array | null = null;
  let replayIdx = 0;
  let eventIdx = 0;
  let goalTick = -1; // highlight: engine tick of the goal
  let prevBall = { vx: 0, vy: 0 };

  // Snapshot ring + instant replay
  const snaps: Float32Array[] = new Array(CAP);
  let total = 0;
  let goalAbs = -1;
  let replayDone = false;
  let rpPos = 0;
  let rpEnd = 0;
  let ghost: ArcadeState | null = null;

  const inProgress = $derived((mode === 'play' || mode === 'live') && started && !ended);
  $effect(() => {
    if (!inProgress) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  });

  function attrsFor(p: ArcadePlayer): { label: string; v: number }[] {
    const a: ArcadeAttrs = p.attrs;
    const rows: [string, number][] =
      p.role === 'GK' ? [['Reflejos', a.reflexes], ['Manos', a.handling], ['Pase', a.passing], ['Potencia', a.power]]
      : p.role === 'DEF' ? [['Velocidad', a.pace], ['Entrada', a.tackling], ['Fuerza', a.strength], ['Pase', a.passing]]
      : [['Velocidad', a.pace], ['Regate', a.dribbling], ['Pase', a.passing], ['Tiro', a.shooting]];
    return rows.map(([label, v]) => ({ label, v }));
  }

  function snapshot(): void {
    const s = snaps[total % CAP] ?? (snaps[total % CAP] = new Float32Array(st.players.length * PL + 5));
    let o = 0;
    for (const p of st.players) {
      s[o++] = p.x; s[o++] = p.y; s[o++] = p.vx; s[o++] = p.vy; s[o++] = p.fx; s[o++] = p.fy;
      s[o++] = p.ax; s[o++] = p.ay; s[o++] = ACTIONS.indexOf(p.action); s[o++] = p.sentOff ? 1 : 0;
    }
    const b = st.ball;
    s[o++] = b.x; s[o++] = b.y; s[o++] = b.z; s[o++] = b.vx; s[o++] = b.vy;
    total++;
  }

  /** Dev-only desync probe: a state fingerprint every 300 ticks (E2E compares both browsers). */
  function liveTrace(): void {
    if (!import.meta.env.DEV || !isLive || st.tick % 300 !== 0) return;
    const w = window as unknown as { __liveTrace?: Record<number, string> };
    (w.__liveTrace ??= {})[st.tick] = `${st.score.home}-${st.score.away}|${st.ball.x.toFixed(4)},${st.ball.y.toFixed(4)}|${st.players.map((p) => p.x.toFixed(2)).join(',')}`;
  }

  function doStep(): void {
    if (mode === 'replay' && replayCommands) {
      while (cmdIdx < replayCommands.length && replayCommands[cmdIdx]!.tick <= st.tick) applyArcadeCommand(st, replayCommands[cmdIdx++]!);
    }
    let mask = 0;
    let mask2 = 0;
    if (mode === 'replay') {
      mask = replayMasks?.[replayIdx] ?? 0;
      mask2 = replayMasks2?.[replayIdx] ?? 0;
      replayIdx++;
    }
    else if (mode === 'play' || mode === 'live') {
      mask = input?.mask() ?? 0;
      // Dev-only test hook: an in-page bot can drive the human (E2E checks).
      const bot = import.meta.env.DEV ? (window as unknown as { __arcadeBot?: (s: ArcadeState, side: 'home' | 'away') => number }).__arcadeBot : undefined;
      if (bot) mask = bot(st, mySide);
    }
    renderer?.capture(st);
    if (mode === 'live' && live) {
      // Our mask goes out `delay` ticks ahead; the step uses the relayed pair.
      if (sentUpTo < st.tick + live.delay + 1) live.send(++sentUpTo, mask);
      applyLiveCommands();
      stepArcade(st, live.frames.home[liveIdx] ?? 0, live.frames.away[liveIdx] ?? 0);
      liveIdx++;
      liveTrace();
    } else stepArcade(st, mask, mask2);
    lastMask = mask;
    if (mode === 'play' || mode === 'live') masks.push(mask);
    if (mode !== 'highlight') snapshot();
  }

  function say(kind: 'goal' | 'info' | 'card-y' | 'card-r', title: string, sub = '', ms = 2200): void {
    banner = { kind, title, sub };
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => (banner = null), ms);
  }
  const nameOf = (id: string | null | undefined): string => st.players.find((p) => p.id === id)?.name ?? '';

  function handleEvent(e: ArcadeEvent): void {
    switch (e.type) {
      case 'goal': {
        const team = e.side ? st.config[e.side].shortName : '';
        const assist = e.assistId ? ` · asist. ${nameOf(e.assistId)}` : '';
        say('goal', '¡GOOOL!', `${nameOf(e.playerId)} (${team})${assist}`, 3500);
        sound.roar();
        goalAbs = total;
        goalTick = st.tick;
        break;
      }
      case 'kickoff': sound.whistle('start'); break;
      case 'halftime': say('info', 'Descanso', `${st.score.home} - ${st.score.away}`, 3000); sound.whistle('half'); break;
      case 'fulltime': say('info', 'Final', `${st.score.home} - ${st.score.away}`, 4000); sound.whistle('full'); break;
      case 'penalty': say('info', 'Penalti', e.side ? st.config[e.side].shortName : ''); sound.whistle('start'); break;
      case 'yellow_card': say('card-y', `Tarjeta amarilla – ${nameOf(e.playerId)}`); break;
      case 'red_card': say('card-r', `Tarjeta roja – ${nameOf(e.playerId)}`); break;
      case 'corner': say('info', 'Córner', e.side ? st.config[e.side].shortName : '', 1500); break;
      case 'throw_in': say('info', 'Saque de banda', '', 1200); break;
      case 'goal_kick': say('info', 'Saque de puerta', '', 1200); break;
      case 'foul': say('info', 'Falta', '', 1200); sound.whistle('start'); break;
      case 'post': sound.clang(); say('info', '¡Al palo!', '', 1200); break;
      case 'save': say('info', '¡Parada!', '', 1200); break;
      default: break;
    }
  }

  function updateHud(): void {
    hud.home = st.score.home; hud.away = st.score.away;
    hud.minute = matchMinute(st); hud.half = st.half;
    if ((mode === 'play' || mode === 'live') && viewHalf !== st.half) {
      // Teams change ends: turn the camera so the human keeps attacking up.
      viewHalf = st.half;
      const f = (mySide === 'away') !== (st.half === 2);
      input?.setFlip(f);
      renderer?.setFlip(f);
    }
    const me = st.ctl[mySide];
    const c = me.id ? st.players.find((p) => p.id === me.id) ?? null : null;
    if (!c) { if (ctl) ctl = null; hud.charge = 0; hud.hint = ''; return; }
    if (!ctl || ctl.id !== c.id) ctl = { id: c.id, name: c.name, number: c.number, role: ROLE_ES[c.role], attrs: attrsFor(c) };
    hud.energy = c.energy;
    const shoot = me.shootHold / SHOT_CHARGE_TICKS;
    const pass = me.passHold / PASS_HOLD_TICKS_MAX;
    const canCharge = st.ball.owner === c.id || st.phase === 'restart';
    hud.charge = canCharge ? Math.min(1, Math.max(shoot, pass)) : 0;
    hud.chargeKind = shoot >= pass ? 'shoot' : 'pass';
    hud.hint = st.phase === 'restart' && st.restart?.takerId === c.id ? 'Pulsa PASAR o TIRAR para sacar' : '';
  }

  function finishIfDone(): void {
    if (ended) return;
    const done =
      mode === 'highlight'
        ? st.tick >= HIGHLIGHT_MAX_TICKS || (goalTick >= 0 && st.tick - goalTick >= 150) ||
          (goalTick < 0 && st.phase !== 'play')
        : st.phase === 'fulltime' || (mode === 'replay' && st.tick >= maxMatchTicks(config));
    if (!done) return;
    ended = true;
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    onFinish?.({
      inputLog: mode === 'play' || mode === 'live' ? encodeInputLog(masks) : (inputLog ?? ''),
      homeScore: st.score.home,
      awayScore: st.score.away,
      commands: mode === 'play' ? issued : (replayCommands ?? []),
    });
  }

  function processEvents(): void {
    while (eventIdx < st.events.length) handleEvent(st.events[eventIdx++]!);
    // kick thump: sudden change of ball velocity
    const b = st.ball;
    const dv = Math.hypot(b.vx - prevBall.vx, b.vy - prevBall.vy);
    if (dv > 6 && b.z < 2) sound.kick(Math.min(1, dv / 28));
    prevBall = { vx: b.vx, vy: b.vy };
  }

  function startReplay(): void {
    const from = Math.max(goalAbs - REPLAY_BEFORE, total - CAP + 1, 0);
    rpPos = from;
    rpEnd = Math.min(goalAbs + REPLAY_AFTER, total - 1);
    if (rpEnd - from < 30) return;
    ghost = { ...st, players: st.players.map((p) => ({ ...p })), ball: { ...st.ball } };
    replayDone = true;
    replaying = true;
  }
  function skipReplay(): void { replaying = false; ghost = null; acc = 0; }

  function drawGhost(): ArcadeState {
    const g = ghost!;
    const i = Math.floor(rpPos);
    const f = rpPos - i;
    const a = snaps[i % CAP]!;
    const b = snaps[Math.min(i + 1, rpEnd) % CAP]!;
    const lerp = (k: number) => a[k]! + (b[k]! - a[k]!) * f;
    let o = 0;
    for (const p of g.players) {
      p.x = lerp(o); p.y = lerp(o + 1);
      p.vx = a[o + 2]!; p.vy = a[o + 3]!; p.fx = a[o + 4]!; p.fy = a[o + 5]!;
      p.ax = a[o + 6]!; p.ay = a[o + 7]!;
      p.action = ACTIONS[a[o + 8]!] ?? 'run';
      p.sentOff = a[o + 9] === 1;
      o += PL;
    }
    g.ball.x = lerp(o); g.ball.y = lerp(o + 1); g.ball.z = lerp(o + 2); g.ball.vx = a[o + 3]!; g.ball.vy = a[o + 4]!;
    return g;
  }

  function frame(t: number): void {
    raf = requestAnimationFrame(frame);
    let dt = Math.min(100, t - last || STEP_MS);
    last = t;
    if (Math.abs(dt - STEP_MS) < 2) dt = STEP_MS; // absorb rAF jitter on 60 Hz displays
    if (replaying && ghost) {
      rpPos += (dt / STEP_MS) * REPLAY_RATE;
      if (rpPos >= rpEnd) skipReplay();
      else { renderer?.render(drawGhost()); return; }
    }
    // Live keeps stepping through relayed frames while paused (the server stops sending them).
    if (isLive && started && !ended) applyLiveCommands();
    if (started && (!paused || isLive) && !ended) {
      // Dev-only fast-forward for E2E tests (never in production builds).
      const devSpeed = import.meta.env.DEV ? ((window as unknown as { __arcadeSpeed?: number }).__arcadeSpeed ?? 1) : 1;
      acc += dt * speed * devSpeed;
      let n = 0;
      // live: fell behind the relayed frames (tab hiccup) → catch up a little faster.
      if (isLive && live && live.frames.home.length - liveIdx > live.delay + 4) acc += STEP_MS;
      while (acc >= STEP_MS && n < MAX_CATCHUP * devSpeed && !ended) {
        if (isLive && live && liveIdx >= Math.min(live.frames.home.length, live.frames.away.length)) {
          // Lockstep: no frame from the rival yet — keep our input flowing, wait.
          if (live && sentUpTo < st.tick + live.delay + 1) {
            const bot = import.meta.env.DEV ? (window as unknown as { __arcadeBot?: (s: ArcadeState, side: 'home' | 'away') => number }).__arcadeBot : undefined;
            live.send(++sentUpTo, bot ? bot(st, mySide) : (input?.mask() ?? 0));
          }
          acc = Math.min(acc, STEP_MS);
          break;
        }
        doStep();
        acc -= STEP_MS;
        n++;
        finishIfDone();
      }
      if (n >= MAX_CATCHUP * devSpeed) acc = 0;
      processEvents();
      updateHud();
      if (isLive && live) waiting = liveIdx >= Math.min(live.frames.home.length, live.frames.away.length) && st.tick > 0;
      if (mode !== 'highlight' && !isLive && !replayDone && goalAbs >= 0 && st.phase === 'goal' && total - goalAbs >= 90) startReplay();
      if (st.phase !== 'goal') replayDone = false;
    }
    const playing = (mode === 'play' || mode === 'live') && started && !ended;
    const receiver = playing ? previewHumanPass(st, lastMask, mySide) : null;
    renderer?.render(st, started && !paused && !ended ? Math.min(1, acc / STEP_MS) : 1, receiver, mode === 'play' || mode === 'live' ? st.ctl[mySide].id : undefined);
  }

  function begin(): void {
    if (started) return;
    sound.start();
    if (mode === 'play' || mode === 'live') {
      if (touchDevice) void root.requestFullscreen?.().then(() => (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape')).catch(() => {});
      input = createInput(root, mySide === 'away');
      onStart?.();
    }
    started = true;
    last = performance.now();
    acc = 0;
  }

  function togglePause(): void {
    if (!started || ended || replaying) return;
    if (isLive) {
      // Live: ask the server; it pauses both screens (mirrored via livePause).
      if (!livePause) { if (livePausesUsed < LIVE_PAUSES_PER_SIDE) live?.pause(); }
      else if (myPause) live?.resume();
      return;
    }
    paused = !paused;
    pauseTab = 'menu';
    if (paused) refreshSquad();
    acc = 0;
  }

  function restartHighlight(): void {
    if (!highlight) return;
    st = createHighlightState(config, highlight.scoringSide, highlight.scorerId, highlight.variant, highlight.context);
    eventIdx = 0; goalTick = -1; ended = false; banner = null; acc = 0;
  }

  function onKey(e: KeyboardEvent): void {
    if (e.target instanceof HTMLElement && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    if (replaying && ['Space', 'Enter', 'Escape'].includes(e.code)) { e.preventDefault(); skipReplay(); return; }
    if (!started) {
      if (e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); begin(); }
      return;
    }
    if (e.code === 'Escape' || e.code === 'KeyP') { e.preventDefault(); togglePause(); }
  }

  function toggleMute(e: Event): void {
    sound.setMuted(!sound.muted);
    muted = sound.muted;
    (e.currentTarget as HTMLElement).blur();
  }
  const press = (e: Event, fn: () => void) => { fn(); (e.currentTarget as HTMLElement).blur(); };

  // Touch controls
  let stickEl = $state<HTMLElement>();
  let stickId = -1;
  function stickAt(e: PointerEvent): void {
    const r = stickEl!.getBoundingClientRect();
    let dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
    let dy = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
    const m = Math.hypot(dx, dy);
    if (m > 1) { dx /= m; dy /= m; }
    thumb = { x: dx, y: dy };
    input?.setStick(dx, dy);
  }
  function stickEnd(): void { stickId = -1; thumb = { x: 0, y: 0 }; input?.setStick(0, 0); }
  function btn(b: 'pass' | 'shoot' | 'sprint', down: boolean): void { input?.setButton(b, down); }

  onMount(() => {
    touchDevice = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
    muted = sound.muted;
    if (mode === 'highlight' && highlight) {
      st = createHighlightState(config, highlight.scoringSide, highlight.scorerId, highlight.variant, highlight.context);
    } else {
      st = createArcadeMatch(config);
      if (mode === 'replay') {
        replayMasks = decodeInputLog(inputLog ?? '', maxMatchTicks(config));
        if (inputLog2) replayMasks2 = decodeInputLog(inputLog2, maxMatchTicks(config));
      }
      if (mode === 'live' && live) {
        // Rejoining a match in progress: fast-forward through the relayed frames
        // (deterministic engine → same state as the rival), then play on.
        sentUpTo = Math.max(live.delay, live.sent);
        const upTo = Math.min(live.frames.home.length, live.frames.away.length) - live.delay;
        while (liveIdx < upTo && st.phase !== 'fulltime') { applyLiveCommands(); stepArcade(st, live.frames.home[liveIdx]!, live.frames.away[liveIdx]!); liveIdx++; liveTrace(); }
        eventIdx = st.events.length;
      }
    }
    if (import.meta.env.DEV) (window as unknown as { __arcadeState?: () => ArcadeState }).__arcadeState = () => st;
    const kick = () => sound.start();
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', kick, { once: true });
    const onVis = () => { if (!isLive && document.hidden && started && !ended && !replaying && !paused) { paused = true; pauseTab = 'menu'; refreshSquad(); } };
    document.addEventListener('visibilitychange', onVis);

    void (async () => {
      const { ArcadeRenderer, viewFlipFor } = await import('./renderer');
      if (disposed) return;
      const r = new ArcadeRenderer(viewFlipFor(mode === 'play' || mode === 'live' ? mySide : null), config.ambience, config.home.clubId);
      await r.init(host);
      if (disposed) { r.destroy(); return; }
      renderer = r;
      ready = true;
      r.render(st);
      updateHud();
      if (mode !== 'play') begin(); // live: the lobby already had the click + countdown
      last = performance.now();
      raf = requestAnimationFrame(frame);
    })();

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      clearTimeout(bannerTimer);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', kick);
      document.removeEventListener('visibilitychange', onVis);
      input?.destroy();
      sound.destroy();
      renderer?.destroy();
      renderer = null;
    };
  });

  const pct = (v: number) => `${Math.round(Math.max(0, Math.min(1, v)) * 100)}%`;
  const half = $derived(hud.half === 1 ? '1ª parte' : '2ª parte');
  /** Phones/tablets: the match takes the whole screen while playing. */
  const immersive = $derived(touchDevice && (mode === 'play' || mode === 'live') && started && !ended);
  const clock = $derived(`${String(hud.minute).padStart(2, '0')}'`);
</script>

<div bind:this={root} class="{immersive ? 'fixed inset-0 z-[70] h-[100dvh]' : 'relative h-full min-h-[320px]'} w-full select-none overflow-hidden bg-black text-white" style="touch-action: none">
  <div bind:this={host} class="absolute inset-0" role="img" aria-label="Campo de juego"></div>

  {#if ready}
    <!-- Scoreboard -->
    <div class="pointer-events-none absolute inset-x-0 top-2 flex justify-center">
      <div class="flex items-center gap-2 rounded-lg bg-black/70 px-3 py-1.5 text-sm font-bold shadow-lg sm:text-base" aria-live="off">
        <span class="inline-block h-3 w-3 rounded-sm border border-white/60" style="background:{config.home.kitPrimary}"></span>
        <span class="hidden sm:inline">{config.home.shortName}</span>
        <span class="rounded bg-base-100/20 px-2 font-mono text-lg tabular-nums sm:text-xl">{hud.home} - {hud.away}</span>
        <span class="hidden sm:inline">{config.away.shortName}</span>
        <span class="inline-block h-3 w-3 rounded-sm border border-white/60" style="background:{config.away.kitPrimary}"></span>
        <span class="ml-1 border-l border-white/30 pl-2 font-mono text-xs tabular-nums text-yellow-300 sm:text-sm">{clock} <span class="hidden text-white/70 sm:inline">{half}</span></span>
      </div>
    </div>

    <!-- Top-left buttons -->
    <div class="absolute left-2 top-2 flex gap-1">
      {#if mode !== 'live'}
        <button type="button" tabindex="-1" class="btn btn-xs btn-neutral opacity-80 sm:btn-sm" onclick={(e) => press(e, togglePause)} aria-label="Pausa">⏸</button>
      {:else if !paused}
        <button type="button" tabindex="-1" class="btn btn-xs btn-neutral opacity-80 sm:btn-sm" disabled={livePausesUsed >= LIVE_PAUSES_PER_SIDE}
          onclick={(e) => press(e, togglePause)} aria-label="Pausa (te quedan {LIVE_PAUSES_PER_SIDE - livePausesUsed})">⏸ {LIVE_PAUSES_PER_SIDE - livePausesUsed}</button>
      {/if}
      <button type="button" tabindex="-1" class="btn btn-xs btn-neutral opacity-80 sm:btn-sm" onclick={toggleMute} aria-label={muted ? 'Activar sonido' : 'Silenciar'} aria-pressed={muted}>{muted ? '🔇' : '🔊'}</button>
      {#if mode === 'replay'}
        <button type="button" tabindex="-1" class="btn btn-xs btn-neutral opacity-80 sm:btn-sm" onclick={(e) => press(e, () => (speed = speed === 1 ? 2 : 1))} aria-label="Velocidad de reproducción">x{speed}</button>
      {/if}
      {#if mode !== 'play' && mode !== 'live' && onExit}
        <button type="button" tabindex="-1" class="btn btn-xs btn-neutral opacity-80 sm:btn-sm" onclick={(e) => press(e, () => onExit?.())}>Cerrar</button>
      {/if}
    </div>

    <!-- Controlled player card -->
    {#if ctl && (mode === 'play' || mode === 'live')}
      <div class="pointer-events-none absolute left-2 top-12 w-32 rounded-lg bg-black/65 p-2 text-xs shadow-lg {touchDevice ? '' : 'sm:bottom-3 sm:top-auto sm:w-52 sm:text-sm'}">
        <div class="flex items-baseline gap-1.5">
          <span class="rounded bg-yellow-400 px-1.5 font-mono font-bold text-black">{ctl.number}</span>
          <span class="truncate font-bold">{ctl.name}</span>
        </div>
        <div class="mb-1 text-[10px] uppercase tracking-wide text-white/60 sm:text-xs">{ctl.role}</div>
        <div class="mb-1 flex items-center gap-1" title="Energía">
          <span class="w-14 text-white/70">Energía</span>
          <div class="h-1.5 flex-1 rounded bg-white/20"><div class="h-full rounded {hud.energy < 0.3 ? 'bg-red-500' : 'bg-lime-400'}" style="width:{pct(hud.energy)}"></div></div>
        </div>
        {#each ctl.attrs as a (a.label)}
          <div class="hidden items-center gap-1 {touchDevice ? '' : 'sm:flex'}">
            <span class="w-14 truncate text-white/70">{a.label}</span>
            <div class="h-1.5 flex-1 rounded bg-white/20"><div class="h-full rounded bg-sky-400" style="width:{pct(a.v)}"></div></div>
          </div>
        {/each}
      </div>
    {/if}

    <!-- Charge bar + hint -->
    <div class="pointer-events-none absolute inset-x-0 bottom-24 flex flex-col items-center gap-1 sm:bottom-6">
      {#if hud.hint}<div class="rounded bg-black/70 px-3 py-1 text-xs font-semibold">{hud.hint}</div>{/if}
      {#if hud.charge > 0.04}
        <div class="h-3 w-44 overflow-hidden rounded-full border border-white/60 bg-black/60" role="progressbar" aria-label={hud.chargeKind === 'shoot' ? 'Potencia de tiro' : 'Potencia de pase'} aria-valuenow={Math.round(hud.charge * 100)} aria-valuemin="0" aria-valuemax="100">
          <div class="h-full {hud.chargeKind === 'shoot' ? 'bg-gradient-to-r from-yellow-300 to-red-500' : 'bg-gradient-to-r from-sky-300 to-blue-500'}" style="width:{pct(hud.charge)}"></div>
        </div>
      {/if}
    </div>

    <!-- Banner -->
    <div class="pointer-events-none absolute inset-x-0 top-1/3 flex justify-center px-4" aria-live="polite">
      {#if banner}
        <div class="rounded-xl px-6 py-3 text-center shadow-2xl motion-safe:animate-pulse {banner.kind === 'goal' ? 'bg-yellow-400 text-black' : banner.kind === 'card-y' ? 'bg-yellow-300 text-black' : banner.kind === 'card-r' ? 'bg-red-600 text-white' : 'bg-black/75 text-white'}">
          <div class="font-extrabold {banner.kind === 'goal' ? 'text-4xl sm:text-6xl' : 'text-xl sm:text-3xl'}">{banner.title}</div>
          {#if banner.sub}<div class="mt-1 text-sm font-semibold sm:text-lg">{banner.sub}</div>{/if}
        </div>
      {/if}
    </div>

    {#if replaying}
      <div class="absolute inset-x-0 top-14 flex flex-col items-center gap-1">
        <div class="rounded bg-red-600 px-3 py-1 text-sm font-extrabold tracking-widest">REPETICIÓN</div>
        <button type="button" class="btn btn-xs btn-neutral" onclick={(e) => press(e, skipReplay)}>Saltar (Espacio)</button>
      </div>
    {/if}

    <!-- Touch controls -->
    {#if touchDevice && (mode === 'play' || mode === 'live') && started && !paused && !ended}
      <div
        bind:this={stickEl}
        class="absolute bottom-4 left-3 h-24 w-24 rounded-full sm:bottom-6 sm:left-6 sm:h-28 sm:w-28 border-2 border-white/40 bg-white/10"
        style="touch-action:none"
        role="presentation"
        onpointerdown={(e) => { stickId = e.pointerId; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); stickAt(e); }}
        onpointermove={(e) => { if (e.pointerId === stickId) stickAt(e); }}
        onpointerup={stickEnd}
        onpointercancel={stickEnd}
      >
        <div class="absolute left-1/2 top-1/2 h-12 w-12 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/50" style="transform:translate({thumb.x * 40 - 24}px,{thumb.y * 40 - 24}px);left:50%;top:50%"></div>
      </div>
      <div class="absolute bottom-4 right-3 flex items-end gap-2 sm:bottom-6 sm:right-4 sm:gap-3" style="touch-action:none">
        {#each [{ k: 'sprint', l: 'Sprint', c: 'bg-lime-500/60' }, { k: 'pass', l: 'Pasar', c: 'bg-sky-500/60' }, { k: 'shoot', l: 'Tirar', c: 'bg-red-500/60' }] as b (b.k)}
          <button
            type="button" tabindex="-1"
            class="h-14 w-14 rounded-full border-2 sm:h-16 sm:w-16 border-white/60 text-xs font-bold {b.c} active:brightness-125"
            style="touch-action:none"
            onpointerdown={(e) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); btn(b.k as 'pass' | 'shoot' | 'sprint', true); }}
            onpointerup={() => btn(b.k as 'pass' | 'shoot' | 'sprint', false)}
            onpointercancel={() => btn(b.k as 'pass' | 'shoot' | 'sprint', false)}
          >{b.l}</button>
        {/each}
      </div>
    {/if}

    <!-- Pre-kickoff -->
    {#if !started}
      <div class="absolute inset-0 flex items-center justify-center overflow-y-auto bg-black/80 p-4">
        <div class="max-w-lg text-center">
          <h2 class="mb-1 text-2xl font-extrabold sm:text-3xl">{config.home.name} <span class="text-yellow-300">vs</span> {config.away.name}</h2>
          <p class="mb-4 text-sm text-white/70">Controlas al {config.humanSide === 'away' ? config.away.shortName : config.home.shortName}. Ataca hacia arriba.</p>
          {#if touchDevice}
            <div class="mb-3 rounded-lg bg-white/10 p-3 text-left text-sm">
              <b>Joystick</b> a la izquierda · <b>Pasar / Tirar / Sprint</b> a la derecha<br />
              <b>Pasar</b>: toque = al pie, mantén = al hueco (centro desde la banda). Mantén <b>Tirar</b> para más potencia. Sin balón: <b>Tirar</b> pegado al rival = entrada, lejos = segada · <b>Pasar</b> = cambiar de jugador.
            </div>
          {:else}
            <div class="mb-4 grid grid-cols-1 gap-2 text-left text-sm sm:grid-cols-2">
              <div class="rounded-lg bg-white/10 p-3"><b>Teclado</b><br />Mover: flechas / WASD<br />Pasar: X / J / Espacio (toque = al pie, mantén = al hueco/centro)<br />Tirar: Z / K (mantén para potencia)<br />Sprint: Shift / L<br />Pausa: Esc / P</div>
              <div class="rounded-lg bg-white/10 p-3"><b>Mando</b><br />Mover: stick / cruceta<br />Pasar: A<br />Tirar: B / X<br />Sprint: RT / RB</div>
            </div>
            <p class="mb-4 text-xs text-white/60">Sin balón: Tirar pegado al rival = entrada, lejos = segada · Pasar = cambiar de jugador. Tras el tiro puedes curvar el balón con las flechas.</p>
          {/if}
          <button type="button" class="btn btn-warning btn-lg" onclick={begin}>¡A jugar!</button>
        </div>
      </div>
    {/if}

    {#if paused}
      <div class="absolute inset-0 flex items-center justify-center overflow-y-auto bg-black/80 p-3">
        <div class="w-full {pauseTab === 'subs' ? 'max-w-3xl' : 'max-w-md'}">
          {#if pauseTab === 'menu'}
            <div class="flex flex-col items-center gap-3">
              {#if isLive}
                <h2 class="text-3xl font-extrabold">{myPause ? 'Pausa' : 'Pausa del rival'}</h2>
                <p class="text-sm text-white/70" role="status">{myPause ? `Se reanuda sola en ${pauseClock}` : `Haciendo cambios · ${pauseClock}`}</p>
                {#if myPause}<button type="button" class="btn btn-primary w-48" onclick={(e) => press(e, togglePause)}>Reanudar</button>{/if}
              {:else}
                <h2 class="text-3xl font-extrabold">Pausa</h2>
                <button type="button" class="btn btn-primary w-48" onclick={(e) => press(e, togglePause)}>Continuar</button>
              {/if}
              {#if mode === 'play' || isLive}
                <button type="button" class="btn btn-neutral w-48" onclick={() => openTab('subs')}>Cambios ({squad?.used ?? 0}/{MAX_SUBS})</button>
                <button type="button" class="btn btn-neutral w-48" onclick={() => openTab('tactics')}>Táctica</button>
              {/if}
              {#if onExit}<button type="button" class="btn btn-ghost btn-sm" onclick={() => onExit?.()}>Salir</button>{/if}
            </div>
          {:else if pauseTab === 'subs' && squad}
            <div class="rounded-xl bg-base-300/95 p-3 text-sm">
              <div class="mb-2 flex items-center justify-between">
                <h2 class="text-lg font-bold">Cambios <span class="text-white/60">{squad.used}/{MAX_SUBS}</span> <span class="ml-1 text-xs font-normal text-white/50">{squad.formation}</span></h2>
                <button type="button" class="btn btn-ghost btn-xs" onclick={() => (pauseTab = 'menu')}>← Volver</button>
              </div>
              <!-- Pending change: who goes off for whom, and how each rates in that position -->
              <div class="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-black/40 px-3 py-2" aria-live="polite">
                <div class="min-w-0">
                  <span class="text-red-400">▼ Sale</span>
                  {#if outRow}<b class="ml-1">{outRow.number} {outRow.name}</b> <span class="text-white/60">· {outRow.pos} {outRow.rating}</span>{:else}<span class="ml-1 text-white/50">elige en el campo</span>{/if}
                </div>
                <div class="min-w-0">
                  <span class="text-lime-400">▲ Entra</span>
                  {#if inRow && outRow}<b class="ml-1">{inRow.number} {inRow.name}</b> <span class="text-white/60">· {outRow.pos} {positionRating(inRow.attrs, outRow.pos)}</span>{:else}<span class="ml-1 text-white/50">elige en el banquillo</span>{/if}
                </div>
                <button type="button" class="btn btn-warning btn-sm ml-auto" disabled={!outRow || !inRow}
                  onclick={() => subOut && subIn && issue({ kind: 'sub', outId: subOut, inId: subIn })}>Confirmar cambio</button>
              </div>
              <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <ul class="flex flex-col gap-1" aria-label="En el campo">
                  {#each squad.onPitch as p (p.id)}
                    <li>
                      <button type="button" disabled={p.sentOff || squad.used >= MAX_SUBS || squad.bench.length === 0}
                        class="flex w-full items-center gap-2 rounded px-2 py-1 text-left {subOut === p.id ? 'bg-red-500/80' : 'bg-white/10 hover:bg-white/20'} disabled:opacity-40"
                        aria-pressed={subOut === p.id} onclick={() => { subOut = subOut === p.id ? null : p.id; }}>
                        <span class="w-9 rounded bg-black/40 text-center font-mono text-[10px]">{p.pos}</span>
                        <span class="w-5 font-mono text-xs">{p.number}</span>
                        <span class="flex-1 truncate">{p.name}{p.yellow ? ' 🟨' : ''}{p.sentOff ? ' 🟥' : ''}</span>
                        <span class="w-6 text-right font-mono font-bold">{p.rating}</span>
                        <span class="h-1.5 w-10 rounded bg-white/20" title="Energía"><span class="block h-full rounded {p.energy < 0.35 ? 'bg-red-500' : p.energy < 0.6 ? 'bg-yellow-400' : 'bg-lime-400'}" style="width:{pct(p.energy)}"></span></span>
                      </button>
                    </li>
                  {/each}
                </ul>
                <div>
                  <ul class="flex flex-col gap-1" aria-label="Banquillo">
                    {#each squad.bench as b (b.id)}
                      {@const r = outRow ? positionRating(b.attrs, outRow.pos) : null}
                      <li>
                        <button type="button" disabled={!outRow}
                          class="flex w-full items-center gap-2 rounded px-2 py-1 text-left {subIn === b.id ? 'bg-lime-600/80' : 'bg-white/10 hover:bg-white/20'} disabled:opacity-40"
                          aria-pressed={subIn === b.id} onclick={() => { subIn = subIn === b.id ? null : b.id; }}>
                          <span class="w-9 text-center text-[10px] uppercase text-white/60">{ROLE_SHORT[b.role] ?? b.role}</span>
                          <span class="w-5 font-mono text-xs">{b.number}</span>
                          <span class="flex-1 truncate">{b.name}</span>
                          {#if r !== null && outRow}
                            <span class="w-6 text-right font-mono font-bold {r > outRow.rating ? 'text-lime-400' : r < outRow.rating - 4 ? 'text-red-400' : ''}">{r}</span>
                          {/if}
                        </button>
                      </li>
                    {:else}
                      <li class="text-xs text-white/50">No quedan suplentes.</li>
                    {/each}
                  </ul>
                  {#if squad.made.length}
                    <div class="mt-3 text-xs text-white/70">
                      <div class="mb-1 font-semibold text-white/50">Cambios hechos</div>
                      {#each squad.made as m, i (i)}
                        <div class="truncate">{m.minute}' · <span class="text-red-400">▼</span> {m.out} <span class="text-lime-400">▲</span> {m.in} <span class="text-white/50">({m.pos})</span></div>
                      {/each}
                    </div>
                  {/if}
                </div>
              </div>
              <p class="mt-2 text-[11px] text-white/50">El número es la valoración (0-99) en esa posición; el suplente se valora en la posición del que sale.</p>
            </div>
          {:else if pauseTab === 'tactics' && squad}
            <div class="rounded-xl bg-base-300/90 p-3 text-sm">
              <div class="mb-2 flex items-center justify-between">
                <h2 class="text-lg font-bold">Táctica</h2>
                <button type="button" class="btn btn-ghost btn-xs" onclick={() => (pauseTab = 'menu')}>← Volver</button>
              </div>
              <div class="mb-1 text-xs text-white/60">Formación</div>
              <div class="mb-3 grid grid-cols-4 gap-1">
                {#each FORMATION_OPTS as f (f)}
                  <button type="button" class="btn btn-sm {squad.formation === f ? 'btn-warning' : 'btn-neutral'}" aria-pressed={squad.formation === f}
                    onclick={() => issue({ kind: 'formation', formation: f })}>{f}</button>
                {/each}
              </div>
              <div class="mb-1 text-xs text-white/60">Mentalidad</div>
              <div class="grid grid-cols-3 gap-1">
                {#each MENTALITY_OPTS as m (m.v)}
                  <button type="button" class="btn btn-sm {squad.mentality === m.v ? 'btn-warning' : 'btn-neutral'}" aria-pressed={squad.mentality === m.v}
                    onclick={() => issue({ kind: 'mentality', mentality: m.v })}>{m.label}</button>
                {/each}
              </div>
              <p class="mt-2 text-xs text-white/50">Ofensiva adelanta la línea y suma gente al ataque; defensiva junta al equipo atrás.</p>
            </div>
          {/if}
        </div>
      </div>
    {/if}

    {#if ended && mode !== 'play' && mode !== 'live'}
      <div class="absolute inset-x-0 bottom-6 flex justify-center gap-2">
        {#if mode === 'highlight'}<button type="button" class="btn btn-sm btn-primary" onclick={restartHighlight}>Ver otra vez</button>{/if}
        {#if onExit}<button type="button" class="btn btn-sm btn-neutral" onclick={() => onExit?.()}>Cerrar</button>{/if}
      </div>
    {/if}
    {#if waiting && !ended && !paused}
      <div class="pointer-events-none absolute inset-x-0 top-14 flex justify-center">
        <div class="rounded-lg bg-black/75 px-4 py-2 text-sm font-semibold" role="status">Esperando al rival…</div>
      </div>
    {/if}
    {#if ended && (mode === 'play' || mode === 'live')}
      <div class="absolute inset-x-0 bottom-6 flex justify-center">
        <div class="rounded-lg bg-black/80 px-5 py-3 text-center">
          <div class="text-xl font-extrabold">Final: {hud.home} - {hud.away}</div>
          {#if onExit}<button type="button" class="btn btn-sm btn-primary mt-2" onclick={() => onExit?.()}>Continuar</button>{/if}
        </div>
      </div>
    {/if}
  {/if}
</div>
