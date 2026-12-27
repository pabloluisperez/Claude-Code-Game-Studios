/**
 * Launch bots (ADR-037): AI managers that keep the community alive at launch.
 *
 * A bot is a real `users` row (`is_bot = true`, unusable password) with a
 * real career created through the same path as players (createCareer). Bots
 * only act through the same functions and rules as people: advance weeks,
 * daily fan visits (capped), ghost challenges (daily limits, ELO, server
 * replay) played by the human-proxy arcade bot — so every bot match has a
 * real, watchable replay. Each bot has a stable personality derived from its
 * id: activity level, play skill and active hours (Europe/Madrid).
 */
import { randomBytes } from 'node:crypto';
import { db, users, playthroughs, calendarEvents, fixtures, loadAdvanceContext, eq, and, or, ne, desc, inArray, lte, sql } from '@smt/db';
import { arcade } from '@smt/shared';
import { createCareer } from './career';
import { setPublic, fanVisit, createChallenge, findPublicCareer, loadChallenge, autoPlayChallenge, type CareerRef } from './community';
import { advanceDays, daysUntilNextBoundary } from './advance-orchestrator';
import { playSingleFixture } from './match-day-runner';
import { emitUserMatchResultEffects } from './user-match-result';
import { cupTick, currentCup, joinCup, legFor } from './cup';
import { seasonTick } from './elo-season';
import { cupEntries, cupTies } from '@smt/db';

// ── Identity generation ────────────────────────────────────────────────────
const NAMES = ['javi', 'paco', 'iker', 'sergio', 'laura', 'marta', 'nacho', 'kike', 'dani', 'alex', 'unai', 'pablo', 'rocio', 'jose', 'lucia', 'mikel', 'carlos', 'ruben', 'ainhoa', 'adri', 'toni', 'manu', 'edu', 'irene', 'raul', 'borja', 'oscar', 'nerea', 'xabi', 'pepe', 'alba', 'hugo', 'aitor', 'sara', 'gorka', 'paula', 'victor', 'jon', 'cris', 'fran', 'quique', 'lorena', 'samu', 'ane', 'luismi', 'chema', 'bea', 'alvaro', 'jorge', 'eneko', 'nuria', 'santi', 'ivan', 'mario', 'teresa', 'koldo', 'elena', 'diego', 'josete', 'maialen'];
const TAGS = ['', '_fc', '_cf', 'gol', '10', '_manager', 'elmister', '_tactico', '9', '_ultra', 'futbolero', '_pizarra', '07', '_mister', '_crack'];
const PREFIX = ['CD', 'UD', 'SD', 'CF', 'Atlético', 'Racing', 'Real', 'Deportivo', 'Club', 'Unión', 'Sporting', 'Arenas'];
const TOWNS = ['Villanueva', 'Bellavista', 'Arenales', 'Sotobosque', 'Txantrea', 'Riberalta', 'Montecillo', 'Valdelobos', 'Peñarroja', 'Torreblanca', 'Lasarte', 'Ezkurra', 'Navalmar', 'Fuentesanta', 'Robledal', 'Cantarranas', 'Pinoverde', 'Almenara', 'Castroviejo', 'Puertollano', 'Zubieta', 'Olmedilla', 'Sanlúcar', 'Miramar', 'Villalba', 'Torrecampo', 'Altamira', 'Valdeolmos', 'Getxoalde', 'Lagunilla'];
const KITS = [['#b91c1c', '#ffffff'], ['#1d4ed8', '#ffffff'], ['#047857', '#ffffff'], ['#facc15', '#111827'], ['#111827', '#f8fafc'], ['#7c3aed', '#fde68a'], ['#ea580c', '#1f2937'], ['#0e7490', '#f8fafc'], ['#be185d', '#f8fafc'], ['#ffffff', '#1d4ed8'], ['#16a34a', '#facc15'], ['#991b1b', '#1e3a8a']];

/** Small deterministic RNG (LCG) so a seed run is reproducible. */
export function rngFrom(seed: number): () => number {
  let r = seed >>> 0;
  return () => {
    r = (r * 1664525 + 1013904223) >>> 0;
    return r / 4294967296;
  };
}
const pick = <T>(rnd: () => number, a: readonly T[]): T => a[Math.floor(rnd() * a.length)]!;

