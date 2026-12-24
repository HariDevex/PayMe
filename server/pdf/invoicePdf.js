import { fetchInvoiceById } from '../services/invoiceService.js';
import { renderSalesDocument } from './basePdf.js';

export async function generateInvoicePdf(pool, { companyId, invoiceId, options = {} }) {
  const invoice = await fetchInvoiceById(pool, companyId, invoiceId);
  const [companyResult, customerResult, paymentsResult] = await Promise.all([
    pool.query('SELECT * FROM companies WHERE id = $1', [companyId]),
    pool.query('SELECT * FROM customers WHERE id = $1 AND company_id = $2', [invoice.customerId, companyId]),
    pool.query(
      `SELECT p.*, a.amount AS allocated_amount
       FROM payment_allocations a JOIN payments p ON p.id = a.payment_id
       WHERE a.invoice_id = $1 AND p.status = 'completed'
       ORDER BY p.payment_date, p.created_at`,
      [invoiceId],
    ),
  ]);
  return renderSalesDocument({
    docType: 'invoice',
    company: companyResult.rows[0],
    customer: customerResult.rows[0],
    document: invoice,
    items: invoice.items,
    charges: invoice.charges,
    payments: paymentsResult.rows.map((row) => ({
      paymentNumber: row.payment_number,
      paymentDate: row.payment_date,
      method: row.method,
      amount: row.amount,
      allocatedAmount: row.allocated_amount,
    })),
    options,
  });
}
