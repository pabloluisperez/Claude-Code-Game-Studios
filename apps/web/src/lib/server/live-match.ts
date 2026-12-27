/**
 * Live 1v1 friendlies — rooms (ADR-036). The realtime part (lockstep relay,
 * official score) lives in the API's /live socket namespace; this module
 * creates/joins rooms and freezes both XIs into the shared ArcadeConfig.
 * Friendlies never touch either career.
 */
import { randomInt } from 'node:crypto';
import { db, liveMatches, playthroughs, clubs, users, eq, and, or, desc, inArray, gt } from '@smt/db';
import { arcade } from '@smt/shared';
import { loadArcadeTeam, resolveKitClash, stadiumAmbience, parseLength } from './arcade-match';

export type LiveRow = typeof liveMatches.$inferSelect;

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

/** Open a room (cancels the host's previous unstarted rooms). */
export async function createLiveMatch(hostUserId: string, hostPlaythroughId: string, lengthMinutes: number, invitedUserId: string | null = null): Promise<LiveRow | null> {
  if (invitedUserId === hostUserId) return null;
  await db
    .update(liveMatches)
    .set({ state: 'cancelled' })
    .where(and(eq(liveMatches.hostUserId, hostUserId), inArray(liveMatches.state, ['waiting', 'ready'])));
  for (let i = 0; i < 5; i++) {
    const [row] = await db
      .insert(liveMatches)
      .values({ code: newCode(), hostUserId, hostPlaythroughId, invitedUserId, lengthMinutes: parseLength(String(lengthMinutes)) })
      .onConflictDoNothing()
      .returning();
    if (row) return row;
  }
  return null;
}

export async function loadLiveMatch(idOrCode: string): Promise<LiveRow | null> {
  const isId = /^[0-9a-f-]{36}$/i.test(idOrCode);
  const code = idOrCode.trim().toUpperCase();
  if (!isId && !/^[A-Z0-9]{6}$/.test(code)) return null;
  const [row] = await db.select().from(liveMatches).where(isId ? eq(liveMatches.id, idOrCode) : eq(liveMatches.code, code)).limit(1);
  return row ?? null;
}

export type JoinResult = { ok: true } | { ok: false; error: string };

/** Guest joins: both XIs are frozen now (host at home, in his stadium). */
export async function joinLiveMatch(row: LiveRow, guestUserId: string, guestPlaythroughId: string): Promise<JoinResult> {
  if (row.hostUserId === guestUserId) return { ok: false, error: 'Es tu propia sala: comparte el enlace con tu rival.' };
  if (row.state !== 'waiting') return { ok: false, error: 'Esta sala ya no admite rivales.' };
  if (row.invitedUserId && row.invitedUserId !== guestUserId) return { ok: false, error: 'Esta invitación es para otro manager.' };
  const [[host], [guest]] = await Promise.all([
    db.select({ clubId: playthroughs.clubId }).from(playthroughs).where(eq(playthroughs.id, row.hostPlaythroughId)).limit(1),
    db.select({ clubId: playthroughs.clubId }).from(playthroughs).where(eq(playthroughs.id, guestPlaythroughId)).limit(1),
  ]);
  if (!host || !guest) return { ok: false, error: 'Carrera no encontrada.' };
  const [home, awayRaw] = await Promise.all([loadArcadeTeam(host.clubId), loadArcadeTeam(guest.clubId)]);
  if (!home) return { ok: false, error: 'El anfitrión no tiene once disponible.' };
  if (!awayRaw) return { ok: false, error: 'No tienes once disponible (lesiones o sanciones).' };
  const config: arcade.ArcadeConfig = {
    seed: `live:${row.id}`,
    home,
    away: resolveKitClash(home, awayRaw),
    humanSide: 'both',
    difficulty: 'normal',
    halfSeconds: (row.lengthMinutes * 60) / 2,
    ambience: await stadiumAmbience(row.hostPlaythroughId, host.clubId, host.clubId),
    engineVersion: arcade.ARCADE_ENGINE_VERSION,
  };
  const res = await db
    .update(liveMatches)
    .set({ guestUserId, guestPlaythroughId, config: config as unknown as object, state: 'ready' })
    .where(and(eq(liveMatches.id, row.id), eq(liveMatches.state, 'waiting')))
    .returning({ id: liveMatches.id });
  return res.length ? { ok: true } : { ok: false, error: 'Otro manager se te adelantó.' };
}

