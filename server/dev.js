import { startServer } from './index.js';

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is required to run the development API server');
  process.exit(1);
}

const server = await startServer({
  port: Number(process.env.PAYME_SERVER_PORT ?? 4123),
  logRequests: true,
});
console.log(`PayMe API listening on ${server.baseUrl}`);

const shutdown = async () => {
  await server.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
