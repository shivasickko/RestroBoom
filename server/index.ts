import fs from 'node:fs';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { getDb } from './db.js';
import { env } from './env.js';
import { securityHeaders } from './middleware.js';
import { adminRoutes } from './routes/admin.js';
import { authRoutes } from './routes/auth.js';
import { portalRoutes } from './routes/portal.js';
import { publicRoutes } from './routes/public.js';
import { seedDatabaseIfEmpty } from './seed.js';

// Initialize DB & optional demo seed
getDb();
seedDatabaseIfEmpty();

export const app = new Hono();

app.use('*', securityHeaders);
app.use(
  '/api/*',
  cors({
    origin: env.isProd ? env.appOrigin : [env.appOrigin, 'http://localhost:5173', 'http://127.0.0.1:5173'],
    credentials: true,
    allowMethods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'X-Idempotency-Key'],
  })
);

app.get('/api/health', (c) =>
  c.json({ ok: true, service: 'restroboom', env: env.isProd ? 'production' : 'development', time: new Date().toISOString() })
);

app.route('/api/auth', authRoutes);
app.route('/api/public', publicRoutes);
app.route('/api/portal', portalRoutes);
app.route('/api/admin', adminRoutes);

// Serve built frontend static files when running in production / built mode
if (fs.existsSync(path.resolve(process.cwd(), 'dist'))) {
  app.use('/*', serveStatic({ root: './dist' }));
}

app.notFound((c) => {
  if (c.req.path.startsWith('/api/')) {
    return c.json({ error: 'API endpoint not found.' }, 404);
  }
  const distIndex = path.resolve(process.cwd(), 'dist', 'index.html');
  if (fs.existsSync(distIndex)) {
    return c.html(fs.readFileSync(distIndex, 'utf8'));
  }
  return c.text('RestroBoom API running. Run Vite dev server or `npm run build`.', 200);
});

app.onError((err, c) => {
  console.error('[RestroBoom Error]', err);
  return c.json({ error: env.isProd ? 'Internal server error.' : err.message }, 500);
});

serve({ fetch: app.fetch, port: env.port }, (info) => {
  console.log(`🚀 RestroBoom server listening on http://localhost:${info.port}`);
});
