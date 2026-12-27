/**
 * Socket.IO `/match` namespace.
 *
 * Clients call `match:join` with a match session id (or fixture id, when used
 * in replay mode); the server adds the socket to the corresponding room.
 * Subsequent `match:event` emissions (from match-worker or the replay action)
 * land in this room.
 *
 * Story: MATCH-SIM-018 + Match-live wiring
 * Control Manifest: 2026-05-19
 */

import type { Server } from 'socket.io';
import { db, fixtures, clubs, and, or, eq } from '@smt/db';
import { validateSessionToken } from '../../auth/session.js';
import { logger } from '../../lib/logger.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True when the fixture involves a club managed by `userId`. */
export async function fixtureBelongsToUser(userId: string, fixtureId: string): Promise<boolean> {
  if (!UUID.test(fixtureId)) return false;
  const [row] = await db
    .select({ id: fixtures.id })
    .from(fixtures)
    .innerJoin(clubs, or(eq(clubs.id, fixtures.homeClubId), eq(clubs.id, fixtures.awayClubId)))
    .where(and(eq(fixtures.id, fixtureId), eq(clubs.managerId, userId)))
    .limit(1);
  return !!row;
}

export function matchNamespace(io: Server): void {
  const ns = io.of('/match');

  // Namespaces don't inherit the default namespace's auth: validate here (same as /live).
  ns.use(async (socket, next) => {
    const token = /session=([^;]+)/.exec(socket.handshake.headers.cookie ?? '')?.[1];
    const ctx = token ? await validateSessionToken(token) : null;
    if (!ctx) return next(new Error('Unauthorized'));
    socket.data.userId = ctx.user.id;
    next();
  });

  ns.on('connection', (socket) => {
    logger.debug({ socketId: socket.id, ns: '/match' }, 'match socket connected');

    socket.on('match:join', async (matchSessionId: string) => {
      if (typeof matchSessionId !== 'string' || matchSessionId.length === 0) return;
      if (!(await fixtureBelongsToUser(socket.data.userId as string, matchSessionId).catch(() => false))) return;
      socket.join(`match:${matchSessionId}`);
      logger.debug(
        { socketId: socket.id, matchSessionId },
        'socket joined match room',
      );
      socket.emit('match:joined', { matchSessionId });
    });

    socket.on('match:leave', (matchSessionId: string) => {
      if (typeof matchSessionId !== 'string') return;
      socket.leave(`match:${matchSessionId}`);
    });

    socket.on('disconnect', (reason) => {
      logger.debug({ socketId: socket.id, reason }, 'match socket disconnected');
    });
  });
}
