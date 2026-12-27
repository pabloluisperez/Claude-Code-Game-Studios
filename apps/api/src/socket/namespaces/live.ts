/**
 * Socket.IO `/live` namespace — live 1v1 lockstep relay (ADR-036).
 *
 * live:join(matchId) → the session cookie decides the side (host = home,
 * guest = away). When both are connected the match starts; every complete
 * tick is relayed to both. A side that disconnects (or stops sending) for
 * LIVE_RECONNECT_MS forfeits 0–3; rejoining in time resumes with the full
 * frame history. The result + both input logs are persisted to live_matches.
 */
import type { Namespace, Server, Socket } from 'socket.io';
import { db, liveMatches, eq } from '@smt/db';
import { arcade } from '@smt/shared';
import {
  LIVE_INPUT_DELAY,
  LIVE_RECONNECT_MS,
  type LiveClientToServerEvents,
  type LiveServerToClientEvents,
} from '@smt/shared/types/live';
import { validateSessionToken } from '../../auth/session.js';
import { logger } from '../../lib/logger.js';
import { LiveRoom, type RoomResult } from '../../modules/live/room.js';

type Side = 'home' | 'away';
type LiveSocket = Socket<LiveClientToServerEvents, LiveServerToClientEvents, Record<string, never>, { userId: string; matchId?: string; side?: Side }>;

interface Active {
  room: LiveRoom | null;
  sockets: Partial<Record<Side, LiveSocket>>;
  dropTimers: Partial<Record<Side, ReturnType<typeof setTimeout>>>;
  pauseTimer?: ReturnType<typeof setTimeout>;
  config: arcade.ArcadeConfig;
}

const active = new Map<string, Active>();

