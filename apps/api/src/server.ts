import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { cors } from 'hono/cors';
import { logger as pinoLogger } from './lib/logger.js';
import { captureException, initObservability } from './lib/observability.js';
import { env } from './env.js';
import { authRoutes } from './auth/routes.js';
import { clubRoutes } from './modules/clubs/routes.js';
import { createMeRoutes } from './modules/me/routes.js';
import { createSocketServer } from './socket/index.js';
import { registerScheduledJobs } from './jobs/queues.js';
import { loadCatalog as loadStadiumCatalog } from './modules/stadium-upgrades/catalog.js';
import { createStadiumUpgradesRoutes } from './modules/stadium-upgrades/routes.js';
import { createMuseumRoutes } from './modules/museum/routes.js';
import { createScoutingMarketRoutes } from './modules/scouting-market/routes.js';

const app = new Hono()
  .use(
    cors({
      origin: (process.env['CORS_ORIGIN'] ?? 'http://localhost:5173').split(','),
      credentials: true
    })
  )
  // Story 14-7: unhandled errors propagate to Sentry via the wrapper. Hono's
  // .onError fires for HTTPException + uncaught throws inside handlers.
  .onError((err, c) => {
    // HTTPException (401/403/404…) is an expected response, not a crash. Its
    // `name` is 'Error', so the old name check turned every 401 into a 500.
    if (err instanceof HTTPException) return err.getResponse();
    captureException(err, {
      path: c.req.path,
      method: c.req.method,
    });
    return c.json({ error: 'Internal server error' }, 500);
  })
  // economy/events/matches/manager-rpg/staff/tv HTTP routes were removed: unauthenticated,
  // unused by the web (it calls the services directly server-side).
  .route('/auth', authRoutes)
  .route('/clubs', clubRoutes)
  .route('/me', createMeRoutes())
  .route('/stadium', createStadiumUpgradesRoutes())
  .route('/museum', createMuseumRoutes())
  .route('/scouting', createScoutingMarketRoutes())
  .get('/health', (c) => c.json({ status: 'ok' }));

export type AppType = typeof app;

async function main(): Promise<void> {
  initObservability();

  // Load static catalogs before listening. Fails fast on invariant violation
  // (per ADR-029 §D3: stadium-upgrades catalog must satisfy 40-item + slug-unique
  // + 2-per-(track,tier) invariants).
  const stadiumCatalog = await loadStadiumCatalog();
  pinoLogger.info({ stadiumCatalogItems: stadiumCatalog.length }, 'Stadium upgrades catalog loaded');

  const server = serve(
    {
      fetch: app.fetch,
      port: env.PORT
    },
    (info) => {
      pinoLogger.info({ port: info.port }, 'API server started');
    }
  );

  createSocketServer(server);

  await registerScheduledJobs();
  pinoLogger.info('BullMQ jobs registered');
}

main().catch((err) => {
  captureException(err, { phase: 'startup' });
  process.exit(1);
});

export { app };
