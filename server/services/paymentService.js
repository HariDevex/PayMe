import { withTransaction } from '../db/pool.js';
import { badRequest, conflict, notFound, validationError } from '../http/errors.js';
import { nextDocumentNumber, recordAudit } from '../shared/docNumber.js';

const METHOD_TO_CASH = {
  cash: 'cash',
  upi: 'upi',
  card: 'card',
  bank_transfer: 'bank',
  cheque: 'cheque',
  other: 'other',
};

export function serializePayment(row) {
  return {
    id: row.id,
    companyId: row.company_id,
    paymentNumber: row.payment_number,
    customerId: row.customer_id,
    customerName: row.customer_name ?? null,
    paymentDate: row.payment_date instanceof Date ? row.payment_date.toISOString().slice(0, 10) : row.payment_date,
    method: row.method,
    reference: row.reference,
    amount: row.amount,
    currencyCode: row.currency_code,
    notes: row.notes,
    status: row.status,
    createdAt: row.created_at,
  };
}

export async function fetchPaymentById(client, companyId, paymentId) {
  const { rows } = await client.query(
    `SELECT p.*, c.name AS customer_name
     FROM payments p JOIN customers c ON c.id = p.customer_id
     WHERE p.id = $1 AND p.company_id = $2`,
    [paymentId, companyId],
  );
  const payment = rows[0];
  if (!payment) throw notFound('Payment not found');
  const allocations = await client.query(
    `SELECT a.*, i.invoice_number
     FROM payment_allocations a JOIN invoices i ON i.id = a.invoice_id
     WHERE a.payment_id = $1 ORDER BY a.created_at`,
    [paymentId],
  );
  return {
    ...serializePayment(payment),
    allocations: allocations.rows.map((row) => ({
      id: row.id,
      invoiceId: row.invoice_id,
      invoiceNumber: row.invoice_number,
      amount: row.amount,
    })),
  };
}

