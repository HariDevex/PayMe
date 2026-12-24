export class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function badRequest(message, details, code = 'VALIDATION_ERROR') {
  return new AppError(400, code, message, details);
}

export function unauthorized(message = 'Authentication required', code = 'UNAUTHORIZED') {
  return new AppError(401, code, message);
}

export function forbidden(message = 'You do not have permission to perform this action', code = 'FORBIDDEN') {
  return new AppError(403, code, message);
}

export function notFound(message = 'Resource not found', code = 'NOT_FOUND') {
  return new AppError(404, code, message);
}

export function conflict(message, code = 'CONFLICT') {
  return new AppError(409, code, message);
}

export function validationError(zodError) {
  const details = zodError.issues?.map((issue) => ({
    path: issue.path.join('.'),
    message: issue.message,
  }));
  return new AppError(400, 'VALIDATION_ERROR', 'Please check the highlighted fields', details);
}

export function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}
