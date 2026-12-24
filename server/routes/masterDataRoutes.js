import { Router } from 'express';
import { z } from 'zod';
import { withTransaction } from '../db/pool.js';
import { can, requirePermission } from '../http/guards.js';
import { asyncHandler, conflict, notFound, validationError } from '../http/errors.js';
import { recordAudit } from '../shared/docNumber.js';

/* ---------------------------------- helpers --------------------------------- */

const optionalText = (max = 250) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((value) => (value === '' || value === undefined ? null : value));

const optionalEmail = z
  .string()
  .trim()
  .max(200)
  .optional()
  .nullable()
  .transform((value) => (value === '' || value === undefined ? null : value))
  .refine((value) => value === null || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value), 'Enter a valid email address');

const money = z
  .union([z.string(), z.number()])
  .optional()
  .transform((value) => (value === undefined || value === null || value === '' ? '0' : String(value)))
  .refine((value) => /^-?\d+(\.\d+)?$/.test(value), 'Enter a valid amount');

const paginationSchema = z.object({
  search: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  deleted: z.enum(['true', 'false']).optional(),
});

export function paginationFromQuery(query) {
  const parsed = paginationSchema.safeParse(query);
  if (!parsed.success) return { error: validationError(parsed.error) };
  const page = parsed.data.page;
  const pageSize = parsed.data.pageSize;
  return { ...parsed.data, offset: (page - 1) * pageSize };
}

