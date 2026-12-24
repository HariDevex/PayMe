import { withTransaction } from '../db/pool.js';
import { AppError, badRequest, conflict, unauthorized } from '../http/errors.js';
import {
  generateToken,
  hashPassword,
  hashSecret,
  hashToken,
  verifyPassword,
} from './password.js';

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_MINUTES = 15;
const RESET_TOKEN_MINUTES = 15;

export function sessionTimeoutMinutes() {
  const raw = Number(process.env.PAYME_SESSION_TIMEOUT_MINUTES ?? 30);
  return Number.isFinite(raw) && raw >= 5 ? raw : 30;
}

export async function getPermissionCodes(client, user) {
  const all = (await client.query('SELECT code FROM permissions ORDER BY code')).rows.map(
    (row) => row.code,
  );
  if (user.role === 'admin') return all;

  const granted = (
    await client.query(
      `SELECT p.code
       FROM role_permissions rp
       JOIN permissions p ON p.id = rp.permission_id
       JOIN user_roles ur ON ur.role_id = rp.role_id
       WHERE ur.user_id = $1`,
      [user.id],
    )
  ).rows.map((row) => row.code);
  const overrides = (
    await client.query(
      `SELECT p.code, up.effect
       FROM user_permissions up
       JOIN permissions p ON p.id = up.permission_id
       WHERE up.user_id = $1`,
      [user.id],
    )
  ).rows;
  const denied = new Set(overrides.filter((o) => o.effect === 'deny').map((o) => o.code));
  const extra = overrides.filter((o) => o.effect === 'allow').map((o) => o.code);
  return [...new Set([...granted, ...extra])].filter((code) => !denied.has(code)).sort();
}

export async function isSetupComplete(pool) {
  const { rows } = await pool.query(
    `SELECT EXISTS (SELECT 1 FROM companies) AS has_company,
            EXISTS (SELECT 1 FROM users WHERE role = 'admin' AND is_active) AS has_admin`,
  );
  return rows[0].has_company && rows[0].has_admin;
}