export interface BotIdentity {
  username: string;
  managerName: string;
  clubName: string;
  city: string;
  kitPrimaryColor: string;
  kitSecondaryColor: string;
}

export function botIdentity(rnd: () => number): BotIdentity {
  const name = pick(rnd, NAMES);
  const tag = pick(rnd, TAGS);
  const num = rnd() < 0.45 ? String(Math.floor(rnd() * 99)).padStart(2, '0') : '';
  const town = pick(rnd, TOWNS);
  const [kp, ks] = pick(rnd, KITS);
  return {
    username: `${name}${tag}${num}`.slice(0, 32),
    managerName: name[0]!.toUpperCase() + name.slice(1),
    clubName: `${pick(rnd, PREFIX)} ${town}`,
    city: town,
    kitPrimaryColor: kp!,
    kitSecondaryColor: ks!,
  };
}

/** Stable personality from the bot's user id. */
export interface BotPersonality {
  /** 0..1 how often it acts in a tick. */
  activity: number;
  /** 0..1 arcade play skill. */
  skill: number;
  /** Active hours (Madrid), [from, to). */
  hours: [number, number];
}

export function personalityOf(userId: string): BotPersonality {
  const rnd = rngFrom(arcade.hashSeed(userId));
  const early = rnd() < 0.3;
  return {
    activity: 0.25 + rnd() * 0.65,
    skill: 0.2 + rnd() * 0.7,
    hours: early ? [7, 23] : [10, 25], // 25 = 1 am
  };
}

export function madridHour(now: Date): number {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', hour12: false }).format(now)) % 24;
}

export function isAwake(p: BotPersonality, hour: number): boolean {
  const h = hour < 5 ? hour + 24 : hour;
  return h >= p.hours[0] && h < p.hours[1];
}

// ── Seeding ────────────────────────────────────────────────────────────────

export interface SeedOptions {
  count: number;
  /** Weeks each bot advances right away (random ⌈max/2⌉..max). */
  maxWeeks: number;
  /** Bot-vs-bot challenges per bot to build ranking history. */
  challenges: number;
  seed: number;
  log?: (msg: string) => void;
}

/** Create `count` bot managers with public careers and some history. */
export async function seedBots(o: SeedOptions): Promise<string[]> {
  const rnd = rngFrom(o.seed);
  const log = o.log ?? (() => {});
  const created: string[] = [];
  const usedNames = new Set<string>();
  for (let i = 0; i < o.count; i++) {
    let id: BotIdentity = botIdentity(rnd);
    for (let k = 0; k < 30 && (usedNames.has(id.managerName) || usedNames.has(id.city)); k++) id = botIdentity(rnd);
    usedNames.add(id.managerName);
    usedNames.add(id.city);
    for (let k = 0; k < 5; k++) {
      const [taken] = await db.select({ id: users.id }).from(users).where(eq(users.username, id.username)).limit(1);
      if (!taken) break;
      id = { ...id, username: `${id.username.slice(0, 28)}${Math.floor(rnd() * 900 + 100)}` };
    }
    const daysAgo = 1 + Math.floor(rnd() * 45);
    const [u] = await db
      .insert(users)
      .values({
        email: `${id.username}.${randomBytes(3).toString('hex')}@bots.tsm.invalid`,
        passwordHash: `!bot:${randomBytes(16).toString('hex')}`, // not a valid hash → can't log in
        username: id.username,
        isBot: true,
        createdAt: new Date(Date.now() - daysAgo * 86_400_000),
      })
      .returning({ id: users.id });
    if (!u) continue;
    const pt = await createCareer(u.id, id);
    await setPublic(pt, true);
    created.push(u.id);
    // Between half and all of maxWeeks, so leagues look under way at launch.
    const lo = Math.max(1, Math.ceil(o.maxWeeks / 2));
    const weeks = lo + Math.floor(rnd() * (o.maxWeeks - lo + 1));
    for (let w = 0; w < weeks; w++) await botAdvanceWeek(u.id);
    log(`bot ${i + 1}/${o.count}: ${id.username} · ${id.clubName} · ${weeks} semanas`);
  }
  for (let round = 0; round < o.challenges; round++) {
    for (const uid of created) {
      const r = await botChallenge(uid, rnd);
      if (r) log(`reto: ${r}`);
    }
  }
  return created;
}

// ── Actions ────────────────────────────────────────────────────────────────

