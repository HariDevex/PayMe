import { hashToken } from '../services/password.js';
import { getPermissionCodes } from '../services/authService.js';
import { forbidden, unauthorized } from './errors.js';

export function createAuthMiddleware(pool) {
  async function authenticate(req, _res, next) {
    try {
      const header = req.headers.authorization ?? '';
      const [scheme, token] = header.split(' ');
      if (scheme !== 'Bearer' || !token) {
        throw unauthorized();
      }
      const { rows } = await pool.query(
        `SELECT s.id AS session_id, u.*
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = $1
           AND s.revoked_at IS NULL
           AND s.expires_at > now()
           AND u.is_active`,
        [hashToken(token)],
      );
      const row = rows[0];
      if (!row) throw unauthorized('Session expired or invalid. Please sign in again.', 'SESSION_EXPIRED');
      req.sessionId = row.session_id;
      req.user = {
        id: row.id,
        username: row.username,
        fullName: row.full_name,
        email: row.email,
        role: row.role,
        companyId: row.company_id,
        mustChangePassword: row.must_change_password,
      };
      req.permissions = await getPermissionCodes(pool, req.user);
      next();
    } catch (error) {
      next(error);
    }
  }

  function requirePermission(code) {
    return (req, _res, next) => {
      if (req.user?.role === 'admin' || req.permissions?.includes(code)) {
        return next();
      }
      return next(forbidden());
    };
  }

  return { authenticate, requirePermission };
}
