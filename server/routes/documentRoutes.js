import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, validationError } from '../http/errors.js';
import { requirePermission } from '../http/guards.js';
import { paginationFromQuery, listResponse } from './masterDataRoutes.js';
import { invoiceInputSchema, paymentInputSchema } from './documentSchemas.js';
import {
  buildInvoiceListFilters,
  cloneInvoice,
  createInvoice,
  declineInvoice,
  getInvoiceDetail,
  issueInvoice,
  restoreInvoice,
  serializeInvoiceRow,
  softDeleteInvoice,
  updateInvoice,
  voidInvoice,
  writeOffInvoice,
} from '../services/invoiceService.js';
import {
  cloneQuotation,
  convertQuotationToInvoice,
  createQuotation,
  getQuotationDetail,
  restoreQuotation,
  setQuotationStatus,
  softDeleteQuotation,
  updateQuotation,
} from '../services/quotationService.js';
import {
  createPayment,
  fetchPaymentById,
  serializePayment,
  voidPayment,
} from '../services/paymentService.js';
import { generateInvoicePdf } from '../pdf/invoicePdf.js';
import { generateReceiptPdf } from '../pdf/receiptPdf.js';

export function createInvoiceRoutes(pool) {
  const router = Router();
  const guardManage = requirePermission('invoices.manage');
  const guardQuotes = requirePermission('quotations.manage');
  const guardPayments = requirePermission('payments.manage');
  const guardDelete = requirePermission('delete.records');

  /* --------------------------------- invoices -------------------------------- */

  router.get(
    '/invoices',
    asyncHandler(async (req, res) => {
      const paging = paginationFromQuery(req.query);
      if (paging.error) throw paging.error;
      const { where, params } = buildInvoiceListFilters({ companyId: req.user.companyId, query: req.query });
      const count = await pool.query(
        `SELECT COUNT(*)::int AS n FROM invoices i JOIN customers c ON c.id = i.customer_id WHERE ${where}`,
        params,
      );
      const rows = await pool.query(
        `SELECT i.*, c.name AS customer_name
         FROM invoices i JOIN customers c ON c.id = i.customer_id
         WHERE ${where}
         ORDER BY i.created_at DESC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, paging.pageSize, paging.offset],
      );
      const items = rows.rows.map((row) => {
        const serialized = serializeInvoiceRow(row);
        return {
          ...serialized,
          overdue:
            serialized.balanceDue &&
            Number(serialized.balanceDue) > 0 &&
            serialized.dueDate &&
            new Date(serialized.dueDate) < new Date(new Date().toDateString()) &&
            ['unpaid', 'partial'].includes(serialized.status),
        };
      });
      res.json({
        ok: true,
        data: listResponse(items, count.rows[0].n, paging.page, paging.pageSize),
      });
    }),
  );

  router.post(
    '/invoices',
    guardManage,
    asyncHandler(async (req, res) => {
      const parsed = invoiceInputSchema.safeParse(req.body);
      if (!parsed.success) throw validationError(parsed.error);
      const invoice = await createInvoice(pool, req.user, parsed.data);
      res.status(201).json({ ok: true, data: invoice });
    }),
  );

  router.get(
    '/invoices/:id',
    asyncHandler(async (req, res) => {
      const invoice = await getInvoiceDetail(pool, req.user.companyId, req.params.id);
      res.json({ ok: true, data: invoice });
    }),
  );

  router.put(
    '/invoices/:id',
    guardManage,
    asyncHandler(async (req, res) => {
      const parsed = invoiceInputSchema.safeParse(req.body);
      if (!parsed.success) throw validationError(parsed.error);
      const invoice = await updateInvoice(pool, req.user, req.params.id, parsed.data);
      res.json({ ok: true, data: invoice });
    }),
  );

  router.post(
    '/invoices/:id/issue',
    guardManage,
    asyncHandler(async (req, res) => {
      res.json({ ok: true, data: await issueInvoice(pool, req.user, req.params.id) });
    }),
  );

  router.post(
    '/invoices/:id/decline',
    guardManage,
    asyncHandler(async (req, res) => {
      res.json({ ok: true, data: await declineInvoice(pool, req.user, req.params.id) });
    }),
  );

  router.post(
    '/invoices/:id/void',
    guardDelete,
    asyncHandler(async (req, res) => {
      const parsed = z.object({ reason: z.string().trim().max(300).optional() }).safeParse(req.body ?? {});
      if (!parsed.success) throw validationError(parsed.error);
      res.json({ ok: true, data: await voidInvoice(pool, req.user, req.params.id, parsed.data.reason) });
    }),
  );

  router.post(
    '/invoices/:id/clone',
    guardManage,
    asyncHandler(async (req, res) => {
      res.status(201).json({ ok: true, data: await cloneInvoice(pool, req.user, req.params.id) });
    }),
  );

  router.delete(
    '/invoices/:id',
    guardDelete,
    asyncHandler(async (req, res) => {
      res.json({ ok: true, data: await softDeleteInvoice(pool, req.user, req.params.id) });
    }),
  );

  router.post(
    '/invoices/:id/restore',
    guardDelete,
    asyncHandler(async (req, res) => {
      res.json({ ok: true, data: await restoreInvoice(pool, req.user, req.params.id) });
    }),
  );

  router.post(
    '/invoices/:id/write-off',
    guardPayments,
    asyncHandler(async (req, res) => {
      const parsed = z.object({ reason: z.string().trim().max(300).optional() }).safeParse(req.body ?? {});
      if (!parsed.success) throw validationError(parsed.error);
      res.json({ ok: true, data: await writeOffInvoice(pool, req.user, req.params.id, parsed.data.reason) });
    }),
  );

  router.get(
    '/invoices/:id/payments',
    asyncHandler(async (req, res) => {
      const detail = await getInvoiceDetail(pool, req.user.companyId, req.params.id);
      const rows = await pool.query(
        `SELECT p.*, c.name AS customer_name, a.amount AS allocated_amount
         FROM payment_allocations a
         JOIN payments p ON p.id = a.payment_id
         JOIN customers c ON c.id = p.customer_id
         WHERE a.invoice_id = $1 AND p.company_id = $2
         ORDER BY p.payment_date DESC, p.created_at DESC`,
        [detail.id, req.user.companyId],
      );
      res.json({
        ok: true,
        data: rows.rows.map((row) => ({ ...serializePayment(row), allocatedAmount: row.allocated_amount })),
      });
    }),
  );

  router.get(
    '/invoices/:id/pdf',
    asyncHandler(async (req, res) => {
      const detail = await getInvoiceDetail(pool, req.user.companyId, req.params.id);
      const settings = await loadPdfSettings(pool, req.user.companyId);
      const options = {
        template: req.query.template || detail.template || 'classic',
        size: req.query.size || settings.size || 'A4',
        orientation: req.query.orientation || settings.orientation || 'portrait',
        fontSize: Number(req.query.fontSize || settings.fontSize || 10),
        margin: Number(req.query.margin ?? settings.margin ?? 36),
        letterheadSpace: Number(req.query.letterheadSpace ?? settings.letterheadSpace ?? 0),
      };
      const pdf = await generateInvoicePdf(pool, { companyId: req.user.companyId, invoiceId: detail.id, options });
      const filename = `Invoice-${detail.invoiceNumber || 'draft'}.pdf`;
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `${req.query.download === '1' ? 'attachment' : 'inline'}; filename="${filename}"`,
      );
      res.send(pdf);
    }),
  );

  /* -------------------------------- quotations ------------------------------- */

  router.get(
    '/quotations',
    asyncHandler(async (req, res) => {
      const paging = paginationFromQuery(req.query);
      if (paging.error) throw paging.error;
      const params = [req.user.companyId];
      let where = 'q.company_id = $1 AND q.deleted_at IS ' + (req.query.deleted === 'true' ? 'NOT NULL' : 'NULL');
      if (req.query.status && req.query.status !== 'all') {
        params.push(String(req.query.status).split(',').filter(Boolean));
        where += ` AND q.status = ANY($${params.length}::text[])`;
      }
      if (req.query.customerId) {
        params.push(req.query.customerId);
        where += ` AND q.customer_id = $${params.length}`;
      }
      if (req.query.search) {
        params.push(`%${req.query.search}%`);
        where += ` AND (q.quotation_number ILIKE $${params.length} OR c.name ILIKE $${params.length})`;
      }
      const count = await pool.query(
        `SELECT COUNT(*)::int AS n FROM quotations q JOIN customers c ON c.id = q.customer_id WHERE ${where}`,
        params,
      );
      const rows = await pool.query(
        `SELECT q.*, c.name AS customer_name
         FROM quotations q JOIN customers c ON c.id = q.customer_id
         WHERE ${where} ORDER BY q.created_at DESC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, paging.pageSize, paging.offset],
      );
      const items = rows.rows.map((row) => {
        const d = row;
        return {
          id: d.id,
          quotationNumber: d.quotation_number,
          customerId: d.customer_id,
          customerName: d.customer_name,
          status: d.status,
          issueDate: d.issue_date instanceof Date ? d.issue_date.toISOString().slice(0, 10) : d.issue_date,
          validUntil: d.valid_until instanceof Date ? d.valid_until.toISOString().slice(0, 10) : d.valid_until,
          currencyCode: d.currency_code,
          grandTotal: d.grand_total,
          convertedInvoiceId: d.converted_invoice_id,
          deletedAt: d.deleted_at,
          createdAt: d.created_at,
        };
      });
      res.json({ ok: true, data: listResponse(items, count.rows[0].n, paging.page, paging.pageSize) });
    }),
  );

  router.post(
    '/quotations',
    guardQuotes,
    asyncHandler(async (req, res) => {
      const parsed = invoiceInputSchema.safeParse(req.body);
      if (!parsed.success) throw validationError(parsed.error);
      res.status(201).json({ ok: true, data: await createQuotation(pool, req.user, parsed.data) });
    }),
  );

  router.get(
    '/quotations/:id',
    asyncHandler(async (req, res) => {
      res.json({ ok: true, data: await getQuotationDetail(pool, req.user.companyId, req.params.id) });
    }),
  );

  router.put(
    '/quotations/:id',
    guardQuotes,
    asyncHandler(async (req, res) => {
      const parsed = invoiceInputSchema.safeParse(req.body);
      if (!parsed.success) throw validationError(parsed.error);
      res.json({ ok: true, data: await updateQuotation(pool, req.user, req.params.id, parsed.data) });
    }),
  );

  router.post(
    '/quotations/:id/decline',
    guardQuotes,
    asyncHandler(async (req, res) => {
      res.json({ ok: true, data: await setQuotationStatus(pool, req.user, req.params.id, 'declined') });
    }),
  );

  router.post(
    '/quotations/:id/cancel',
    guardQuotes,
    asyncHandler(async (req, res) => {
      res.json({ ok: true, data: await setQuotationStatus(pool, req.user, req.params.id, 'cancelled') });
    }),
  );

  router.post(
    '/quotations/:id/accept',
    guardQuotes,
    asyncHandler(async (req, res) => {
      res.json({ ok: true, data: await setQuotationStatus(pool, req.user, req.params.id, 'accepted') });
    }),
  );

  router.post(
    '/quotations/:id/clone',
    guardQuotes,
    asyncHandler(async (req, res) => {
      res.status(201).json({ ok: true, data: await cloneQuotation(pool, req.user, req.params.id) });
    }),
  );

  router.post(
    '/quotations/:id/convert',
    guardManage,
    asyncHandler(async (req, res) => {
      res.status(201).json({ ok: true, data: await convertQuotationToInvoice(pool, req.user, req.params.id) });
    }),
  );

  router.delete(
    '/quotations/:id',
    guardDelete,
    asyncHandler(async (req, res) => {
      res.json({ ok: true, data: await softDeleteQuotation(pool, req.user, req.params.id) });
    }),
  );

  router.post(
    '/quotations/:id/restore',
    guardDelete,
    asyncHandler(async (req, res) => {
      res.json({ ok: true, data: await restoreQuotation(pool, req.user, req.params.id) });
    }),
  );

  router.get(
    '/quotations/:id/pdf',
    asyncHandler(async (req, res) => {
      const quote = await getQuotationDetail(pool, req.user.companyId, req.params.id);
      const settings = await loadPdfSettings(pool, req.user.companyId);
      const pdf = await generateQuotationPdfCompat(pool, req.user.companyId, quote, settings, req.query);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="Quotation-${quote.quotationNumber || 'draft'}.pdf"`);
      res.send(pdf);
    }),
  );

  /* --------------------------------- payments -------------------------------- */

  router.get(
    '/payments',
    asyncHandler(async (req, res) => {
      const paging = paginationFromQuery(req.query);
      if (paging.error) throw paging.error;
      const params = [req.user.companyId];
      let where = 'p.company_id = $1';
      if (req.query.status && req.query.status !== 'all') {
        params.push(req.query.status);
        where += ` AND p.status = $${params.length}`;
      }
      if (req.query.customerId) {
        params.push(req.query.customerId);
        where += ` AND p.customer_id = $${params.length}`;
      }
      if (req.query.method) {
        params.push(req.query.method);
        where += ` AND p.method = $${params.length}`;
      }
      if (req.query.from) {
        params.push(req.query.from);
        where += ` AND p.payment_date >= $${params.length}`;
      }
      if (req.query.to) {
        params.push(req.query.to);
        where += ` AND p.payment_date <= $${params.length}`;
      }
      if (req.query.search) {
        params.push(`%${req.query.search}%`);
        where += ` AND (p.payment_number ILIKE $${params.length} OR c.name ILIKE $${params.length} OR p.reference ILIKE $${params.length})`;
      }
      const count = await pool.query(
        `SELECT COUNT(*)::int AS n FROM payments p JOIN customers c ON c.id = p.customer_id WHERE ${where}`,
        params,
      );
      const rows = await pool.query(
        `SELECT p.*, c.name AS customer_name
         FROM payments p JOIN customers c ON c.id = p.customer_id
         WHERE ${where} ORDER BY p.created_at DESC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, paging.pageSize, paging.offset],
      );
      res.json({
        ok: true,
        data: listResponse(rows.rows.map(serializePayment), count.rows[0].n, paging.page, paging.pageSize),
      });
    }),
  );

  const handleCreatePayment = asyncHandler(async (req, res) => {
    const parsed = paymentInputSchema.safeParse(req.body);
    if (!parsed.success) throw validationError(parsed.error);
    res.status(201).json({ ok: true, data: await createPayment(pool, req.user, parsed.data) });
  });
  router.post('/payments', guardPayments, handleCreatePayment);
  router.post('/payments/bulk-settle', guardPayments, handleCreatePayment);

  router.get(
    '/payments/:id',
    asyncHandler(async (req, res) => {
      res.json({ ok: true, data: await fetchPaymentById(pool, req.user.companyId, req.params.id) });
    }),
  );

  router.post(
    '/payments/:id/void',
    guardDelete,
    asyncHandler(async (req, res) => {
      const parsed = z.object({ reason: z.string().trim().max(300).optional() }).safeParse(req.body ?? {});
      if (!parsed.success) throw validationError(parsed.error);
      res.json({ ok: true, data: await voidPayment(pool, req.user, req.params.id, parsed.data.reason) });
    }),
  );

  router.get(
    '/payments/:id/receipt.pdf',
    asyncHandler(async (req, res) => {
      const payment = await fetchPaymentById(pool, req.user.companyId, req.params.id);
      const pdf = await generateReceiptPdf(pool, { companyId: req.user.companyId, payment });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="Receipt-${payment.paymentNumber}.pdf"`);
      res.send(pdf);
    }),
  );

  return router;
}

async function loadPdfSettings(pool, companyId) {
  const { rows } = await pool.query(
    "SELECT value FROM settings WHERE company_id = $1 AND user_id IS NULL AND key = 'pdf'",
    [companyId],
  );
  return rows[0]?.value ?? {};
}

async function generateQuotationPdfCompat(pool, companyId, quote, settings, query) {
  const { generateQuotationPdf } = await import('../pdf/quotationPdf.js');
  return generateQuotationPdf(pool, {
    companyId,
    quotation: quote,
    options: {
      template: query.template || quote.template || 'classic',
      size: query.size || settings.size || 'A4',
      orientation: query.orientation || settings.orientation || 'portrait',
      fontSize: Number(query.fontSize || settings.fontSize || 10),
      margin: Number(query.margin ?? settings.margin ?? 36),
      letterheadSpace: Number(query.letterheadSpace ?? settings.letterheadSpace ?? 0),
    },
  });
}