async function botCareer(userId: string): Promise<{ id: string; clubId: string; currentWeek: number } | null> {
  const [pt] = await db
    .select({ id: playthroughs.id, clubId: playthroughs.clubId, currentWeek: playthroughs.currentWeek })
    .from(playthroughs)
    .where(eq(playthroughs.userId, userId))
    .orderBy(desc(playthroughs.updatedAt))
    .limit(1);
  return pt ?? null;
}

/**
 * Advance one week exactly like the dashboard button: resolve the bot's own
 * pending fixture (manager mode), close pending decisions with the default
 * (a bot never blocks on a STOP event), then advance to the next boundary.
 */
export async function botAdvanceWeek(userId: string): Promise<void> {
  for (let guard = 0; guard < 3; guard++) {
    const ctx = await loadAdvanceContext(db, userId);
    if (!ctx) return;
    const pt = ctx.playthrough;
    await db
      .update(calendarEvents)
      .set({ status: 'resolved' })
      .where(and(eq(calendarEvents.playthroughId, pt.id), eq(calendarEvents.status, 'pending'), eq(calendarEvents.priority, 'STOP'), lte(calendarEvents.week, pt.currentWeek + 1)));
    const [fx] = await db
      .select({ id: fixtures.id })
      .from(fixtures)
      .where(and(eq(fixtures.week, pt.currentWeek), eq(fixtures.status, 'scheduled'), or(eq(fixtures.homeClubId, pt.clubId), eq(fixtures.awayClubId, pt.clubId))))
      .limit(1);
    if (fx) {
      await playSingleFixture({ playthroughId: pt.id, fixtureId: fx.id });
      await emitUserMatchResultEffects({ playthroughId: pt.id, clubId: pt.clubId, week: pt.currentWeek });
    }
    const cursor = pt.currentDayOfSeason ?? pt.currentWeek * 7;
    const res = await advanceDays({ ctx, daysToAdvance: daysUntilNextBoundary(cursor), redirectMode: 'skip' });
    if (res.next.type !== 'stop-event') return; // reached the week boundary
  }
}

async function publicTargets(excludeUserId: string, around: number | null, limit = 40): Promise<CareerRef[]> {
  const rows = await db
    .select({ code: playthroughs.publicCode, elo: playthroughs.eloRating })
    .from(playthroughs)
    .innerJoin(users, eq(users.id, playthroughs.userId))
    .where(and(eq(playthroughs.isPublic, true), ne(playthroughs.userId, excludeUserId)))
    .orderBy(around === null ? desc(playthroughs.updatedAt) : sql`abs(${playthroughs.eloRating} - ${around})`)
    .limit(limit);
  const out: CareerRef[] = [];
  for (const r of rows) {
    const c = r.code ? await findPublicCareer(r.code) : null;
    if (c) out.push(c);
  }
  return out;
}

/** Daily fan visit to 1–3 public clubs (prefers the ones it already follows). */
export async function botVisits(userId: string, rnd: () => number): Promise<number> {
  const targets = await publicTargets(userId, null, 25);
  let n = 0;
  const want = 1 + Math.floor(rnd() * 3);
  for (const t of targets.sort(() => rnd() - 0.5)) {
    if (n >= want) break;
    const r = await fanVisit(userId, t);
    if (r.ok) n++;
  }
  return n;
}

/**
 * Ghost challenge against a public career of similar ELO, played to the
 * final whistle by the human-proxy bot (skill from its personality). Goes
 * through createChallenge/submitChallenge → same limits, replay and ELO.
 */
export async function botChallenge(userId: string, rnd: () => number): Promise<string | null> {
  const me = await botCareer(userId);
  if (!me) return null;
  const [mine] = await db.select({ elo: playthroughs.eloRating }).from(playthroughs).where(eq(playthroughs.id, me.id)).limit(1);
  const targets = await publicTargets(userId, mine?.elo ?? 1000, 12);
  if (targets.length === 0) return null;
  const target = pick(rnd, targets);
  const created = await createChallenge(me.id, target, pick(rnd, [4, 4, 6] as const));
  if (!created.ok) return null;
  const row = await loadChallenge(created.id);
  if (!row) return null;
  const config = row.config as unknown as arcade.ArcadeConfig;
  const res = await autoPlayChallenge(created.id, me.id, personalityOf(userId).skill, Math.floor(rnd() * 2 ** 31));
  return res.ok ? `${config.home.name} ${res.homeScore}-${res.awayScore} ${config.away.name} (ELO ${res.eloDelta >= 0 ? '+' : ''}${res.eloDelta})` : null;
}

