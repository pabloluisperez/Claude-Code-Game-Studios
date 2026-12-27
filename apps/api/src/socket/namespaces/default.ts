import type { Server } from 'socket.io';
import type {
  ServerToClientEvents,
  ClientToServerEvents,
  InterServerEvents,
  SocketData
} from '@smt/shared/types/socket';
import { logger } from '../../lib/logger.js';
import { clubBelongsToUser } from '../../modules/museum/repo.js';

export function defaultNamespace(
  io: Server<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>
): void {
  io.on('connection', (socket) => {
    logger.debug({ socketId: socket.id, userId: socket.data.userId }, 'socket connected');

    socket.on('club:subscribe', async (clubId) => {
      if (typeof clubId !== 'string' || !(await clubBelongsToUser(socket.data.userId, clubId).catch(() => false))) return;
      socket.join(`club:${clubId}`);
      logger.debug({ userId: socket.data.userId, clubId }, 'subscribed to club room');
    });

    socket.on('club:unsubscribe', (clubId) => {
      socket.leave(`club:${clubId}`);
    });

    socket.on('disconnect', (reason) => {
      logger.debug({ socketId: socket.id, reason }, 'socket disconnected');
    });
  });
}
