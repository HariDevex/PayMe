import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../../server/index.js';

const connectionString = process.env.TEST_DATABASE_URL;
const skip = !connectionString;

let server;
let baseUrl;

async function api(path, { method = 'GET', body, token } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const payload = await response.json();
  return { status: response.status, payload };
}

const setupPayload = {
  company: {
    name: 'Test Traders',
    gstin: '22AAAAA0000A1Z5',
    stateCode: '22',
    currencyCode: 'INR',
  },
  adminFullName: 'Test Admin',
  adminUsername: 'admin',
  adminPassword: 'initial-pass-123',
  recoveryQuestion: 'What is your pet name?',
  recoveryAnswer: 'Rex',
};

describe('auth and setup API', { skip }, () => {
  before(async () => {
    const { createPool } = await import('../../server/db/pool.js');
    const setupPool = createPool(connectionString);
    await setupPool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await setupPool.end();
    server = await startServer({ connectionString, port: 0, runDbMigrations: true });
    baseUrl = server.baseUrl;
  });

  after(async () => {
    await server?.close();
  });

  test('setup status starts uninitialized', async () => {
    const res = await api('/api/setup/status');
    assert.equal(res.status, 200);
    assert.equal(res.payload.data.initialized, false);
  });

  test('setup rejects weak payloads with field details', async () => {
    const res = await api('/api/setup/initialize', {
      method: 'POST',
      body: { company: { name: '' }, adminUsername: 'a', adminPassword: 'short' },
    });
    assert.equal(res.status, 400);
    assert.equal(res.payload.error.code, 'VALIDATION_ERROR');
    assert.ok(res.payload.error.details.length >= 3);
  });

  test('setup initializes company, admin, roles, taxes and sequences', async () => {
    const res = await api('/api/setup/initialize', { method: 'POST', body: setupPayload });
    assert.equal(res.status, 201);
    assert.equal(res.payload.data.company.name, 'Test Traders');
    assert.equal(res.payload.data.user.role, 'admin');

    const status = await api('/api/setup/status');
    assert.equal(status.payload.data.initialized, true);

    const pool = server.pool;
    const companies = await pool.query('SELECT COUNT(*)::int AS n FROM companies');
    assert.equal(companies.rows[0].n, 1);
    const taxes = await pool.query('SELECT COUNT(*)::int AS n FROM tax_configurations');
    assert.equal(taxes.rows[0].n, 5);
    const roles = await pool.query('SELECT COUNT(*)::int AS n FROM roles');
    assert.equal(roles.rows[0].n, 1);
    const adminPerms = await pool.query(
      'SELECT COUNT(*)::int AS n FROM role_permissions rp JOIN roles r ON r.id = rp.role_id WHERE r.name = $1',
      ['Administrator'],
    );
    assert.equal(adminPerms.rows[0].n, 20);
  });

  test('setup cannot run twice', async () => {
    const res = await api('/api/setup/initialize', { method: 'POST', body: setupPayload });
    assert.equal(res.status, 409);
    assert.equal(res.payload.error.code, 'ALREADY_INITIALIZED');
  });

  let token;

  test('login rejects wrong password and accepts correct password', async () => {
    const bad = await api('/api/auth/login', {
      method: 'POST',
      body: { username: 'admin', password: 'wrong-password' },
    });
    assert.equal(bad.status, 401);
    assert.equal(bad.payload.error.code, 'INVALID_CREDENTIALS');

    const good = await api('/api/auth/login', {
      method: 'POST',
      body: { username: 'admin', password: 'initial-pass-123' },
    });
    assert.equal(good.status, 200);
    assert.ok(good.payload.data.token);
    assert.equal(good.payload.data.user.role, 'admin');
    assert.equal(good.payload.data.user.mustChangePassword, false);
    assert.equal(good.payload.data.user.permissions.length, 20);
    token = good.payload.data.token;
  });

  test('protected routes require a valid session', async () => {
    const noToken = await api('/api/auth/me');
    assert.equal(noToken.status, 401);
    const me = await api('/api/auth/me', { token });
    assert.equal(me.status, 200);
    assert.equal(me.payload.data.username, 'admin');
  });

  test('multiple wrong passwords lock the account', async () => {
    const pool = server.pool;
    for (let i = 0; i < 4; i += 1) {
      const res = await api('/api/auth/login', {
        method: 'POST',
        body: { username: 'admin', password: 'wrong-password' },
      });
      assert.equal(res.status, 401);
    }
    const lockAttempt = await api('/api/auth/login', {
      method: 'POST',
      body: { username: 'admin', password: 'wrong-password' },
    });
    assert.equal(lockAttempt.status, 423);

    const locked = await api('/api/auth/login', {
      method: 'POST',
      body: { username: 'admin', password: 'initial-pass-123' },
    });
    assert.equal(locked.status, 423);
    assert.equal(locked.payload.error.code, 'ACCOUNT_LOCKED');
    await pool.query("UPDATE users SET locked_until = NULL, failed_attempts = 0 WHERE username = 'admin'");
  });

  test('password change requires current password and revokes existing sessions', async () => {
    const wrong = await api('/api/auth/change-password', {
      method: 'POST',
      token,
      body: { currentPassword: 'nope-nope-nope', newPassword: 'new-pass-4567' },
    });
    assert.equal(wrong.status, 400);
    assert.equal(wrong.payload.error.code, 'INVALID_PASSWORD');

    const ok = await api('/api/auth/change-password', {
      method: 'POST',
      token,
      body: { currentPassword: 'initial-pass-123', newPassword: 'new-pass-4567' },
    });
    assert.equal(ok.status, 200);

    const oldSession = await api('/api/auth/me', { token });
    assert.equal(oldSession.status, 401);
    assert.equal(oldSession.payload.error.code, 'SESSION_EXPIRED');
  });

  test('offline recovery with recovery question resets password and invalidates reset token', async () => {
    const question = await api('/api/auth/forgot-password/question', {
      method: 'POST',
      body: { username: 'admin' },
    });
    assert.equal(question.status, 200);
    assert.equal(question.payload.data.question, 'What is your pet name?');

    const wrong = await api('/api/auth/forgot-password/verify', {
      method: 'POST',
      body: { username: 'admin', answer: 'Wrong' },
    });
    assert.equal(wrong.status, 401);

    const verified = await api('/api/auth/forgot-password/verify', {
      method: 'POST',
      body: { username: 'admin', answer: ' rex ' },
    });
    assert.equal(verified.status, 200);
    const resetToken = verified.payload.data.resetToken;
    assert.ok(resetToken);

    const reset = await api('/api/auth/reset-password', {
      method: 'POST',
      body: { resetToken, newPassword: 'recovered-pass-789' },
    });
    assert.equal(reset.status, 200);

    const reused = await api('/api/auth/reset-password', {
      method: 'POST',
      body: { resetToken, newPassword: 'another-pass-000' },
    });
    assert.equal(reused.status, 400);
    assert.equal(reused.payload.error.code, 'RESET_EXPIRED');

    const login = await api('/api/auth/login', {
      method: 'POST',
      body: { username: 'admin', password: 'recovered-pass-789' },
    });
    assert.equal(login.status, 200);
    token = login.payload.data.token;
  });

  test('logout revokes the session', async () => {
    const out = await api('/api/auth/logout', { method: 'POST', token });
    assert.equal(out.status, 200);
    const me = await api('/api/auth/me', { token });
    assert.equal(me.status, 401);
  });

  test('health endpoint reports local database version', async () => {
    const res = await api('/api/health');
    assert.equal(res.status, 200);
    assert.match(res.payload.data.database.version, /^\d+/);
  });
});