/** Copa Comunidad: sign up for the open cup, and play its own pending leg. */
export async function botCup(userId: string, rnd: () => number): Promise<string | null> {
  const me = await botCareer(userId);
  if (!me) return null;
  const cup = await currentCup();
  if (cup.state === 'open') {
    const [joined] = await db.select({ pt: cupEntries.playthroughId }).from(cupEntries).where(and(eq(cupEntries.cupId, cup.id), eq(cupEntries.playthroughId, me.id))).limit(1);
    if (joined || rnd() > 0.5) return null;
    const r = await joinCup(me.id);
    return r.ok ? `se apunta a la Copa #${cup.number}` : null;
  }
  if (cup.state !== 'running') return null;
  const ties = await db
    .select()
    .from(cupTies)
    .where(and(eq(cupTies.cupId, cup.id), eq(cupTies.round, cup.round), or(eq(cupTies.aPlaythroughId, me.id), eq(cupTies.bPlaythroughId, me.id))));
  const tie = ties.find((t) => !t.winnerPlaythroughId && !(t.aPlaythroughId === me.id ? t.legAId : t.legBId));
  if (!tie || rnd() > 0.6) return null;
  const leg = await legFor(tie.id, me.id);
  if (!leg.ok) return null;
  const res = await autoPlayChallenge(leg.challengeId, me.id, personalityOf(userId).skill, Math.floor(rnd() * 2 ** 31));
  return res.ok ? `copa: ${res.homeScore}-${res.awayScore}` : null;
}

// ── Periodic activity ──────────────────────────────────────────────────────

export interface TickOptions {
  now?: Date;
  seed?: number;
  /** Ignore active hours (tests / manual runs). */
  anyHour?: boolean;
  log?: (msg: string) => void;
}

/**
 * One round of bot activity (run every ~15 min). Each awake bot acts with
 * probability ∝ its activity: advance a week (never more than ~3 weeks per
 * real day since it was created, so nobody races ahead), fan visits, and an
 * occasional ghost challenge (which may target real players' public clubs).
 */
export async function botTick(o: TickOptions = {}): Promise<{ advanced: number; visits: number; challenges: number }> {
  const now = o.now ?? new Date();
  const rnd = rngFrom(o.seed ?? (now.getTime() & 0x7fffffff));
  const log = o.log ?? (() => {});
  const hour = madridHour(now);
  const bots = await db.select({ id: users.id, username: users.username, createdAt: users.createdAt }).from(users).where(eq(users.isBot, true));
  const out = { advanced: 0, visits: 0, challenges: 0 };
  await cupTick(now).catch((e) => log(`cupTick: ${(e as Error).message}`));
  await seasonTick(now).catch((e) => log(`seasonTick: ${(e as Error).message}`));
  for (const b of bots) {
    const p = personalityOf(b.id);
    if (!o.anyHour && !isAwake(p, hour)) continue;
    if (rnd() > p.activity) continue;
    const career = await botCareer(b.id);
    if (!career) continue;
    const ageDays = Math.max(1, (now.getTime() - b.createdAt.getTime()) / 86_400_000);
    if (rnd() < 0.35 && career.currentWeek < ageDays * 3) {
      await botAdvanceWeek(b.id);
      out.advanced++;
      log(`${b.username}: avanza semana`);
    }
    if (rnd() < 0.6) {
      const n = await botVisits(b.id, rnd);
      out.visits += n;
      if (n) log(`${b.username}: ${n} visitas`);
    }
    if (rnd() < 0.35) {
      const c = await botCup(b.id, rnd);
      if (c) log(`${b.username}: ${c}`);
    }
    if (rnd() < 0.25) {
      const r = await botChallenge(b.id, rnd);
      if (r) {
        out.challenges++;
        log(`${b.username}: reto ${r}`);
      }
    }
  }
  return out;
}

/** Delete every bot (cascades to their careers, fans, challenges, rooms). */
export async function purgeBots(): Promise<number> {
  const ids = (await db.select({ id: users.id }).from(users).where(eq(users.isBot, true))).map((r) => r.id);
  if (ids.length) await db.delete(users).where(inArray(users.id, ids));
  return ids.length;
}