export function listResponse(items, total, page, pageSize) {
  return { items, total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
}

/* ---------------------------------- schemas --------------------------------- */

const customerSchema = z.object({
  name: z.string().trim().min(1, 'Customer name is required').max(200),
  companyName: optionalText(200),
  phone: optionalText(40),
  email: optionalEmail,
  gstin: optionalText(20),
  taxId: optionalText(40),
  billingAddressLine1: optionalText(250),
  billingAddressLine2: optionalText(250),
  billingCity: optionalText(100),
  billingState: optionalText(100),
  billingStateCode: optionalText(10),
  billingPincode: optionalText(20),
  billingCountry: optionalText(100),
  shippingAddressLine1: optionalText(250),
  shippingAddressLine2: optionalText(250),
  shippingCity: optionalText(100),
  shippingState: optionalText(100),
  shippingStateCode: optionalText(10),
  shippingPincode: optionalText(20),
  shippingCountry: optionalText(100),
  dateOfBirth: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((value) => (value === '' || value === undefined ? null : value))
    .refine((value) => value === null || /^\d{4}-\d{2}-\d{2}$/.test(value), 'Use YYYY-MM-DD'),
  gender: optionalText(30),
  openingBalance: money,
  notes: optionalText(2000),
  customFields: z.record(z.any()).optional().default({}),
});

const supplierSchema = z.object({
  name: z.string().trim().min(1, 'Supplier name is required').max(200),
  companyName: optionalText(200),
  phone: optionalText(40),
  email: optionalEmail,
  gstin: optionalText(20),
  taxId: optionalText(40),
  addressLine1: optionalText(250),
  addressLine2: optionalText(250),
  city: optionalText(100),
  state: optionalText(100),
  stateCode: optionalText(10),
  pincode: optionalText(20),
  country: optionalText(100),
  openingBalance: money,
  notes: optionalText(2000),
  customFields: z.record(z.any()).optional().default({}),
});

const productSchema = z.object({
  name: z.string().trim().min(1, 'Product name is required').max(200),
  description: optionalText(2000),
  type: z.enum(['product', 'service']).default('product'),
  sku: optionalText(80),
  categoryId: z.string().uuid().optional().nullable(),
  unitId: z.string().uuid().optional().nullable(),
  hsnSac: optionalText(20),
  taxConfigId: z.string().uuid().optional().nullable(),
  sellingPrice: money,
  purchasePrice: money,
  stockTracked: z.boolean().optional().default(true),
  openingStock: money,
  lowStockQty: z
    .union([z.string(), z.number()])
    .optional()
    .nullable()
    .transform((value) => (value === undefined || value === null || value === '' ? null : String(value)))
    .refine((value) => value === null || /^\d+(\.\d+)?$/.test(value), 'Enter a valid quantity'),
  isActive: z.boolean().optional().default(true),
});

function serializeCustomer(row) {
  return {
    id: row.id,
    companyId: row.company_id,
    name: row.name,
    companyName: row.company_name,
    phone: row.phone,
    email: row.email,
    gstin: row.gstin,
    taxId: row.tax_id,
    billingAddressLine1: row.billing_address_line1,
    billingAddressLine2: row.billing_address_line2,
    billingCity: row.billing_city,
    billingState: row.billing_state,
    billingStateCode: row.billing_state_code,
    billingPincode: row.billing_pincode,
    billingCountry: row.billing_country,
    shippingAddressLine1: row.shipping_address_line1,
    shippingAddressLine2: row.shipping_address_line2,
    shippingCity: row.shipping_city,
    shippingState: row.shipping_state,
    shippingStateCode: row.shipping_state_code,
    shippingPincode: row.shipping_pincode,
    shippingCountry: row.shipping_country,
    dateOfBirth: row.date_of_birth ? row.date_of_birth.toISOString?.().slice(0, 10) ?? row.date_of_birth : null,
    gender: row.gender,
    openingBalance: row.opening_balance,
    notes: row.notes,
    customFields: row.custom_fields ?? {},
    deletedAt: row.deleted_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function serializeSupplier(row) {
  return {
    id: row.id,
    companyId: row.company_id,
    name: row.name,
    companyName: row.company_name,
    phone: row.phone,
    email: row.email,
    gstin: row.gstin,
    taxId: row.tax_id,
    addressLine1: row.address_line1,
    addressLine2: row.address_line2,
    city: row.city,
    state: row.state,
    stateCode: row.state_code,
    pincode: row.pincode,
    country: row.country,
    openingBalance: row.opening_balance,
    notes: row.notes,
    customFields: row.custom_fields ?? {},
    deletedAt: row.deleted_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function serializeProduct(row, includePurchasePrice) {
  return {
    id: row.id,
    companyId: row.company_id,
    name: row.name,
    description: row.description,
    type: row.type,
    sku: row.sku,
    categoryId: row.category_id,
    categoryName: row.category_name ?? null,
    unitId: row.unit_id,
    unitName: row.unit_name ?? null,
    hsnSac: row.hsn_sac,
    taxConfigId: row.tax_config_id,
    taxRate: row.tax_rate ?? null,
    sellingPrice: row.selling_price,
    purchasePrice: includePurchasePrice ? row.purchase_price : null,
    stockTracked: row.stock_tracked,
    stockQty: row.stock_qty,
    lowStockQty: row.low_stock_qty,
    isActive: row.is_active,
    deletedAt: row.deleted_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/* ---------------------------------- routes ---------------------------------- */

export function createCustomerRoutes(pool) {
  const router = Router();
  const guardEdit = requirePermission('customers.manage');
  const guardDelete = requirePermission('delete.records');

  router.get(
    '/customers',
    asyncHandler(async (req, res) => {
      const paging = paginationFromQuery(req.query);
      if (paging.error) throw paging.error;
      const deleted = paging.deleted === 'true';
      const params = [req.user.companyId];
      let where = 'c.company_id = $1 AND c.deleted_at IS ' + (deleted ? 'NOT NULL' : 'NULL');
      if (paging.search) {
        params.push(`%${paging.search}%`);
        where += ` AND (c.name ILIKE $${params.length} OR c.company_name ILIKE $${params.length} OR c.phone ILIKE $${params.length} OR c.email ILIKE $${params.length} OR c.gstin ILIKE $${params.length})`;
      }
      const count = await pool.query(`SELECT COUNT(*)::int AS n FROM customers c WHERE ${where}`, params);
      const rows = await pool.query(
        `SELECT c.* FROM customers c WHERE ${where}
         ORDER BY c.created_at DESC, c.name ASC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, paging.pageSize, paging.offset],
      );
      res.json({
        ok: true,
        data: listResponse(rows.rows.map(serializeCustomer), count.rows[0].n, paging.page, paging.pageSize),
      });
    }),
  );

  router.get(
    '/customers/:id',
    asyncHandler(async (req, res) => {
      const { rows } = await pool.query(
        'SELECT * FROM customers WHERE id = $1 AND company_id = $2',
        [req.params.id, req.user.companyId],
      );
      if (!rows[0]) throw notFound('Customer not found');
      res.json({ ok: true, data: serializeCustomer(rows[0]) });
    }),
  );

  router.post(
    '/customers',
    guardEdit,
    asyncHandler(async (req, res) => {
      const parsed = customerSchema.safeParse(req.body);
      if (!parsed.success) throw validationError(parsed.error);
      const c = parsed.data;
      const created = await withTransaction(pool, async (client) => {
        const { rows } = await client.query(
          `INSERT INTO customers (
            company_id, name, company_name, phone, email, gstin, tax_id,
            billing_address_line1, billing_address_line2, billing_city, billing_state, billing_state_code, billing_pincode, billing_country,
            shipping_address_line1, shipping_address_line2, shipping_city, shipping_state, shipping_state_code, shipping_pincode, shipping_country,
            date_of_birth, gender, opening_balance, notes, custom_fields, created_by
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26::jsonb,$27)
          RETURNING *`,
          [
            req.user.companyId, c.name, c.companyName, c.phone, c.email, c.gstin, c.taxId,
            c.billingAddressLine1, c.billingAddressLine2, c.billingCity, c.billingState, c.billingStateCode, c.billingPincode, c.billingCountry,
            c.shippingAddressLine1, c.shippingAddressLine2, c.shippingCity, c.shippingState, c.shippingStateCode, c.shippingPincode, c.shippingCountry,
            c.dateOfBirth, c.gender, c.openingBalance, c.notes, JSON.stringify(c.customFields ?? {}), req.user.id,
          ],
        );
        await recordAudit(client, {
          companyId: req.user.companyId,
          userId: req.user.id,
          action: 'customer.created',
          entityType: 'customer',
          entityId: rows[0].id,
          metadata: { name: c.name },
        });
        return rows[0];
      });
      res.status(201).json({ ok: true, data: serializeCustomer(created) });
    }),
  );

  router.put(
    '/customers/:id',
    guardEdit,
    asyncHandler(async (req, res) => {
      const parsed = customerSchema.safeParse(req.body);
      if (!parsed.success) throw validationError(parsed.error);
      const c = parsed.data;
      const updated = await withTransaction(pool, async (client) => {
        const { rows } = await client.query(
          `UPDATE customers SET
            name=$3, company_name=$4, phone=$5, email=$6, gstin=$7, tax_id=$8,
            billing_address_line1=$9, billing_address_line2=$10, billing_city=$11, billing_state=$12, billing_state_code=$13, billing_pincode=$14, billing_country=$15,
            shipping_address_line1=$16, shipping_address_line2=$17, shipping_city=$18, shipping_state=$19, shipping_state_code=$20, shipping_pincode=$21, shipping_country=$22,
            date_of_birth=$23, gender=$24, opening_balance=$25, notes=$26, custom_fields=$27::jsonb, updated_at=now()
           WHERE id=$1 AND company_id=$2 AND deleted_at IS NULL
           RETURNING *`,
          [
            req.params.id, req.user.companyId, c.name, c.companyName, c.phone, c.email, c.gstin, c.taxId,
            c.billingAddressLine1, c.billingAddressLine2, c.billingCity, c.billingState, c.billingStateCode, c.billingPincode, c.billingCountry,
            c.shippingAddressLine1, c.shippingAddressLine2, c.shippingCity, c.shippingState, c.shippingStateCode, c.shippingPincode, c.shippingCountry,
            c.dateOfBirth, c.gender, c.openingBalance, c.notes, JSON.stringify(c.customFields ?? {}),
          ],
        );
        if (!rows[0]) throw notFound('Customer not found');
        await recordAudit(client, {
          companyId: req.user.companyId,
          userId: req.user.id,
          action: 'customer.updated',
          entityType: 'customer',
          entityId: rows[0].id,
        });
        return rows[0];
      });
      res.json({ ok: true, data: serializeCustomer(updated) });
    }),
  );

  router.delete(
    '/customers/:id',
    guardDelete,
    asyncHandler(async (req, res) => {
      await withTransaction(pool, async (client) => {
        const { rows } = await client.query(
          `UPDATE customers SET deleted_at = now(), updated_at = now()
           WHERE id = $1 AND company_id = $2 AND deleted_at IS NULL RETURNING id, name`,
          [req.params.id, req.user.companyId],
        );
        if (!rows[0]) throw notFound('Customer not found');
        await recordAudit(client, {
          companyId: req.user.companyId,
          userId: req.user.id,
          action: 'customer.deleted',
          entityType: 'customer',
          entityId: rows[0].id,
          metadata: { name: rows[0].name },
        });
      });
      res.json({ ok: true, data: { deleted: true } });
    }),
  );

  router.post(
    '/customers/:id/restore',
    guardDelete,
    asyncHandler(async (req, res) => {
      const { rows } = await pool.query(
        `UPDATE customers SET deleted_at = NULL, updated_at = now()
         WHERE id = $1 AND company_id = $2 AND deleted_at IS NOT NULL RETURNING *`,
        [req.params.id, req.user.companyId],
      );
      if (!rows[0]) throw notFound('Customer not found in trash');
      res.json({ ok: true, data: serializeCustomer(rows[0]) });
    }),
  );

  return router;
}

export function createSupplierRoutes(pool) {
  const router = Router();
  const guardEdit = requirePermission('suppliers.manage');
  const guardDelete = requirePermission('delete.records');

  router.get(
    '/suppliers',
    asyncHandler(async (req, res) => {
      const paging = paginationFromQuery(req.query);
      if (paging.error) throw paging.error;
      const deleted = paging.deleted === 'true';
      const params = [req.user.companyId];
      let where = 's.company_id = $1 AND s.deleted_at IS ' + (deleted ? 'NOT NULL' : 'NULL');
      if (paging.search) {
        params.push(`%${paging.search}%`);
        where += ` AND (s.name ILIKE $${params.length} OR s.company_name ILIKE $${params.length} OR s.phone ILIKE $${params.length} OR s.email ILIKE $${params.length} OR s.gstin ILIKE $${params.length})`;
      }
      const count = await pool.query(`SELECT COUNT(*)::int AS n FROM suppliers s WHERE ${where}`, params);
      const rows = await pool.query(
        `SELECT s.* FROM suppliers s WHERE ${where}
         ORDER BY s.created_at DESC, s.name ASC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, paging.pageSize, paging.offset],
      );
      res.json({
        ok: true,
        data: listResponse(rows.rows.map(serializeSupplier), count.rows[0].n, paging.page, paging.pageSize),
      });
    }),
  );

  router.get(
    '/suppliers/:id',
    asyncHandler(async (req, res) => {
      const { rows } = await pool.query(
        'SELECT * FROM suppliers WHERE id = $1 AND company_id = $2',
        [req.params.id, req.user.companyId],
      );
      if (!rows[0]) throw notFound('Supplier not found');
      res.json({ ok: true, data: serializeSupplier(rows[0]) });
    }),
  );

  router.post(
    '/suppliers',
    guardEdit,
    asyncHandler(async (req, res) => {
      const parsed = supplierSchema.safeParse(req.body);
      if (!parsed.success) throw validationError(parsed.error);
      const s = parsed.data;
      const created = await withTransaction(pool, async (client) => {
        const { rows } = await client.query(
          `INSERT INTO suppliers (
            company_id, name, company_name, phone, email, gstin, tax_id,
            address_line1, address_line2, city, state, state_code, pincode, country,
            opening_balance, notes, custom_fields, created_by
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18)
          RETURNING *`,
          [
            req.user.companyId, s.name, s.companyName, s.phone, s.email, s.gstin, s.taxId,
            s.addressLine1, s.addressLine2, s.city, s.state, s.stateCode, s.pincode, s.country,
            s.openingBalance, s.notes, JSON.stringify(s.customFields ?? {}), req.user.id,
          ],
        );
        await recordAudit(client, {
          companyId: req.user.companyId,
          userId: req.user.id,
          action: 'supplier.created',
          entityType: 'supplier',
          entityId: rows[0].id,
          metadata: { name: s.name },
        });
        return rows[0];
      });
      res.status(201).json({ ok: true, data: serializeSupplier(created) });
    }),
  );

  router.put(
    '/suppliers/:id',
    guardEdit,
    asyncHandler(async (req, res) => {
      const parsed = supplierSchema.safeParse(req.body);
      if (!parsed.success) throw validationError(parsed.error);
      const s = parsed.data;
      const updated = await withTransaction(pool, async (client) => {
        const { rows } = await client.query(
          `UPDATE suppliers SET
            name=$3, company_name=$4, phone=$5, email=$6, gstin=$7, tax_id=$8,
            address_line1=$9, address_line2=$10, city=$11, state=$12, state_code=$13, pincode=$14, country=$15,
            opening_balance=$16, notes=$17, custom_fields=$18::jsonb, updated_at=now()
           WHERE id=$1 AND company_id=$2 AND deleted_at IS NULL RETURNING *`,
          [
            req.params.id, req.user.companyId, s.name, s.companyName, s.phone, s.email, s.gstin, s.taxId,
            s.addressLine1, s.addressLine2, s.city, s.state, s.stateCode, s.pincode, s.country,
            s.openingBalance, s.notes, JSON.stringify(s.customFields ?? {}),
          ],
        );
        if (!rows[0]) throw notFound('Supplier not found');
        await recordAudit(client, {
          companyId: req.user.companyId,
          userId: req.user.id,
          action: 'supplier.updated',
          entityType: 'supplier',
          entityId: rows[0].id,
        });
        return rows[0];
      });
      res.json({ ok: true, data: serializeSupplier(updated) });
    }),
  );

  router.delete(
    '/suppliers/:id',
    guardDelete,
    asyncHandler(async (req, res) => {
      await withTransaction(pool, async (client) => {
        const { rows } = await client.query(
          `UPDATE suppliers SET deleted_at = now(), updated_at = now()
           WHERE id = $1 AND company_id = $2 AND deleted_at IS NULL RETURNING id, name`,
          [req.params.id, req.user.companyId],
        );
        if (!rows[0]) throw notFound('Supplier not found');
        await recordAudit(client, {
          companyId: req.user.companyId,
          userId: req.user.id,
          action: 'supplier.deleted',
          entityType: 'supplier',
          entityId: rows[0].id,
          metadata: { name: rows[0].name },
        });
      });
      res.json({ ok: true, data: { deleted: true } });
    }),
  );

  router.post(
    '/suppliers/:id/restore',
    guardDelete,
    asyncHandler(async (req, res) => {
      const { rows } = await pool.query(
        `UPDATE suppliers SET deleted_at = NULL, updated_at = now()
         WHERE id = $1 AND company_id = $2 AND deleted_at IS NOT NULL RETURNING *`,
        [req.params.id, req.user.companyId],
      );
      if (!rows[0]) throw notFound('Supplier not found in trash');
      res.json({ ok: true, data: serializeSupplier(rows[0]) });
    }),
  );

  return router;
}

export function createProductRoutes(pool) {
  const router = Router();
  const guardEdit = requirePermission('products.manage');
  const guardDelete = requirePermission('delete.records');
  const guardStock = requirePermission('inventory.edit_stock');

  const baseSelect = `
    SELECT p.*, c.name AS category_name, u.name AS unit_name, t.rate AS tax_rate
    FROM products p
    LEFT JOIN product_categories c ON c.id = p.category_id
    LEFT JOIN units u ON u.id = p.unit_id
    LEFT JOIN tax_configurations t ON t.id = p.tax_config_id
  `;

  router.get(
    '/products/meta',
    asyncHandler(async (req, res) => {
      const [categories, units, taxes] = await Promise.all([
        pool.query('SELECT * FROM product_categories WHERE company_id = $1 ORDER BY name', [req.user.companyId]),
        pool.query('SELECT * FROM units WHERE company_id = $1 OR company_id IS NULL ORDER BY name', [req.user.companyId]),
        pool.query('SELECT * FROM tax_configurations WHERE company_id = $1 ORDER BY rate', [req.user.companyId]),
      ]);
      res.json({
        ok: true,
        data: {
          categories: categories.rows.map((row) => ({ id: row.id, name: row.name })),
          units: units.rows.map((row) => ({ id: row.id, name: row.name, shortName: row.short_name, isSystem: row.is_system })),
          taxConfigurations: taxes.rows.map((row) => ({
            id: row.id,
            name: row.name,
            rate: row.rate,
            cgstRate: row.cgst_rate,
            sgstRate: row.sgst_rate,
            igstRate: row.igst_rate,
            cessRate: row.cess_rate,
            isDefault: row.is_default,
          })),
        },
      });
    }),
  );

  router.post(
    '/product-categories',
    guardEdit,
    asyncHandler(async (req, res) => {
      const parsed = z.object({ name: z.string().trim().min(1).max(120) }).safeParse(req.body);
      if (!parsed.success) throw validationError(parsed.error);
      try {
        const { rows } = await pool.query(
          'INSERT INTO product_categories (company_id, name) VALUES ($1, $2) RETURNING *',
          [req.user.companyId, parsed.data.name],
        );
        res.status(201).json({ ok: true, data: { id: rows[0].id, name: rows[0].name } });
      } catch (error) {
        if (error.code === '23505') throw conflict('A category with this name already exists');
        throw error;
      }
    }),
  );

  router.get(
    '/products',
    asyncHandler(async (req, res) => {
      const paging = paginationFromQuery(req.query);
      if (paging.error) throw paging.error;
      const deleted = paging.deleted === 'true';
      const includePurchase = can(req, 'purchase_prices.view');
      const params = [req.user.companyId];
      let where = 'p.company_id = $1 AND p.deleted_at IS ' + (deleted ? 'NOT NULL' : 'NULL');
      if (paging.search) {
        params.push(`%${paging.search}%`);
        where += ` AND (p.name ILIKE $${params.length} OR p.sku ILIKE $${params.length} OR p.hsn_sac ILIKE $${params.length})`;
      }
      if (req.query.type === 'product' || req.query.type === 'service') {
        params.push(req.query.type);
        where += ` AND p.type = $${params.length}`;
      }
      if (req.query.lowStock === 'true') {
        where += ' AND p.stock_tracked AND p.low_stock_qty IS NOT NULL AND p.stock_qty <= p.low_stock_qty';
      }
      const count = await pool.query(`SELECT COUNT(*)::int AS n FROM products p WHERE ${where}`, params);
      const rows = await pool.query(
        `${baseSelect} WHERE ${where}
         ORDER BY p.created_at DESC, p.name ASC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, paging.pageSize, paging.offset],
      );
      res.json({
        ok: true,
        data: listResponse(
          rows.rows.map((row) => serializeProduct(row, includePurchase)),
          count.rows[0].n,
          paging.page,
          paging.pageSize,
        ),
      });
    }),
  );

  router.get(
    '/products/:id',
    asyncHandler(async (req, res) => {
      const { rows } = await pool.query(`${baseSelect} WHERE p.id = $1 AND p.company_id = $2`, [
        req.params.id,
        req.user.companyId,
      ]);
      if (!rows[0]) throw notFound('Product not found');
      res.json({ ok: true, data: serializeProduct(rows[0], can(req, 'purchase_prices.view')) });
    }),
  );

  router.post(
    '/products',
    guardEdit,
    asyncHandler(async (req, res) => {
      const parsed = productSchema.safeParse(req.body);
      if (!parsed.success) throw validationError(parsed.error);
      const p = parsed.data;
      const openingStock = p.type === 'service' || !p.stockTracked ? '0' : p.openingStock;
      if (p.type === 'service' && Number(openingStock) !== 0) {
        throw validationError({ issues: [{ path: ['openingStock'], message: 'Services cannot hold stock' }] });
      }
      if (Number(openingStock) < 0) {
        throw validationError({ issues: [{ path: ['openingStock'], message: 'Opening stock cannot be negative' }] });
      }
      const canSetPurchasePrice = can(req, 'purchase_prices.view');
      const stockAllowed = canSetPurchasePrice && can(req, 'inventory.edit_stock');
      if (Number(openingStock) > 0 && !stockAllowed) {
        throw validationError({
          issues: [{ path: ['openingStock'], message: 'You do not have permission to set opening stock' }],
        });
      }
      const created = await withTransaction(pool, async (client) => {
        const { rows } = await client.query(
          `INSERT INTO products (
            company_id, name, description, type, sku, category_id, unit_id, hsn_sac, tax_config_id,
            selling_price, purchase_price, stock_tracked, stock_qty, low_stock_qty, is_active, created_by
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
          RETURNING *`,
          [
            req.user.companyId, p.name, p.description, p.type, p.sku, p.categoryId, p.unitId, p.hsnSac, p.taxConfigId,
            p.sellingPrice, canSetPurchasePrice ? p.purchasePrice : '0', p.stockTracked, openingStock, p.lowStockQty, p.isActive, req.user.id,
          ],
        );
        const product = rows[0];
        if (Number(openingStock) > 0) {
          await client.query(
            `INSERT INTO inventory_movements (company_id, product_id, direction, quantity, balance_after, reference_type, reason, created_by)
             VALUES ($1, $2, 'in', $3, $3, 'opening_stock', 'Opening stock', $4)`,
            [req.user.companyId, product.id, openingStock, req.user.id],
          );
        }
        await recordAudit(client, {
          companyId: req.user.companyId,
          userId: req.user.id,
          action: 'product.created',
          entityType: 'product',
          entityId: product.id,
          metadata: { name: product.name },
        });
        return product;
      });
      const { rows } = await pool.query(`${baseSelect} WHERE p.id = $1`, [created.id]);
      res.status(201).json({ ok: true, data: serializeProduct(rows[0], canSetPurchasePrice) });
    }),
  );

  router.put(
    '/products/:id',
    guardEdit,
    asyncHandler(async (req, res) => {
      const parsed = productSchema.safeParse(req.body);
      if (!parsed.success) throw validationError(parsed.error);
      const p = parsed.data;
      const canSetPurchasePrice = can(req, 'purchase_prices.view');
      const updatedId = await withTransaction(pool, async (client) => {
        const existing = await client.query(
          'SELECT * FROM products WHERE id = $1 AND company_id = $2 AND deleted_at IS NULL',
          [req.params.id, req.user.companyId],
        );
        if (!existing.rows[0]) throw notFound('Product not found');
        const prev = existing.rows[0];
        const openingStock = p.type === 'service' || !p.stockTracked ? '0' : p.openingStock;
        // Opening stock on edit is only allowed while no movements exist and user may edit stock.
        const movements = await client.query('SELECT COUNT(*)::int AS n FROM inventory_movements WHERE product_id = $1', [prev.id]);
        const stockChanged = String(prev.stock_qty) !== String(openingStock);
        if (stockChanged) {
          if (movements.rows[0].n > 0) {
            throw conflict('Stock has movements. Use a stock adjustment instead of editing stock directly.');
          }
          if (!can(req, 'inventory.edit_stock')) {
            throw validationError({
              issues: [{ path: ['openingStock'], message: 'You do not have permission to edit stock' }],
            });
          }
          if (Number(openingStock) < 0) {
            throw validationError({ issues: [{ path: ['openingStock'], message: 'Stock cannot be negative' }] });
          }
        }
        const { rows } = await client.query(
          `UPDATE products SET
            name=$3, description=$4, type=$5, sku=$6, category_id=$7, unit_id=$8, hsn_sac=$9, tax_config_id=$10,
            selling_price=$11, purchase_price=$12, stock_tracked=$13, stock_qty=$14, low_stock_qty=$15, is_active=$16, updated_at=now()
           WHERE id=$1 AND company_id=$2 AND deleted_at IS NULL RETURNING *`,
          [
            req.params.id, req.user.companyId, p.name, p.description, p.type, p.sku, p.categoryId, p.unitId, p.hsnSac, p.taxConfigId,
            p.sellingPrice, canSetPurchasePrice ? p.purchasePrice : prev.purchase_price, p.stockTracked, openingStock, p.lowStockQty, p.isActive,
          ],
        );
        if (stockChanged && Number(openingStock) > 0) {
          await client.query(
            `INSERT INTO inventory_movements (company_id, product_id, direction, quantity, balance_after, reference_type, reason, created_by)
             VALUES ($1, $2, 'in', $3, $3, 'opening_stock', 'Opening stock', $4)`,
            [req.user.companyId, rows[0].id, openingStock, req.user.id],
          );
        }
        await recordAudit(client, {
          companyId: req.user.companyId,
          userId: req.user.id,
          action: 'product.updated',
          entityType: 'product',
          entityId: rows[0].id,
        });
        return rows[0].id;
      });
      const { rows } = await pool.query(`${baseSelect} WHERE p.id = $1`, [updatedId]);
      res.json({ ok: true, data: serializeProduct(rows[0], canSetPurchasePrice) });
    }),
  );

  router.post(
    '/products/:id/adjust-stock',
    guardStock,
    asyncHandler(async (req, res) => {
      const parsed = z
        .object({
          direction: z.enum(['in', 'out']),
          quantity: z.union([z.string(), z.number()]).transform((v) => String(v)).refine((v) => /^\d+(\.\d+)?$/.test(v) && Number(v) > 0, 'Enter a quantity greater than 0'),
          reason: z.string().trim().max(300).optional(),
        })
        .safeParse(req.body);
      if (!parsed.success) throw validationError(parsed.error);
      const { direction, quantity, reason } = parsed.data;
      const result = await withTransaction(pool, async (client) => {
        const { rows } = await client.query(
          'SELECT * FROM products WHERE id = $1 AND company_id = $2 AND deleted_at IS NULL FOR UPDATE',
          [req.params.id, req.user.companyId],
        );
        const product = rows[0];
        if (!product) throw notFound('Product not found');
        if (!product.stock_tracked) throw conflict('Stock tracking is disabled for this product');
        const current = Number(product.stock_qty);
        const delta = direction === 'in' ? Number(quantity) : -Number(quantity);
        const next = current + delta;
        if (next < 0) throw conflict('Insufficient stock for this adjustment');
        const updated = await client.query(
          'UPDATE products SET stock_qty = $1, updated_at = now() WHERE id = $2 RETURNING *',
          [String(next), product.id],
        );
        await client.query(
          `INSERT INTO inventory_movements (company_id, product_id, direction, quantity, balance_after, reference_type, reason, created_by)
           VALUES ($1, $2, $3, $4, $5, 'adjustment', $6, $7)`,
          [req.user.companyId, product.id, direction, quantity, String(next), reason ?? null, req.user.id],
        );
        await recordAudit(client, {
          companyId: req.user.companyId,
          userId: req.user.id,
          action: 'product.stock_adjusted',
          entityType: 'product',
          entityId: product.id,
          metadata: { direction, quantity, reason: reason ?? null },
        });
        return updated.rows[0];
      });
      const { rows } = await pool.query(`${baseSelect} WHERE p.id = $1`, [result.id]);
      res.json({ ok: true, data: serializeProduct(rows[0], true) });
    }),
  );

  router.get(
    '/products/:id/movements',
    asyncHandler(async (req, res) => {
      const { rows } = await pool.query(
        `SELECT m.*, u.username AS created_by_username
         FROM inventory_movements m
         LEFT JOIN users u ON u.id = m.created_by
         WHERE m.product_id = $1 AND m.company_id = $2
         ORDER BY m.created_at DESC LIMIT 100`,
        [req.params.id, req.user.companyId],
      );
      res.json({
        ok: true,
        data: rows.map((row) => ({
          id: row.id,
          direction: row.direction,
          quantity: row.quantity,
          balanceAfter: row.balance_after,
          referenceType: row.reference_type,
          referenceId: row.reference_id,
          reason: row.reason,
          createdBy: row.created_by_username,
          createdAt: row.created_at,
        })),
      });
    }),
  );

  router.delete(
    '/products/:id',
    guardDelete,
    asyncHandler(async (req, res) => {
      await withTransaction(pool, async (client) => {
        const { rows } = await client.query(
          `UPDATE products SET deleted_at = now(), updated_at = now()
           WHERE id = $1 AND company_id = $2 AND deleted_at IS NULL RETURNING id, name`,
          [req.params.id, req.user.companyId],
        );
        if (!rows[0]) throw notFound('Product not found');
        await recordAudit(client, {
          companyId: req.user.companyId,
          userId: req.user.id,
          action: 'product.deleted',
          entityType: 'product',
          entityId: rows[0].id,
          metadata: { name: rows[0].name },
        });
      });
      res.json({ ok: true, data: { deleted: true } });
    }),
  );

  router.post(
    '/products/:id/restore',
    guardDelete,
    asyncHandler(async (req, res) => {
      const { rows } = await pool.query(
        `UPDATE products SET deleted_at = NULL, updated_at = now()
         WHERE id = $1 AND company_id = $2 AND deleted_at IS NOT NULL RETURNING *`,
        [req.params.id, req.user.companyId],
      );
      if (!rows[0]) throw notFound('Product not found in trash');
      res.json({ ok: true, data: serializeProduct(rows[0], can(req, 'purchase_prices.view')) });
    }),
  );

  return router;
}

export { serializeCustomer, serializeSupplier };
