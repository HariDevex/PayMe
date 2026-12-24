import { renderPaymentReceipt } from './basePdf.js';

export async function generateReceiptPdf(pool, { companyId, payment, options = {} }) {
  const [companyResult, customerResult] = await Promise.all([
    pool.query('SELECT * FROM companies WHERE id = $1', [companyId]),
    pool.query('SELECT * FROM customers WHERE id = $1 AND company_id = $2', [payment.customerId, companyId]),
  ]);
  return renderPaymentReceipt({
    company: companyResult.rows[0],
    customer: customerResult.rows[0],
    payment,
    allocations: payment.allocations ?? [],
    options,
  });
}
