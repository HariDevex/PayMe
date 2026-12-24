import { forbidden } from './errors.js';

export function can(req, permission) {
  return req.user?.role === 'admin' || Boolean(req.permissions?.includes(permission));
}

export function requirePermission(code) {
  return (req, _res, next) => {
    if (can(req, code)) return next();
    return next(forbidden());
  };
}

export function requireAdmin(req, _res, next) {
  if (req.user?.role !== 'admin') {
    return next(forbidden('Administrator access is required'));
  }
  return next();
}
