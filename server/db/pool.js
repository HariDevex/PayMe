import pg from 'pg';

const { Pool } = pg;

export function createPool(connectionString, options = {}) {
  if (!connectionString) {
    throw new Error('DATABASE_URL is required to create a database pool');
  }
  const pool = new Pool({
    connectionString,
    max: options.max ?? 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    application_name: 'payme',
  });
  pool.on('error', (err) => {
    console.error('[db] idle client error', err.message);
  });
  return pool;
}

export async function withTransaction(pool, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      console.error('[db] rollback failed', rollbackError.message);
    }
    throw error;
  } finally {
    client.release();
  }
}

export async function checkHealth(pool) {
  const { rows } = await pool.query(
    "SELECT current_database() AS database, current_setting('server_version') AS version, now() AS now",
  );
  return rows[0];
}