export function liveNamespace(io: Server): void {
  const ns = io.of('/live') as unknown as Namespace<LiveClientToServerEvents, LiveServerToClientEvents, Record<string, never>, LiveSocket['data']>;

  // Namespaces don't inherit the default namespace's auth: validate here.
  ns.use(async (socket, next) => {
    const token = /session=([^;]+)/.exec(socket.handshake.headers.cookie ?? '')?.[1];
    const ctx = token ? await validateSessionToken(token) : null;
    if (!ctx) return next(new Error('Unauthorized'));
    socket.data.userId = ctx.user.id;
    next();
  });

  const roomName = (id: string) => `live:${id}`;

  async function persist(matchId: string, r: RoomResult): Promise<void> {
    await db
      .update(liveMatches)
      .set({
        state: r.forfeitSide ? 'abandoned' : 'completed',
        homeScore: r.homeScore,
        awayScore: r.awayScore,
        forfeitSide: r.forfeitSide,
        homeLog: r.homeLog,
        awayLog: r.awayLog,
        commands: r.commands,
        completedAt: new Date(),
      })
      .where(eq(liveMatches.id, matchId));
  }

  async function end(matchId: string, a: Active, r: RoomResult): Promise<void> {
    for (const t of Object.values(a.dropTimers)) clearTimeout(t);
    clearTimeout(a.pauseTimer);
    active.delete(matchId);
    try {
      await persist(matchId, r);
    } catch (err) {
      logger.error({ err, matchId }, 'live: persist failed');
    }
    ns.to(roomName(matchId)).emit('live:end', { homeScore: r.homeScore, awayScore: r.awayScore, forfeitSide: r.forfeitSide });
  }

  function startIfReady(matchId: string, a: Active): void {
    if (a.room || !a.sockets.home || !a.sockets.away) return;
    a.room = new LiveRoom(a.config, LIVE_INPUT_DELAY, Date.now());
    void db.update(liveMatches).set({ state: 'playing', startedAt: new Date() }).where(eq(liveMatches.id, matchId)).catch(() => {});
    for (const side of ['home', 'away'] as const) {
      a.sockets[side]!.emit('live:start', {
        config: a.config, side, delay: LIVE_INPUT_DELAY, frames: { home: [], away: [] }, sent: LIVE_INPUT_DELAY,
        commands: [], pause: null, pausesUsed: { home: 0, away: 0 },
      });
    }
    // Ticks 1..delay are pre-filled: relay them right away so both start moving.
    const first = a.room.flush();
    if (first) ns.to(roomName(matchId)).emit('live:frames', first);
  }

  ns.on('connection', (socket: LiveSocket) => {
    socket.on('live:join', async (matchId) => {
      if (typeof matchId !== 'string' || !/^[0-9a-f-]{36}$/i.test(matchId)) return;
      const [row] = await db.select().from(liveMatches).where(eq(liveMatches.id, matchId)).limit(1);
      if (!row) return void socket.emit('live:error', { message: 'Partido no encontrado.' });
      const side: Side | null = row.hostUserId === socket.data.userId ? 'home' : row.guestUserId === socket.data.userId ? 'away' : null;
      if (!side) return void socket.emit('live:error', { message: 'No juegas este partido.' });
      if (row.state === 'completed' || row.state === 'abandoned') {
        return void socket.emit('live:end', { homeScore: row.homeScore ?? 0, awayScore: row.awayScore ?? 0, forfeitSide: (row.forfeitSide as Side | null) ?? null });
      }
      if (!row.config || (row.state !== 'ready' && row.state !== 'playing')) return void socket.emit('live:error', { message: 'El rival aún no ha entrado en la sala.' });

      let a = active.get(matchId);
      if (!a) {
        // (A server restart mid-match loses the room: the match restarts from kick-off.)
        a = { room: null, sockets: {}, dropTimers: {}, config: row.config as arcade.ArcadeConfig };
        active.set(matchId, a);
      }
      const prev = a.sockets[side];
      if (prev && prev.id !== socket.id) prev.disconnect(true);
      a.sockets[side] = socket;
      socket.data.matchId = matchId;
      socket.data.side = side;
      clearTimeout(a.dropTimers[side]);
      delete a.dropTimers[side];
      await socket.join(roomName(matchId));

      if (a.room) {
        // Resume: full history, then tell the rival we're back.
        const r = a.room;
        socket.emit('live:start', {
          config: a.config, side, delay: r.delay, frames: r.frames(), sent: r.inputs[side].length,
          commands: r.commands, pause: r.paused ? { side: r.paused.side, remainingMs: Math.max(0, r.paused.until - Date.now()) } : null,
          pausesUsed: { ...r.pausesUsed },
        });
        socket.to(roomName(matchId)).emit('live:opponent', { connected: true });
      } else {
        socket.emit('live:waiting');
        startIfReady(matchId, a);
      }
    });

    socket.on('live:input', (t, mask) => {
      const { matchId, side } = socket.data;
      if (!matchId || !side) return;
      const a = active.get(matchId);
      if (!a?.room || a.sockets[side]?.id !== socket.id) return;
      const frames = a.room.addInput(side, t, mask, Date.now());
      if (frames) ns.to(roomName(matchId)).emit('live:frames', frames);
      if (a.room.result) void end(matchId, a, a.room.result);
    });

    /** Resume (manual or timeout) and relay whatever both sides sent meanwhile. */
    function resume(matchId: string, a: Active, side: Side | null): void {
      if (!a.room?.resume(side, Date.now())) return;
      clearTimeout(a.pauseTimer);
      ns.to(roomName(matchId)).emit('live:resumed');
      const frames = a.room.flush();
      if (frames) ns.to(roomName(matchId)).emit('live:frames', frames);
      if (a.room.result) void end(matchId, a, a.room.result);
    }

    const mine = (): { matchId: string; side: Side; a: Active & { room: LiveRoom } } | null => {
      const { matchId, side } = socket.data;
      const a = matchId ? active.get(matchId) : undefined;
      if (!matchId || !side || !a?.room || a.sockets[side]?.id !== socket.id) return null;
      return { matchId, side, a: a as Active & { room: LiveRoom } };
    };

    socket.on('live:pause', () => {
      const m = mine();
      const until = m?.a.room.pause(m.side, Date.now());
      if (!m || until == null) return;
      ns.to(roomName(m.matchId)).emit('live:paused', { side: m.side, remainingMs: until - Date.now() });
      m.a.pauseTimer = setTimeout(() => resume(m.matchId, m.a, null), until - Date.now());
    });

    socket.on('live:resume', () => {
      const m = mine();
      if (m) resume(m.matchId, m.a, m.side);
    });

    socket.on('live:command', (raw) => {
      const m = mine();
      const cmd = m?.a.room.command(m.side, raw);
      if (m && cmd) ns.to(roomName(m.matchId)).emit('live:command', cmd);
    });

    socket.on('disconnect', () => {
      const { matchId, side } = socket.data;
      if (!matchId || !side) return;
      const a = active.get(matchId);
      if (!a || a.sockets[side]?.id !== socket.id) return;
      delete a.sockets[side];
      if (!a.room) {
        if (!a.sockets.home && !a.sockets.away) active.delete(matchId);
        return;
      }
      ns.to(roomName(matchId)).emit('live:opponent', { connected: false });
      const arm = (): void => {
        a.dropTimers[side] = setTimeout(() => {
          const cur = active.get(matchId);
          if (!cur?.room || cur.sockets[side]) return;
          if (cur.room.paused) return arm(); // a pause doesn't count against the reconnect window
          void end(matchId, cur, cur.room.forfeit(side));
        }, LIVE_RECONNECT_MS);
      };
      arm();
    });
  });

  // Stall watchdog: connected but not sending (frozen tab) → forfeit too.
  setInterval(() => {
    const now = Date.now();
    for (const [matchId, a] of active) {
      const side = a.room?.stalled(now, LIVE_RECONNECT_MS);
      if (a.room && side) void end(matchId, a, a.room.forfeit(side));
    }
  }, 2000).unref();
}
