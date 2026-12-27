/**
 * Live 1v1 friendlies — rooms (ADR-036). The realtime part (lockstep relay,
 * official score) lives in the API's /live socket namespace; this module
 * creates/joins rooms and freezes both XIs into the shared ArcadeConfig.
 * Friendlies never touch either career.
 */
import { randomInt } from 'node:crypto';
import { notify } from './push';
import { db, liveMatches, playthroughs, clubs, users, eq, and, or, desc, asc, inArray, gt, ne, sql } from '@smt/db';
import { arcade } from '@smt/shared';
import { loadArcadeTeam, resolveKitClash, stadiumAmbience, parseLength } from './arcade-match';

export type LiveRow = typeof liveMatches.$inferSelect;

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

/** Open a room (cancels the host's previous unstarted rooms). */
export async function createLiveMatch(hostUserId: string, hostPlaythroughId: string, lengthMinutes: number, invitedUserId: string | null = null, quick = false): Promise<LiveRow | null> {
  if (invitedUserId === hostUserId) return null;
  await db
    .update(liveMatches)
    .set({ state: 'cancelled' })
    .where(and(eq(liveMatches.hostUserId, hostUserId), inArray(liveMatches.state, ['waiting', 'ready'])));
  for (let i = 0; i < 5; i++) {
    const [row] = await db
      .insert(liveMatches)
      .values({ code: newCode(), hostUserId, hostPlaythroughId, invitedUserId, quick, lengthMinutes: parseLength(String(lengthMinutes)) })
      .onConflictDoNothing()
      .returning();
    if (row) {
      if (invitedUserId) notify(invitedUserId, { title: 'Te invitan a un amistoso en directo', body: `Partido de ${row.lengthMinutes} min: entra antes de que se cierre la sala.`, url: `/directo/${row.id}` });
      return row;
    }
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

/** Quick match ("Buscar rival"): rooms older than this are no longer matched. */
export const QUICK_WINDOW_MS = 3 * 60_000;
export const QUICK_LENGTH_MIN = 6;

const quickOpen = (excludeUserId: string, since: Date) =>
  and(eq(liveMatches.quick, true), eq(liveMatches.state, 'waiting'), ne(liveMatches.hostUserId, excludeUserId), gt(liveMatches.createdAt, since));

/** Quick rooms of other managers still waiting for a rival. */
export async function quickSearching(userId: string, now = new Date()): Promise<number> {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(liveMatches).where(quickOpen(userId, new Date(now.getTime() - QUICK_WINDOW_MS)));
  return r?.n ?? 0;
}

/**
 * Join the oldest open quick room of another manager; if none, open one.
 * Race-safety: joinLiveMatch is a conditional UPDATE (state='waiting'), so two
 * joiners can't take the same room. Two managers who both open rooms at once
 * converge: after inserting, the newer room (by createdAt, id) cancels itself
 * and joins the older one.
 */
export async function quickMatch(userId: string, playthroughId: string, now = new Date()): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const since = new Date(now.getTime() - QUICK_WINDOW_MS);
  const tryJoin = async (mine: LiveRow | null): Promise<string | null> => {
    const open = await db.select().from(liveMatches).where(quickOpen(userId, since)).orderBy(asc(liveMatches.createdAt), asc(liveMatches.id)).limit(5);
    for (const room of open) {
      if (mine && (room.createdAt > mine.createdAt || (room.createdAt.getTime() === mine.createdAt.getTime() && room.id > mine.id))) break;
      if ((await joinLiveMatch(room, userId, playthroughId)).ok) return room.id;
    }
    return null;
  };
  const joined = await tryJoin(null);
  if (joined) return { ok: true, id: joined };
  const mine = await createLiveMatch(userId, playthroughId, QUICK_LENGTH_MIN, null, true);
  if (!mine) return { ok: false, error: 'No se pudo abrir la búsqueda.' };
  const older = await tryJoin(mine);
  if (older) {
    await cancelLiveMatch(mine.id, userId);
    return { ok: true, id: older };
  }
  return { ok: true, id: mine.id };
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
    searching: await quickSearching(userId),
    recent: recent.map(({ config, ...r }) => {
      const c = config as arcade.ArcadeConfig | null;
      return { ...r, homeName: c?.home.name ?? '?', awayName: c?.away.name ?? '?', mySide: r.hostUserId === userId ? ('home' as const) : ('away' as const) };
    }),
  };
}
