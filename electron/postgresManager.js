import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import os from 'node:os';

function findPgBinDir() {
  const candidates = [];
  if (process.resourcesPath) {
    candidates.push(path.join(process.resourcesPath, 'postgres', 'bin'));
  }
  if (process.platform === 'win32') {
    for (const version of ['18', '17', '16', '15', '14']) {
      candidates.push(`C:\\Program Files\\PostgreSQL\\${version}\\bin`);
    }
  } else {
    const root = '/usr/lib/postgresql';
    if (fs.existsSync(root)) {
      const versions = fs
        .readdirSync(root)
        .filter((name) => /^\d+$/.test(name))
        .sort((a, b) => Number(b) - Number(a));
      for (const version of versions) candidates.push(path.join(root, version, 'bin'));
    }
    candidates.push('/usr/local/pgsql/bin', '/usr/local/bin', '/usr/bin');
  }
  for (const dir of candidates) {
    const initdb = path.join(dir, process.platform === 'win32' ? 'initdb.exe' : 'initdb');
    if (fs.existsSync(initdb)) return dir;
  }
  return null;
}

function run(binDir, tool, args, options = {}) {
  const exe = path.join(binDir, process.platform === 'win32' ? `${tool}.exe` : tool);
  const result = spawnSync(exe, args, { encoding: 'utf8', ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(
      `${tool} failed (${result.status}): ${(result.stderr || result.stdout || '').trim()}`,
    );
  }
  return result.stdout;
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

/**
 * Manages a local, offline PostgreSQL cluster stored inside the app's data directory.
 * Falls back to PAYME_DATABASE_URL when explicitly provided.
 */
export class LocalPostgres {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.clusterDir = path.join(dataDir, 'pgdata');
    this.socketDir = path.join(dataDir, 'pgsocket');
    this.logFile = path.join(dataDir, 'postgres.log');
    this.binDir = null;
    this.port = null;
    this.startedByUs = false;
  }

  isInitialized() {
    return fs.existsSync(path.join(this.clusterDir, 'PG_VERSION'));
  }

  async start() {
    this.binDir = findPgBinDir();
    if (!this.binDir) {
      throw new Error(
        'No local PostgreSQL installation was found. Bundle PostgreSQL binaries with the app or install PostgreSQL locally.',
      );
    }
    fs.mkdirSync(this.dataDir, { recursive: true });
    fs.mkdirSync(this.socketDir, { recursive: true });

    if (!this.isInitialized()) {
      run(this.binDir, 'initdb', [
        '-D',
        this.clusterDir,
        '-U',
        'payme',
        '-A',
        'trust',
        '-E',
        'UTF8',
        '--locale=C',
      ]);
    }

    const port = await getFreePort();
    this.port = port;
    run(this.binDir, 'pg_ctl', [
      '-D',
      this.clusterDir,
      '-l',
      this.logFile,
      '-o',
      `-p ${port} -h 127.0.0.1 -k ${this.socketDir}`,
      '-w',
      'start',
    ]);
    this.startedByUs = true;

    const dbExists = spawnSync(
      path.join(this.binDir, process.platform === 'win32' ? 'psql.exe' : 'psql'),
      ['-h', '127.0.0.1', '-p', String(port), '-U', 'payme', '-d', 'postgres', '-tAc',
        "SELECT 1 FROM pg_database WHERE datname = 'payme'"],
      { encoding: 'utf8' },
    );
    if (dbExists.status !== 0) {
      throw new Error(`Cannot query local PostgreSQL: ${(dbExists.stderr || '').trim()}`);
    }
    if (dbExists.stdout.trim() !== '1') {
      run(this.binDir, 'createdb', ['-h', '127.0.0.1', '-p', String(port), '-U', 'payme', 'payme']);
    }

    return `postgresql://payme@127.0.0.1:${port}/payme`;
  }

  stop() {
    if (!this.startedByUs || !this.binDir) return;
    try {
      run(this.binDir, 'pg_ctl', ['-D', this.clusterDir, '-m', 'fast', '-w', 'stop']);
    } catch (error) {
      console.error('[postgres] failed to stop cleanly:', error.message);
    }
    this.startedByUs = false;
  }

  pidFile() {
    return path.join(this.clusterDir, 'postmaster.pid');
  }

  cleanupStalePid() {
    // pg_ctl start handles stale pid files on its own. Kept as hook for future recovery UI.
    void this.pidFile;
    void os;
  }
}
