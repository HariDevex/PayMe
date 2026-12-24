import express from 'express';
import { checkHealth } from './db/pool.js';
import { createAuthMiddleware } from './http/authMiddleware.js';
import { AppError } from './http/errors.js';
import { createAuthRoutes } from './routes/authRoutes.js';
import {
  createCustomerRoutes,
  createProductRoutes,
  createSupplierRoutes,
} from './routes/masterDataRoutes.js';
import { createInvoiceRoutes } from './routes/documentRoutes.js';

export function createApp(pool, options = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb' }));

  app.use((req, res, next) => {
    const startedAt = Date.now();
    res.on('finish', () => {
      if (options.logRequests) {
        console.log(
          `[api] ${req.method} ${req.originalUrl} ${res.statusCode} ${Date.now() - startedAt}ms`,
        );
      }
    });
    next();
  });

  const { authenticate } = createAuthMiddleware(pool);

  app.get(
    '/api/health',
    async (_req, res, next) => {
      try {
        const db = await checkHealth(pool);
        res.json({ ok: true, data: { status: 'ok', database: db } });
      } catch (error) {
        next(error);
      }
    },
  );

  app.use('/api', createAuthRoutes(pool, { authenticate }));
  app.use('/api', authenticate, createCustomerRoutes(pool));
  app.use('/api', authenticate, createSupplierRoutes(pool));
  app.use('/api', authenticate, createProductRoutes(pool));
  app.use('/api', authenticate, createInvoiceRoutes(pool));

  app.use('/api', (_req, res) => {
    res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Endpoint not found' } });
  });

  app.use((error, req, res, _next) => {
    if (error instanceof AppError) {
      return res.status(error.status).json({
        ok: false,
        error: { code: error.code, message: error.message, details: error.details },
      });
    }
    if (error?.code === '23505' || error?.code === '23514' || error?.code === '23503') {
      return res.status(409).json({
        ok: false,
        error: {
          code: 'DATABASE_CONSTRAINT',
          message: 'The operation conflicts with existing data or violates a data rule.',
        },
      });
    }
    if (error instanceof SyntaxError && 'body' in error) {
      return res.status(400).json({
        ok: false,
        error: { code: 'INVALID_JSON', message: 'Request body is not valid JSON' },
      });
    }
    console.error('[api] unhandled error', error);
    return res.status(500).json({
      ok: false,
      error: { code: 'INTERNAL_ERROR', message: 'Something went wrong. Please try again.' },
    });
  });

  return app;
}
