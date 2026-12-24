import { renderSalesDocument } from './basePdf.js';

export async function generateQuotationPdf(pool, { companyId, quotation, options = {} }) {
  const [companyResult, customerResult] = await Promise.all([
    pool.query('SELECT * FROM companies WHERE id = $1', [companyId]),
    pool.query('SELECT * FROM customers WHERE id = $1 AND company_id = $2', [quotation.customerId, companyId]),
  ]);
  return renderSalesDocument({
    docType: 'quotation',
    company: companyResult.rows[0],
    customer: customerResult.rows[0],
    document: quotation,
    items: quotation.items,
    charges: quotation.charges,
    options,
  });
}
