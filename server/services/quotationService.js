import { withTransaction } from '../db/pool.js';
import { conflict, notFound, validationError } from '../http/errors.js';
import { nextDocumentNumber, recordAudit } from '../shared/docNumber.js';
import { createInvoiceTx, loadCompany, prepareDocumentInput } from './invoiceService.js';

function serializeQuotationRow(row) {
  return {
    id: row.id,
    companyId: row.company_id,
    quotationNumber: row.quotation_number,
    customerId: row.customer_id,
    customerName: row.customer_name ?? null,
    status: row.status,
    issueDate: row.issue_date instanceof Date ? row.issue_date.toISOString().slice(0, 10) : row.issue_date,
    validUntil: row.valid_until instanceof Date ? row.valid_until.toISOString().slice(0, 10) : row.valid_until,
    currencyCode: row.currency_code,
    exchangeRate: row.exchange_rate,
    placeOfSupply: row.place_of_supply,
    placeOfSupplyCode: row.place_of_supply_code,
    reverseCharge: row.reverse_charge,
    subtotal: row.subtotal,
    discountTotal: row.discount_total,
    invoiceDiscountType: row.invoice_discount_type,
    invoiceDiscountValue: row.invoice_discount_value,
    invoiceDiscountAmount: row.invoice_discount_amount,
    taxableTotal: row.taxable_total,
    cgstTotal: row.cgst_total,
    sgstTotal: row.sgst_total,
    igstTotal: row.igst_total,
    cessTotal: row.cess_total,
    taxTotal: row.tax_total,
    chargesBaseTotal: row.charges_base_total,
    chargesTaxTotal: row.charges_tax_total,
    chargesTotal: row.charges_total,
    roundOff: row.round_off,
    grandTotal: row.grand_total,
    notes: row.notes,
    terms: row.terms,
    template: row.template,
    convertedInvoiceId: row.converted_invoice_id,
    deletedAt: row.deleted_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function serializeQuotationItem(row) {
  return {
    id: row.id,
    productId: row.product_id,
    name: row.name,
    description: row.description,
    sku: row.sku,
    hsnSac: row.hsn_sac,
    unit: row.unit,
    quantity: row.quantity,
    rate: row.rate,
    discountType: row.discount_type,
    discountValue: row.discount_value,
    discountAmount: row.discount_amount,
    taxableValue: row.taxable_value,
    taxRate: row.tax_rate,
    taxAmount: row.tax_amount,
    cgstRate: row.cgst_rate,
    cgstAmount: row.cgst_amount,
    sgstRate: row.sgst_rate,
    sgstAmount: row.sgst_amount,
    igstRate: row.igst_rate,
    igstAmount: row.igst_amount,
    cessRate: row.cess_rate,
    cessAmount: row.cess_amount,
    lineTotal: row.line_total,
    sortOrder: row.sort_order,
  };
}

async function fetchQuotationById(client, companyId, quotationId) {
  const { rows } = await client.query(
    `SELECT q.*, c.name AS customer_name
     FROM quotations q JOIN customers c ON c.id = q.customer_id
     WHERE q.id = $1 AND q.company_id = $2`,
    [quotationId, companyId],
  );
  const row = rows[0];
  if (!row) throw notFound('Quotation not found');
  const items = await client.query('SELECT * FROM quotation_items WHERE quotation_id = $1 ORDER BY sort_order, id', [quotationId]);
  const charges = await client.query('SELECT * FROM quotation_charges WHERE quotation_id = $1 ORDER BY sort_order, id', [quotationId]);
  return {
    ...serializeQuotationRow(row),
    items: items.rows.map(serializeQuotationItem),
    charges: charges.rows.map((charge) => ({
      id: charge.id,
      name: charge.name,
      amount: charge.amount,
      taxRate: charge.tax_rate,
      taxAmount: charge.tax_amount,
      total: charge.total,
      sortOrder: charge.sort_order,
    })),
  };
}

export async function getQuotationDetail(pool, companyId, quotationId) {
  return fetchQuotationById(pool, companyId, quotationId);
}

async function insertQuotationItems(client, quotationId, items) {
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    await client.query(
      `INSERT INTO quotation_items (
        quotation_id, product_id, name, description, sku, hsn_sac, unit, quantity, rate,
        discount_type, discount_value, discount_amount, taxable_value, tax_rate, tax_amount,
        cgst_rate, cgst_amount, sgst_rate, sgst_amount, igst_rate, igst_amount, cess_rate, cess_amount,
        line_total, sort_order
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25)`,
      [
        quotationId, item.productId, item.name, item.description, item.sku, item.hsnSac, item.unit,
        item.quantity.toFixed(4), item.rate.toFixed(2), item.discountType, item.discountValue ?? 0,
        item.discountAmount.toFixed(2), item.taxableValue.toFixed(2), item.taxRate.toFixed(4), item.taxAmount.toFixed(2),
        item.cgstRate.toFixed(4), item.cgstAmount.toFixed(2), item.sgstRate.toFixed(4), item.sgstAmount.toFixed(2),
        item.igstRate.toFixed(4), item.igstAmount.toFixed(2), item.cessRate.toFixed(4), item.cessAmount.toFixed(2),
        item.lineTotal.toFixed(2), index,
      ],
    );
  }
}

async function insertQuotationCharges(client, quotationId, charges) {
  for (let index = 0; index < charges.length; index += 1) {
    const charge = charges[index];
    await client.query(
      `INSERT INTO quotation_charges (quotation_id, name, amount, tax_rate, tax_amount, total, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [quotationId, charge.name, charge.amount.toFixed(2), charge.taxRate.toFixed(4), charge.taxAmount.toFixed(2), charge.total.toFixed(2), index],
    );
  }
}

export async function createQuotation(pool, user, input) {
  return withTransaction(pool, async (client) => {
    const company = await loadCompany(client, user.companyId);
    const customer = await client.query(
      'SELECT * FROM customers WHERE id = $1 AND company_id = $2 AND deleted_at IS NULL',
      [input.customerId, user.companyId],
    );
    if (!customer.rows[0]) {
      throw validationError({ issues: [{ path: ['customerId'], message: 'Select a valid customer' }] });
    }
    if (!input.items || input.items.length === 0) {
      throw validationError({ issues: [{ path: ['items'], message: 'Add at least one line item' }] });
    }
    const { computed } = await prepareDocumentInput(client, { company, input });
    const totals = computed.totals;
    const issueDate = input.issueDate || new Date().toISOString().slice(0, 10);
    const quotationNumber = await nextDocumentNumber(client, {
      companyId: user.companyId,
      docType: 'quotation',
      prefix: company.quotation_prefix ?? 'QTN-',
      date: issueDate,
    });
    const status = ['draft', 'sent', 'accepted'].includes(input.status) ? input.status : 'draft';
    const { rows } = await client.query(
      `INSERT INTO quotations (
        company_id, quotation_number, customer_id, status, issue_date, valid_until, currency_code, exchange_rate,
        place_of_supply, place_of_supply_code, reverse_charge,
        subtotal, discount_total, invoice_discount_type, invoice_discount_value, invoice_discount_amount,
        taxable_total, cgst_total, sgst_total, igst_total, cess_total, tax_total,
        charges_base_total, charges_tax_total, charges_total, round_off, grand_total,
        notes, terms, template, created_by
      ) VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,
        $12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31
      ) RETURNING *`,
      [
        user.companyId, quotationNumber, input.customerId, status, issueDate, input.validUntil || null,
        input.currencyCode || company.currency_code || 'INR', input.exchangeRate || '1',
        input.placeOfSupply || customer.rows[0].billing_state || null,
        input.placeOfSupplyCode || customer.rows[0].billing_state_code || company.state_code || null,
        Boolean(input.reverseCharge),
        totals.subtotal.toFixed(2), totals.discountTotal.toFixed(2), totals.invoiceDiscountType, totals.invoiceDiscountValue.toFixed(4), totals.invoiceDiscountAmount.toFixed(2),
        totals.taxableTotal.toFixed(2), totals.cgstTotal.toFixed(2), totals.sgstTotal.toFixed(2), totals.igstTotal.toFixed(2), totals.cessTotal.toFixed(2), totals.taxTotal.toFixed(2),
        totals.chargesBaseTotal.toFixed(2), totals.chargesTaxTotal.toFixed(2), totals.chargesTotal.toFixed(2), totals.roundOff.toFixed(2), totals.grandTotal.toFixed(2),
        input.notes ?? null, input.terms ?? null, input.template || 'classic', user.id,
      ],
    );
    const quotation = rows[0];
    await insertQuotationItems(client, quotation.id, computed.items);
    await insertQuotationCharges(client, quotation.id, computed.charges);
    await recordAudit(client, {
      companyId: user.companyId,
      userId: user.id,
      action: 'quotation.created',
      entityType: 'quotation',
      entityId: quotation.id,
      metadata: { quotationNumber },
    });
    return fetchQuotationById(client, user.companyId, quotation.id);
  });
}

export async function updateQuotation(pool, user, quotationId, input) {
  return withTransaction(pool, async (client) => {
    const existingResult = await client.query(
      'SELECT * FROM quotations WHERE id = $1 AND company_id = $2 AND deleted_at IS NULL FOR UPDATE',
      [quotationId, user.companyId],
    );
    const existing = existingResult.rows[0];
    if (!existing) throw notFound('Quotation not found');
    if (!['draft', 'sent'].includes(existing.status)) {
      throw conflict('Only draft or sent quotations can be edited', 'QUOTATION_LOCKED');
    }
    const company = await loadCompany(client, user.companyId);
    const mergedInput = {
      ...input,
      customerId: input.customerId ?? existing.customer_id,
      issueDate: input.issueDate ?? existing.issue_date,
      validUntil: input.validUntil !== undefined ? input.validUntil : existing.valid_until,
    };
    if (!input.items || input.items.length === 0) {
      throw validationError({ issues: [{ path: ['items'], message: 'Add at least one line item' }] });
    }
    const { computed } = await prepareDocumentInput(client, { company, input: mergedInput });
    const totals = computed.totals;
    const status = ['draft', 'sent', 'accepted'].includes(input.status) ? input.status : existing.status;
    await client.query('DELETE FROM quotation_items WHERE quotation_id = $1', [quotationId]);
    await client.query('DELETE FROM quotation_charges WHERE quotation_id = $1', [quotationId]);
    await insertQuotationItems(client, quotationId, computed.items);
    await insertQuotationCharges(client, quotationId, computed.charges);
    await client.query(
      `UPDATE quotations SET
        customer_id=$2, status=$3, issue_date=$4, valid_until=$5, currency_code=$6, exchange_rate=$7,
        place_of_supply=$8, place_of_supply_code=$9, reverse_charge=$10,
        subtotal=$11, discount_total=$12, invoice_discount_type=$13, invoice_discount_value=$14, invoice_discount_amount=$15,
        taxable_total=$16, cgst_total=$17, sgst_total=$18, igst_total=$19, cess_total=$20, tax_total=$21,
        charges_base_total=$22, charges_tax_total=$23, charges_total=$24, round_off=$25, grand_total=$26,
        notes=$27, terms=$28, template=$29, updated_at=now()
       WHERE id=$1`,
      [
        quotationId, mergedInput.customerId, status, mergedInput.issueDate, mergedInput.validUntil || null,
        input.currencyCode || existing.currency_code, input.exchangeRate || existing.exchange_rate,
        input.placeOfSupply ?? existing.place_of_supply, input.placeOfSupplyCode ?? existing.place_of_supply_code,
        input.reverseCharge ?? existing.reverse_charge,
        totals.subtotal.toFixed(2), totals.discountTotal.toFixed(2), totals.invoiceDiscountType, totals.invoiceDiscountValue.toFixed(4), totals.invoiceDiscountAmount.toFixed(2),
        totals.taxableTotal.toFixed(2), totals.cgstTotal.toFixed(2), totals.sgstTotal.toFixed(2), totals.igstTotal.toFixed(2), totals.cessTotal.toFixed(2), totals.taxTotal.toFixed(2),
        totals.chargesBaseTotal.toFixed(2), totals.chargesTaxTotal.toFixed(2), totals.chargesTotal.toFixed(2), totals.roundOff.toFixed(2), totals.grandTotal.toFixed(2),
        input.notes ?? existing.notes, input.terms ?? existing.terms, input.template || existing.template,
      ],
    );
    await recordAudit(client, { companyId: user.companyId, userId: user.id, action: 'quotation.updated', entityType: 'quotation', entityId: quotationId });
    return fetchQuotationById(client, user.companyId, quotationId);
  });
}

export async function setQuotationStatus(pool, user, quotationId, status) {
  return withTransaction(pool, async (client) => {
    const { rows } = await client.query(
      'SELECT * FROM quotations WHERE id = $1 AND company_id = $2 AND deleted_at IS NULL FOR UPDATE',
      [quotationId, user.companyId],
    );
    const quotation = rows[0];
    if (!quotation) throw notFound('Quotation not found');
    if (quotation.status === 'converted') throw conflict('Converted quotations cannot be changed', 'QUOTATION_CONVERTED');
    if (['cancelled', 'declined'].includes(quotation.status)) throw conflict('Quotation is already closed', 'INVALID_STATUS');
    if (status === 'declined' && !['draft', 'sent'].includes(quotation.status)) throw conflict('Only draft or sent quotations can be declined', 'INVALID_STATUS');
    await client.query('UPDATE quotations SET status = $2, updated_at = now() WHERE id = $1', [quotationId, status]);
    await recordAudit(client, { companyId: user.companyId, userId: user.id, action: `quotation.${status}`, entityType: 'quotation', entityId: quotationId });
    return fetchQuotationById(client, user.companyId, quotationId);
  });
}

export async function cloneQuotation(pool, user, quotationId) {
  const source = await getQuotationDetail(pool, user.companyId, quotationId);
  return createQuotation(pool, user, {
    customerId: source.customerId,
    issueDate: new Date().toISOString().slice(0, 10),
    validUntil: source.validUntil,
    currencyCode: source.currencyCode,
    exchangeRate: source.exchangeRate,
    placeOfSupply: source.placeOfSupply,
    placeOfSupplyCode: source.placeOfSupplyCode,
    reverseCharge: source.reverseCharge,
    notes: source.notes,
    terms: source.terms,
    template: source.template,
    roundOff: Number(source.roundOff) !== 0,
    invoiceDiscount: source.invoiceDiscountType ? { type: source.invoiceDiscountType, value: source.invoiceDiscountValue } : null,
    items: source.items.map((item) => ({
      productId: item.productId,
      name: item.name,
      description: item.description,
      sku: item.sku,
      hsnSac: item.hsnSac,
      unit: item.unit,
      quantity: item.quantity,
      rate: item.rate,
      discountType: item.discountType,
      discountValue: item.discountValue,
      taxRate: item.taxRate,
    })),
    charges: source.charges.map((charge) => ({ name: charge.name, amount: charge.amount, taxRate: charge.taxRate })),
  });
}

export async function convertQuotationToInvoice(pool, user, quotationId) {
  return withTransaction(pool, async (client) => {
    const { rows } = await client.query(
      'SELECT * FROM quotations WHERE id = $1 AND company_id = $2 AND deleted_at IS NULL FOR UPDATE',
      [quotationId, user.companyId],
    );
    const quotation = rows[0];
    if (!quotation) throw notFound('Quotation not found');
    if (quotation.status === 'converted') throw conflict('This quotation has already been converted', 'ALREADY_CONVERTED');
    if (['cancelled', 'declined', 'expired'].includes(quotation.status)) {
      throw conflict(`A ${quotation.status} quotation cannot be converted`, 'INVALID_STATUS');
    }
    const items = (await client.query('SELECT * FROM quotation_items WHERE quotation_id = $1 ORDER BY sort_order, id', [quotationId])).rows;
    const charges = (await client.query('SELECT * FROM quotation_charges WHERE quotation_id = $1 ORDER BY sort_order, id', [quotationId])).rows;
    const invoice = await createInvoiceTx(client, user, {
      customerId: quotation.customer_id,
      issueDate: new Date().toISOString().slice(0, 10),
      dueDate: null,
      currencyCode: quotation.currency_code,
      exchangeRate: quotation.exchange_rate,
      placeOfSupply: quotation.place_of_supply,
      placeOfSupplyCode: quotation.place_of_supply_code,
      reverseCharge: quotation.reverse_charge,
      notes: quotation.notes,
      terms: quotation.terms,
      template: quotation.template,
      roundOff: Number(quotation.round_off) !== 0,
      invoiceDiscount: quotation.invoice_discount_type
        ? { type: quotation.invoice_discount_type, value: quotation.invoice_discount_value }
        : null,
      sourceQuotationId: quotation.id,
      status: 'issued',
      items: items.map((item) => ({
        productId: item.product_id,
        name: item.name,
        description: item.description,
        sku: item.sku,
        hsnSac: item.hsn_sac,
        unit: item.unit,
        quantity: item.quantity,
        rate: item.rate,
        discountType: item.discount_type,
        discountValue: item.discount_value,
        taxRate: item.tax_rate,
      })),
      charges: charges.map((charge) => ({ name: charge.name, amount: charge.amount, taxRate: charge.tax_rate })),
    });
    await client.query(
      "UPDATE quotations SET status = 'converted', converted_invoice_id = $2, updated_at = now() WHERE id = $1",
      [quotationId, invoice.id],
    );
    await recordAudit(client, {
      companyId: user.companyId,
      userId: user.id,
      action: 'quotation.converted',
      entityType: 'quotation',
      entityId: quotationId,
      metadata: { invoiceId: invoice.id, invoiceNumber: invoice.invoiceNumber },
    });
    return { quotation: await fetchQuotationById(client, user.companyId, quotationId), invoice };
  });
}

export async function softDeleteQuotation(pool, user, quotationId) {
  return withTransaction(pool, async (client) => {
    const { rows } = await client.query(
      'SELECT * FROM quotations WHERE id = $1 AND company_id = $2 AND deleted_at IS NULL FOR UPDATE',
      [quotationId, user.companyId],
    );
    const quotation = rows[0];
    if (!quotation) throw notFound('Quotation not found');
    if (!['draft', 'declined', 'cancelled'].includes(quotation.status)) {
      throw conflict('Only draft, declined or cancelled quotations can be moved to trash', 'QUOTATION_LOCKED');
    }
    await client.query('UPDATE quotations SET deleted_at = now(), updated_at = now() WHERE id = $1', [quotationId]);
    await recordAudit(client, { companyId: user.companyId, userId: user.id, action: 'quotation.trashed', entityType: 'quotation', entityId: quotationId });
    return { deleted: true };
  });
}

export async function restoreQuotation(pool, user, quotationId) {
  return withTransaction(pool, async (client) => {
    const { rows } = await client.query(
      'UPDATE quotations SET deleted_at = NULL, updated_at = now() WHERE id = $1 AND company_id = $2 AND deleted_at IS NOT NULL RETURNING id',
      [quotationId, user.companyId],
    );
    if (!rows[0]) throw notFound('Quotation not found in trash');
    await recordAudit(client, { companyId: user.companyId, userId: user.id, action: 'quotation.restored', entityType: 'quotation', entityId: quotationId });
    return fetchQuotationById(client, user.companyId, quotationId);
  });
}