export async function initializeApplication(pool, payload) {
  return withTransaction(pool, async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(742002)');
    const existing = await client.query('SELECT 1 FROM companies LIMIT 1');
    if (existing.rowCount > 0) {
      throw conflict('PayMe has already been initialized', 'ALREADY_INITIALIZED');
    }
    const duplicate = await client.query('SELECT 1 FROM users WHERE username = $1', [
      payload.adminUsername,
    ]);
    if (duplicate.rowCount > 0) {
      throw badRequest('Username is already taken', undefined, 'USERNAME_TAKEN');
    }

    const companyResult = await client.query(
      `INSERT INTO companies (name, legal_name, gstin, tax_id_label, tax_id_number, email, phone,
         address_line1, city, state, state_code, pincode, country, currency_code)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       RETURNING *`,
      [
        payload.company.name,
        payload.company.legalName || null,
        payload.company.gstin || null,
        payload.company.taxIdLabel || 'GSTIN',
        payload.company.taxIdNumber || payload.company.gstin || null,
        payload.company.email || null,
        payload.company.phone || null,
        payload.company.addressLine1 || null,
        payload.company.city || null,
        payload.company.state || null,
        payload.company.stateCode || null,
        payload.company.pincode || null,
        payload.company.country || 'India',
        payload.company.currencyCode || 'INR',
      ],
    );
    const company = companyResult.rows[0];

    const passwordHash = await hashPassword(payload.adminPassword);
    const recoveryHash = payload.recoveryAnswer
      ? await hashSecret(payload.recoveryAnswer.trim().toLowerCase())
      : null;
    const userResult = await client.query(
      `INSERT INTO users (company_id, username, password_hash, full_name, email, role,
         must_change_password, recovery_question, recovery_answer_hash)
       VALUES ($1, $2, $3, $4, $5, 'admin', $6, $7, $8)
       RETURNING id, username, company_id, role, must_change_password`,
      [
        company.id,
        payload.adminUsername,
        passwordHash,
        payload.adminFullName || null,
        payload.adminEmail || null,
        payload.forcePasswordChange ?? false,
        payload.recoveryQuestion || null,
        recoveryHash,
      ],
    );
    const user = userResult.rows[0];

    const perms = await client.query('SELECT id, code FROM permissions');
    const roleResult = await client.query(
      `INSERT INTO roles (company_id, name, description, is_system)
       VALUES ($1, 'Administrator', 'Full access to all PayMe features', TRUE)
       RETURNING id`,
      [company.id],
    );
    const adminRoleId = roleResult.rows[0].id;
    for (const perm of perms.rows) {
      await client.query(
        'INSERT INTO role_permissions (role_id, permission_id) VALUES ($1, $2)',
        [adminRoleId, perm.id],
      );
    }
    await client.query('INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)', [
      user.id,
      adminRoleId,
    ]);

    const defaultTaxes = [
      ['GST 0%', 0, 0, 0, 0],
      ['GST 5%', 2.5, 2.5, 5, 0],
      ['GST 12%', 6, 6, 12, 0],
      ['GST 18%', 9, 9, 18, 0],
      ['GST 28%', 14, 14, 28, 0],
    ];
    for (let i = 0; i < defaultTaxes.length; i += 1) {
      const [name, cgst, sgst, igst, cess] = defaultTaxes[i];
      await client.query(
        `INSERT INTO tax_configurations (company_id, name, rate, cgst_rate, sgst_rate, igst_rate, cess_rate, is_default)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [company.id, name, cgst + sgst, cgst, sgst, igst, cess, i === 3],
      );
    }

    return {
      company: { id: company.id, name: company.name, currencyCode: company.currency_code },
      user: { id: user.id, username: user.username, role: user.role },
    };
  });
}

async function getUserWithPermissions(client, userId) {
  const userResult = await client.query(
    `SELECT u.*, c.name AS company_name
     FROM users u LEFT JOIN companies c ON c.id = u.company_id
     WHERE u.id = $1`,
    [userId],
  );
  const user = userResult.rows[0];
  if (!user) throw unauthorized('Account no longer exists');
  const permissions = await getPermissionCodes(client, user);
  return { user, permissions };
}

function serializeUser(user, permissions) {
  return {
    id: user.id,
    username: user.username,
    fullName: user.full_name,
    email: user.email,
    role: user.role,
    companyId: user.company_id,
    companyName: user.company_name ?? null,
    mustChangePassword: user.must_change_password,
    permissions,
  };
}

export async function login(pool, { username, password, ipAddress }) {
  const userResult = await pool.query('SELECT * FROM users WHERE username = $1', [username]);
  const user = userResult.rows[0];
  if (!user) throw unauthorized('Invalid username or password', 'INVALID_CREDENTIALS');

  if (!user.is_active) throw unauthorized('This account has been deactivated', 'ACCOUNT_DISABLED');
  if (user.locked_until && new Date(user.locked_until) > new Date()) {
    throw new AppError(
      423,
      'ACCOUNT_LOCKED',
      'Too many failed attempts. Try again in a few minutes.',
    );
  }

  const ok = await verifyPassword(password, user.password_hash);
  if (!ok) {
    const attempts = user.failed_attempts + 1;
    const lock = attempts >= MAX_FAILED_ATTEMPTS;
    await pool.query(
      `UPDATE users SET failed_attempts = $1,
         locked_until = CASE WHEN $2 THEN now() + ($3 || ' minutes')::interval ELSE locked_until END,
         updated_at = now()
       WHERE id = $4`,
      [lock ? 0 : attempts, lock, String(LOCK_MINUTES), user.id],
    );
    if (lock) {
      throw new AppError(423, 'ACCOUNT_LOCKED', 'Too many failed attempts. Try again in a few minutes.');
    }
    throw unauthorized('Invalid username or password', 'INVALID_CREDENTIALS');
  }

  const token = generateToken();
  await pool.query(
    `UPDATE users SET failed_attempts = 0, locked_until = NULL, last_login_at = now(), updated_at = now()
     WHERE id = $1`,
    [user.id],
  );
  await pool.query(
    `INSERT INTO sessions (user_id, token_hash, ip_address, expires_at)
     VALUES ($1, $2, $3, now() + ($4 || ' minutes')::interval)`,
    [user.id, hashToken(token), ipAddress ?? null, String(sessionTimeoutMinutes())],
  );

  const { user: freshUser, permissions } = await getUserWithPermissions(pool, user.id);
  return {
    token,
    expiresInMinutes: sessionTimeoutMinutes(),
    user: serializeUser(freshUser, permissions),
  };
}

export async function logout(pool, sessionId) {
  await pool.query('UPDATE sessions SET revoked_at = now() WHERE id = $1', [sessionId]);
}

export async function changePassword(pool, userId, { currentPassword, newPassword }) {
  const { rows } = await pool.query('SELECT password_hash FROM users WHERE id = $1', [userId]);
  if (!rows[0]) throw unauthorized();
  const ok = await verifyPassword(currentPassword, rows[0].password_hash);
  if (!ok) throw badRequest('Current password is incorrect', undefined, 'INVALID_PASSWORD');
  const same = await verifyPassword(newPassword, rows[0].password_hash);
  if (same) throw badRequest('New password must be different from the current password');
  const hash = await hashPassword(newPassword);
  await pool.query(
    'UPDATE users SET password_hash = $1, must_change_password = FALSE, updated_at = now() WHERE id = $2',
    [hash, userId],
  );
  // Revoke all other sessions for this user.
  await pool.query('UPDATE sessions SET revoked_at = now() WHERE user_id = $1', [userId]);
}

export async function getRecoveryQuestion(pool, username) {
  const { rows } = await pool.query(
    'SELECT recovery_question FROM users WHERE username = $1 AND is_active',
    [username],
  );
  if (!rows[0]) throw unauthorized('Account not found or inactive', 'ACCOUNT_NOT_FOUND');
  if (!rows[0].recovery_question) {
    throw conflict(
      'No recovery question is configured for this account. Ask an administrator to reset the password.',
      'NO_RECOVERY_CONFIGURED',
    );
  }
  return rows[0].recovery_question;
}

export async function verifyRecoveryAnswer(pool, { username, answer }) {
  const { rows } = await pool.query(
    'SELECT id, recovery_answer_hash FROM users WHERE username = $1 AND is_active',
    [username],
  );
  const user = rows[0];
  if (!user || !user.recovery_answer_hash) {
    throw unauthorized('Invalid recovery details', 'INVALID_RECOVERY');
  }
  const ok = await verifyPassword(String(answer ?? '').trim().toLowerCase(), user.recovery_answer_hash);
  if (!ok) throw unauthorized('Invalid recovery details', 'INVALID_RECOVERY');
  const token = generateToken();
  await pool.query(
    `INSERT INTO password_resets (user_id, token_hash, expires_at)
     VALUES ($1, $2, now() + ($3 || ' minutes')::interval)`,
    [user.id, hashToken(token), String(RESET_TOKEN_MINUTES)],
  );
  return { resetToken: token, expiresInMinutes: RESET_TOKEN_MINUTES };
}

export async function resetPasswordWithToken(pool, { resetToken, newPassword }) {
  return withTransaction(pool, async (client) => {
    const { rows } = await client.query(
      `SELECT id, user_id FROM password_resets
       WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()
       FOR UPDATE`,
      [hashToken(resetToken)],
    );
    const reset = rows[0];
    if (!reset) throw badRequest('Reset link is invalid or has expired', undefined, 'RESET_EXPIRED');
    const hash = await hashPassword(newPassword);
    await client.query(
      'UPDATE users SET password_hash = $1, must_change_password = FALSE, failed_attempts = 0, locked_until = NULL, updated_at = now() WHERE id = $2',
      [hash, reset.user_id],
    );
    await client.query('UPDATE password_resets SET used_at = now() WHERE id = $1', [reset.id]);
    await client.query('UPDATE sessions SET revoked_at = now() WHERE user_id = $1', [reset.user_id]);
  });
}

export async function getMe(pool, user) {
  const { user: fresh, permissions } = await getUserWithPermissions(pool, user.id);
  return serializeUser(fresh, permissions);
}

export { getUserWithPermissions };
