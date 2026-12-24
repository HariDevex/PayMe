import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, badRequest, validationError } from '../http/errors.js';
import {
  changePassword,
  getMe,
  getRecoveryQuestion,
  initializeApplication,
  isSetupComplete,
  login,
  logout,
  resetPasswordWithToken,
  verifyRecoveryAnswer,
} from '../services/authService.js';

const optionalText = (max = 200) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((value) => (value === '' ? undefined : value));

const setupSchema = z.object({
  company: z.object({
    name: z.string().trim().min(1, 'Company name is required').max(200),
    legalName: optionalText(200),
    gstin: optionalText(20),
    taxIdLabel: optionalText(40),
    taxIdNumber: optionalText(40),
    email: z.string().trim().email('Enter a valid email').optional().or(z.literal('')),
    phone: optionalText(40),
    addressLine1: optionalText(250),
    city: optionalText(100),
    state: optionalText(100),
    stateCode: optionalText(10),
    pincode: optionalText(20),
    country: optionalText(100),
    currencyCode: z.string().trim().length(3).default('INR'),
  }),
  adminFullName: optionalText(150),
  adminUsername: z
    .string()
    .trim()
    .min(3, 'Username must be at least 3 characters')
    .max(40)
    .regex(/^[a-zA-Z0-9._-]+$/, 'Use letters, numbers, dot, dash or underscore only'),
  adminEmail: z.string().trim().email('Enter a valid email').optional().or(z.literal('')),
  adminPassword: z.string().min(8, 'Password must be at least 8 characters').max(200),
  forcePasswordChange: z.boolean().optional(),
  recoveryQuestion: optionalText(200),
  recoveryAnswer: optionalText(200),
});

const loginSchema = z.object({
  username: z.string().trim().min(1, 'Username is required'),
  password: z.string().min(1, 'Password is required'),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: z.string().min(8, 'New password must be at least 8 characters').max(200),
});

const recoveryQuestionSchema = z.object({
  username: z.string().trim().min(1, 'Username is required'),
});

const recoveryVerifySchema = z.object({
  username: z.string().trim().min(1, 'Username is required'),
  answer: z.string().trim().min(1, 'Answer is required'),
});

const resetPasswordSchema = z.object({
  resetToken: z.string().min(10),
  newPassword: z.string().min(8, 'New password must be at least 8 characters').max(200),
});

export function createAuthRoutes(pool, { authenticate }) {
  const router = Router();

  router.get(
    '/setup/status',
    asyncHandler(async (_req, res) => {
      res.json({ ok: true, data: { initialized: await isSetupComplete(pool) } });
    }),
  );

  router.post(
    '/setup/initialize',
    asyncHandler(async (req, res) => {
      const parsed = setupSchema.safeParse(req.body);
      if (!parsed.success) throw validationError(parsed.error);
      const input = parsed.data;
      if (Boolean(input.recoveryQuestion) !== Boolean(input.recoveryAnswer)) {
        throw badRequest('Recovery question and answer must be provided together');
      }
      const result = await initializeApplication(pool, {
        ...input,
        company: {
          ...input.company,
          email: input.company.email || undefined,
        },
        adminEmail: input.adminEmail || undefined,
      });
      res.status(201).json({ ok: true, data: result });
    }),
  );

  router.post(
    '/auth/login',
    asyncHandler(async (req, res) => {
      const parsed = loginSchema.safeParse(req.body);
      if (!parsed.success) throw validationError(parsed.error);
      const result = await login(pool, {
        ...parsed.data,
        ipAddress: req.ip,
      });
      res.json({ ok: true, data: result });
    }),
  );

  router.post(
    '/auth/logout',
    authenticate,
    asyncHandler(async (req, res) => {
      await logout(pool, req.sessionId);
      res.json({ ok: true, data: { loggedOut: true } });
    }),
  );

  router.get(
    '/auth/me',
    authenticate,
    asyncHandler(async (req, res) => {
      res.json({ ok: true, data: await getMe(pool, req.user) });
    }),
  );

  router.post(
    '/auth/change-password',
    authenticate,
    asyncHandler(async (req, res) => {
      const parsed = changePasswordSchema.safeParse(req.body);
      if (!parsed.success) throw validationError(parsed.error);
      await changePassword(pool, req.user.id, parsed.data);
      res.json({ ok: true, data: { changed: true } });
    }),
  );

  router.post(
    '/auth/forgot-password/question',
    asyncHandler(async (req, res) => {
      const parsed = recoveryQuestionSchema.safeParse(req.body);
      if (!parsed.success) throw validationError(parsed.error);
      const question = await getRecoveryQuestion(pool, parsed.data.username);
      res.json({ ok: true, data: { question } });
    }),
  );

  router.post(
    '/auth/forgot-password/verify',
    asyncHandler(async (req, res) => {
      const parsed = recoveryVerifySchema.safeParse(req.body);
      if (!parsed.success) throw validationError(parsed.error);
      res.json({ ok: true, data: await verifyRecoveryAnswer(pool, parsed.data) });
    }),
  );

  router.post(
    '/auth/reset-password',
    asyncHandler(async (req, res) => {
      const parsed = resetPasswordSchema.safeParse(req.body);
      if (!parsed.success) throw validationError(parsed.error);
      await resetPasswordWithToken(pool, parsed.data);
      res.json({ ok: true, data: { reset: true } });
    }),
  );

  return router;
}
