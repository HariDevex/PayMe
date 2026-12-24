import http from 'node:http';
import { createApp } from './app.js';
import { createPool } from './db/pool.js';
import { getSchemaVersion, runMigrations } from './db/migrate.js';

export async function startServer({
  connectionString = process.env.DATABASE_URL,
  port = Number(process.env.PAYME_SERVER_PORT ?? 0),
  host = '127.0.0.1',
  runDbMigrations = true,
  logRequests = Boolean(process.env.PAYME_LOG_REQUESTS),
} = {}) {
  const pool = createPool(connectionString);
  try {
    await pool.query('SELECT 1');
  } catch (error) {
    await pool.end();
    throw new Error(`Cannot connect to local PayMe database: ${error.message}`);
  }

  if (runDbMigrations) {
    await runMigrations(pool);
  }
  const schemaVersion = await getSchemaVersion(pool);

  const app = createApp(pool, { logRequests });
  const server = http.createServer(app);

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });

  const address = server.address();
  const baseUrl = `http://${host}:${address.port}`;

  return {
    baseUrl,
    port: address.port,
    pool,
    schemaVersion,
    async close() {
      await new Promise((resolve) => server.close(resolve));
      await pool.end();
    },
  };
}