/**
 * Rematch room after a finished match: the asker hosts (in their stadium) and
 * only the old rival may join. Reuses the asker's own pending rematch if any.
 */
export async function rematchFor(row: LiveRow, userId: string): Promise<LiveRow | null> {
  const done = row.state === 'completed' || row.state === 'abandoned';
  const rival = row.hostUserId === userId ? row.guestUserId : row.guestUserId === userId ? row.hostUserId : null;
  if (!done || !rival) return null;
  // Either side already asked (both may click at once) → reuse that room.
  const pending = (await pendingRematch(rival, userId, row.createdAt)) ?? (await pendingRematch(userId, rival, row.createdAt));
  if (pending) return pending;
  const mine = await db
    .select({ id: playthroughs.id })
    .from(playthroughs)
    .where(eq(playthroughs.id, row.hostUserId === userId ? row.hostPlaythroughId : row.guestPlaythroughId!))
    .limit(1);
  if (!mine[0]) return null;
  return createLiveMatch(userId, mine[0].id, row.lengthMinutes, rival);
}

/** A waiting room hosted by `hostUserId` inviting `invitedUserId`, opened after `since`. */
export async function pendingRematch(hostUserId: string, invitedUserId: string, since: Date): Promise<LiveRow | null> {
  const [r] = await db
    .select()
    .from(liveMatches)
    .where(and(eq(liveMatches.hostUserId, hostUserId), eq(liveMatches.invitedUserId, invitedUserId), eq(liveMatches.state, 'waiting'), gt(liveMatches.createdAt, since)))
    .orderBy(desc(liveMatches.createdAt))
    .limit(1);
  return r ?? null;
}

export async function cancelLiveMatch(id: string, hostUserId: string): Promise<void> {
  await db
    .update(liveMatches)
    .set({ state: 'cancelled' })
    .where(and(eq(liveMatches.id, id), eq(liveMatches.hostUserId, hostUserId), inArray(liveMatches.state, ['waiting', 'ready'])));
}

/** Club + manager names for the two careers of a room. */
export async function liveParticipants(row: LiveRow) {
  const ids = [row.hostPlaythroughId, row.guestPlaythroughId].filter((x): x is string => Boolean(x));
  const rows = await db
    .select({ pt: playthroughs.id, clubName: clubs.name, kitPrimary: clubs.kitPrimaryColor, kitSecondary: clubs.kitSecondaryColor, username: users.username })
    .from(playthroughs)
    .innerJoin(clubs, eq(clubs.id, playthroughs.clubId))
    .innerJoin(users, eq(users.id, playthroughs.userId))
    .where(inArray(playthroughs.id, ids));
  const by = (id: string | null) => rows.find((r) => r.pt === id) ?? null;
  return { host: by(row.hostPlaythroughId), guest: by(row.guestPlaythroughId) };
}

/** Pending invitations for a user + their recent live friendlies. */
export async function liveOverview(userId: string) {
  const invites = await db
    .select({ id: liveMatches.id, code: liveMatches.code, lengthMinutes: liveMatches.lengthMinutes, createdAt: liveMatches.createdAt, hostUser: users.username, hostClub: clubs.name })
    .from(liveMatches)
    .innerJoin(users, eq(users.id, liveMatches.hostUserId))
    .innerJoin(playthroughs, eq(playthroughs.id, liveMatches.hostPlaythroughId))
    .innerJoin(clubs, eq(clubs.id, playthroughs.clubId))
    .where(and(eq(liveMatches.invitedUserId, userId), eq(liveMatches.state, 'waiting')))
    .orderBy(desc(liveMatches.createdAt))
    .limit(10);
  const recent = await db
    .select({ id: liveMatches.id, state: liveMatches.state, homeScore: liveMatches.homeScore, awayScore: liveMatches.awayScore, hostUserId: liveMatches.hostUserId, config: liveMatches.config, completedAt: liveMatches.completedAt })
    .from(liveMatches)
    .where(and(or(eq(liveMatches.hostUserId, userId), eq(liveMatches.guestUserId, userId)), inArray(liveMatches.state, ['completed', 'abandoned', 'ready', 'playing'])))
    .orderBy(desc(liveMatches.createdAt))
    .limit(10);
  return {
    invites,
    recent: recent.map(({ config, ...r }) => {
      const c = config as arcade.ArcadeConfig | null;
      return { ...r, homeName: c?.home.name ?? '?', awayName: c?.away.name ?? '?', mySide: r.hostUserId === userId ? ('home' as const) : ('away' as const) };
    }),
  };
}
