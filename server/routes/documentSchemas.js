import { z } from 'zod';

const decimalString = (label, { allowNegative = false } = {}) =>
  z
    .union([z.string(), z.number()])
    .transform((value) => String(value ?? '0'))
    .refine((value) => new RegExp(`^${allowNegative ? '-?' : ''}\\d+(\\.\\d+)?$`).test(value), `Enter a valid ${label}`);

const optionalDate = z
  .string()
  .trim()
  .optional()
  .nullable()
  .transform((value) => (value === '' || value === undefined ? null : value))
  .refine((value) => value === null || /^\d{4}-\d{2}-\d{2}$/.test(value), 'Use YYYY-MM-DD');

const optionalText = (max = 500) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((value) => (value === '' || value === undefined ? null : value));

export const itemSchema = z.object({
  productId: z.string().uuid().optional().nullable(),
  name: z.string().trim().max(250).optional().nullable(),
  description: optionalText(1000),
  sku: optionalText(80),
  hsnSac: optionalText(20),
  unit: optionalText(30),
  quantity: decimalString('quantity').refine((value) => Number(value) > 0, 'Quantity must be greater than 0'),
  rate: decimalString('rate'),
  discountType: z.enum(['percent', 'fixed']).optional().nullable(),
  discountValue: decimalString('discount').optional().default('0'),
  taxRate: z
    .union([z.string(), z.number()])
    .optional()
    .nullable()
    .transform((value) => (value === undefined || value === null || value === '' ? undefined : String(value))),
});

export const chargeSchema = z.object({
  name: z.string().trim().min(1, 'Charge name is required').max(120),
  amount: decimalString('amount'),
  taxRate: decimalString('tax rate').optional().default('0'),
});

export const documentBaseSchema = z.object({
  customerId: z.string().uuid('Select a customer'),
  status: z.enum(['draft', 'issued', 'sent', 'accepted']).optional(),
  issueDate: optionalDate,
  dueDate: optionalDate,
  validUntil: optionalDate,
  currencyCode: z.string().trim().length(3).optional(),
  exchangeRate: decimalString('exchange rate').optional(),
  placeOfSupply: optionalText(100),
  placeOfSupplyCode: optionalText(10),
  reverseCharge: z.boolean().optional(),
  items: z.array(itemSchema).min(1, 'Add at least one line item'),
  charges: z.array(chargeSchema).optional().default([]),
  invoiceDiscount: z
    .object({
      type: z.enum(['percent', 'fixed']),
      value: decimalString('discount'),
    })
    .optional()
    .nullable(),
  roundOff: z.boolean().optional(),
  notes: optionalText(2000),
  terms: optionalText(4000),
  template: z
    .enum(['classic', 'modern', 'minimal', 'compact', 'executive', 'grid_classic'])
    .optional(),
});

export const invoiceInputSchema = documentBaseSchema.extend({
  status: z.enum(['draft', 'issued']).optional(),
});

export const paymentInputSchema = z.object({
  customerId: z.string().uuid('Select a customer'),
  paymentDate: optionalDate,
  method: z.enum(['cash', 'upi', 'card', 'bank_transfer', 'cheque', 'other']),
  reference: optionalText(150),
  amount: decimalString('amount').refine((value) => Number(value) > 0, 'Amount must be greater than 0'),
  currencyCode: z.string().trim().length(3).optional(),
  notes: optionalText(1000),
  allocations: z
    .array(
      z.object({
        invoiceId: z.string().uuid(),
        amount: decimalString('amount').refine((value) => Number(value) > 0, 'Allocation must be greater than 0'),
      }),
    )
    .optional()
    .default([]),
});
