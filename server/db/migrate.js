import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withTransaction } from './pool.js';

const DEFAULT_MIGRATIONS_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../migrations',
);

export async function ensureMigrationsTable(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      checksum TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
}

export async function runMigrations(pool, migrationsDir = DEFAULT_MIGRATIONS_DIR) {
  await ensureMigrationsTable(pool);
  const files = (await fs.readdir(migrationsDir))
    .filter((file) => file.endsWith('.sql'))
    .sort();

  const applied = new Map(
    (await pool.query('SELECT version, checksum FROM schema_migrations')).rows.map((row) => [
      row.version,
      row.checksum,
    ]),
  );

  const results = [];
  for (const file of files) {
    const version = file.replace(/\.sql$/, '');
    const sql = await fs.readFile(path.join(migrationsDir, file), 'utf8');
    const checksum = crypto.createHash('sha256').update(sql).digest('hex');

    if (applied.has(version)) {
      if (applied.get(version) !== checksum) {
        throw new Error(`Migration checksum mismatch for ${version}. Database was modified out of band.`);
      }
      continue;
    }

    await withTransaction(pool, async (client) => {
      // Serialize concurrent migrators (e.g. dev server + Electron) using a transaction advisory lock.
      await client.query('SELECT pg_advisory_xact_lock(742001)');
      const exists = await client.query('SELECT 1 FROM schema_migrations WHERE version = $1', [version]);
      if (exists.rowCount > 0) return;
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)', [
        version,
        checksum,
      ]);
    });
    results.push(version);
  }

  return results;
}

export async function getSchemaVersion(pool) {
  try {
    const { rows } = await pool.query(
      'SELECT version FROM schema_migrations ORDER BY version DESC LIMIT 1',
    );
    return rows[0]?.version ?? null;
  } catch {
    return null;
  }
}

export { DEFAULT_MIGRATIONS_DIR };