export async function createPayment(pool, user, input) {
  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw validationError({ issues: [{ path: ['amount'], message: 'Enter a payment amount greater than 0' }] });
  }
  const allocations = Array.isArray(input.allocations) ? input.allocations : [];

  return withTransaction(pool, async (client) => {
    const customer = await client.query(
      'SELECT * FROM customers WHERE id = $1 AND company_id = $2 AND deleted_at IS NULL',
      [input.customerId, user.companyId],
    );
    if (!customer.rows[0]) {
      throw validationError({ issues: [{ path: ['customerId'], message: 'Select a valid customer' }] });
    }
    const company = await client.query('SELECT * FROM companies WHERE id = $1', [user.companyId]);
    const paymentDate = input.paymentDate || new Date().toISOString().slice(0, 10);
    const currencyCode = input.currencyCode || company.rows[0].currency_code || 'INR';

    let allocationTotal = 0;
    for (const alloc of allocations) {
      const value = Number(alloc.amount);
      if (!Number.isFinite(value) || value <= 0) {
        throw validationError({ issues: [{ path: ['allocations'], message: 'Allocation amounts must be greater than 0' }] });
      }
      allocationTotal += value;
    }
    if (allocationTotal > amount + 0.0001) {
      throw badRequest('Allocated amount cannot exceed the payment amount', undefined, 'OVER_ALLOCATED');
    }

    const paymentNumber = await nextDocumentNumber(client, {
      companyId: user.companyId,
      docType: 'payment',
      prefix: company.rows[0].payment_prefix ?? 'PAY-',
      date: paymentDate,
    });

    const paymentResult = await client.query(
      `INSERT INTO payments (company_id, payment_number, customer_id, payment_date, method, reference, amount, currency_code, notes, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [user.companyId, paymentNumber, input.customerId, paymentDate, input.method, input.reference ?? null, amount.toFixed(2), currencyCode, input.notes ?? null, user.id],
    );
    const payment = paymentResult.rows[0];

    // Group allocations by invoice to support duplicate entries being merged.
    const byInvoice = new Map();
    for (const alloc of allocations) {
      byInvoice.set(alloc.invoiceId, (byInvoice.get(alloc.invoiceId) ?? 0) + Number(alloc.amount));
    }

    for (const [invoiceId, allocAmount] of byInvoice) {
      const invResult = await client.query(
        'SELECT * FROM invoices WHERE id = $1 AND company_id = $2 AND deleted_at IS NULL FOR UPDATE',
        [invoiceId, user.companyId],
      );
      const invoice = invResult.rows[0];
      if (!invoice) throw notFound('Invoice not found for allocation');
      if (invoice.customer_id !== input.customerId) {
        throw conflict('Allocated invoices must belong to the selected customer', 'CUSTOMER_MISMATCH');
      }
      if (['draft', 'void', 'cancelled', 'written_off'].includes(invoice.status)) {
        throw conflict(`Invoice ${invoice.invoice_number ?? ''} is ${invoice.status} and cannot receive payment`, 'INVALID_STATUS');
      }
      const balance = Number(invoice.balance_due);
      if (allocAmount > balance + 0.0001) {
        throw conflict(
          `Allocation exceeds balance due on invoice ${invoice.invoice_number}. Balance: ${balance.toFixed(2)}`,
          'OVER_ALLOCATED',
        );
      }
      const newPaid = Number(invoice.amount_paid) + allocAmount;
      const newBalance = Math.max(0, Number(invoice.grand_total) - Number(invoice.amount_written_off) - newPaid);
      const newStatus = newBalance <= 0.0001 ? 'paid' : newPaid > 0 ? 'partial' : 'unpaid';
      await client.query(
        `UPDATE invoices SET amount_paid = $2, balance_due = $3, status = $4, updated_at = now() WHERE id = $1`,
        [invoiceId, newPaid.toFixed(2), newBalance.toFixed(2), newStatus],
      );
      await client.query(
        'INSERT INTO payment_allocations (payment_id, invoice_id, amount) VALUES ($1, $2, $3)',
        [payment.id, invoiceId, allocAmount.toFixed(2)],
      );
    }

    await client.query(
      `INSERT INTO cash_transactions (company_id, txn_date, type, method, category, amount, reference_type, reference_id, description, created_by)
       VALUES ($1, $2, 'inflow', $3, 'payment', $4, 'payment', $5, $6, $7)`,
      [user.companyId, paymentDate, METHOD_TO_CASH[input.method] ?? 'other', amount.toFixed(2), payment.id, `Payment ${paymentNumber}`, user.id],
    );

    await recordAudit(client, {
      companyId: user.companyId,
      userId: user.id,
      action: 'payment.created',
      entityType: 'payment',
      entityId: payment.id,
      metadata: { paymentNumber, amount: amount.toFixed(2), allocations: byInvoice.size },
    });

    return fetchPaymentById(client, user.companyId, payment.id);
  });
}

export async function voidPayment(pool, user, paymentId, reason) {
  return withTransaction(pool, async (client) => {
    const { rows } = await client.query(
      'SELECT * FROM payments WHERE id = $1 AND company_id = $2 FOR UPDATE',
      [paymentId, user.companyId],
    );
    const payment = rows[0];
    if (!payment) throw notFound('Payment not found');
    if (payment.status === 'void') throw conflict('Payment is already void');

    const allocations = await client.query('SELECT * FROM payment_allocations WHERE payment_id = $1', [paymentId]);
    for (const alloc of allocations.rows) {
      const invResult = await client.query('SELECT * FROM invoices WHERE id = $1 FOR UPDATE', [alloc.invoice_id]);
      const invoice = invResult.rows[0];
      if (!invoice) continue;
      const newPaid = Math.max(0, Number(invoice.amount_paid) - Number(alloc.amount));
      const newBalance = Math.max(0, Number(invoice.grand_total) - Number(invoice.amount_written_off) - newPaid);
      let newStatus;
      if (invoice.status === 'written_off') newStatus = 'written_off';
      else if (newBalance <= 0.0001) newStatus = 'paid';
      else if (newPaid > 0) newStatus = 'partial';
      else newStatus = 'unpaid';
      await client.query(
        'UPDATE invoices SET amount_paid = $2, balance_due = $3, status = $4, updated_at = now() WHERE id = $1',
        [invoice.id, newPaid.toFixed(2), newBalance.toFixed(2), newStatus],
      );
    }

    await client.query("UPDATE payments SET status = 'void', updated_at = now() WHERE id = $1", [paymentId]);
    const company = await client.query('SELECT * FROM companies WHERE id = $1', [user.companyId]);
    await client.query(
      `INSERT INTO cash_transactions (company_id, txn_date, type, method, category, amount, reference_type, reference_id, description, created_by)
       VALUES ($1, CURRENT_DATE, 'outflow', $2, 'payment_reversal', $3, 'payment', $4, $5, $6)`,
      [
        user.companyId,
        METHOD_TO_CASH[payment.method] ?? 'other',
        payment.amount,
        payment.id,
        `Void payment ${payment.payment_number}${reason ? `: ${reason}` : ''}`,
        user.id,
      ],
    );
    void company;
    await recordAudit(client, {
      companyId: user.companyId,
      userId: user.id,
      action: 'payment.voided',
      entityType: 'payment',
      entityId: payment.id,
      metadata: { reason: reason ?? null },
    });
    return fetchPaymentById(client, user.companyId, paymentId);
  });
}
