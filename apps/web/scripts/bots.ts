/**
 * Launch bots CLI (ADR-037).
 *
 *   pnpm -F @smt/web bots seed [count=20] [maxWeeks=8] [challenges=5] [seed=42]
 *   pnpm -F @smt/web bots tick              # one round (respects Madrid hours)
 *   pnpm -F @smt/web bots run [minutes=15]  # loop forever, one round every N min
 *   pnpm -F @smt/web bots status
 *   pnpm -F @smt/web bots purge --yes       # deletes ALL bot users + their careers
 *
 * Needs DATABASE_URL (and REDIS_URL if the advance pipeline enqueues jobs).
 */
import { seedBots, botTick, purgeBots } from '../src/lib/server/bots';
import { db, users, playthroughs, eq, sql } from '@smt/db';

const [cmd = 'status', ...args] = process.argv.slice(2);
const num = (i: number, d: number) => (args[i] !== undefined && !Number.isNaN(Number(args[i])) ? Number(args[i]) : d);
const log = (m: string) => console.log(`[bots ${new Date().toISOString().slice(11, 19)}] ${m}`);

async function status() {
  const [r] = await db
    .select({ bots: sql<number>`COUNT(*)::int`, avgWeek: sql<number>`COALESCE(AVG(${playthroughs.currentWeek}),0)::float`, avgElo: sql<number>`COALESCE(AVG(${playthroughs.eloRating}),0)::float` })
    .from(users)
    .leftJoin(playthroughs, eq(playthroughs.userId, users.id))
    .where(eq(users.isBot, true));
  log(`bots=${r?.bots ?? 0} semana media=${(r?.avgWeek ?? 0).toFixed(1)} ELO medio=${(r?.avgElo ?? 0).toFixed(0)}`);
}

async function main() {
  if (cmd === 'seed') {
    const ids = await seedBots({ count: num(0, 20), maxWeeks: num(1, 8), challenges: num(2, 5), seed: num(3, 42), log });
    log(`creados ${ids.length} bots`);
    await status();
  } else if (cmd === 'tick') {
    log(JSON.stringify(await botTick({ log, anyHour: args.includes('--any-hour') })));
  } else if (cmd === 'run') {
    const every = num(0, 15) * 60_000;
    for (;;) {
      try {
        log(JSON.stringify(await botTick({ log })));
      } catch (err) {
        log(`error: ${(err as Error).message}`);
      }
      // ±30 % jitter so activity doesn't arrive in visible waves.
      await new Promise((r) => setTimeout(r, every * (0.7 + Math.random() * 0.6)));
    }
  } else if (cmd === 'purge') {
    if (!args.includes('--yes')) {
      log('purge borra TODOS los usuarios bot y sus carreras. Repite con --yes para confirmar.');
    } else log(`borrados ${await purgeBots()} bots`);
  } else await status();
  process.exit(0);
}

void main();
