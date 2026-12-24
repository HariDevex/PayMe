import { withTransaction } from '../db/pool.js';
import { conflict, notFound, validationError } from '../http/errors.js';
import { computeDocument } from '../shared/money.js';
import { nextDocumentNumber, recordAudit } from '../shared/docNumber.js';

/* ------------------------------- inputs/schema ------------------------------ */

export const documentItemShape = {
  productId: null,
  name: '',
  description: null,
  sku: null,
  hsnSac: null,
  unit: null,
  quantity: '1',
  rate: '0',
  discountType: null,
  discountValue: '0',
  discountAmount: '0',
  taxableValue: '0',
  taxRate: '0',
  cgstRate: '0',
  cgstAmount: '0',
  sgstRate: '0',
  sgstAmount: '0',
  igstRate: '0',
  igstAmount: '0',
  cessRate: '0',
  cessAmount: '0',
  taxAmount: '0',
  lineTotal: '0',
  sortOrder: 0,
};

export function serializeMoneyRow(row) {
  return row;
}

export function serializeInvoiceRow(row) {
  return {
    id: row.id,
    companyId: row.company_id,
    invoiceNumber: row.invoice_number,
    customerId: row.customer_id,
    customerName: row.customer_name ?? null,
    status: row.status,
    issueDate: row.issue_date instanceof Date ? row.issue_date.toISOString().slice(0, 10) : row.issue_date,
    dueDate: row.due_date instanceof Date ? row.due_date.toISOString().slice(0, 10) : row.due_date,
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
    amountPaid: row.amount_paid,
    amountWrittenOff: row.amount_written_off,
    balanceDue: row.balance_due,
    notes: row.notes,
    terms: row.terms,
    template: row.template,
    sourceQuotationId: row.source_quotation_id,
    originalInvoiceId: row.original_invoice_id,
    voidReason: row.void_reason,
    deletedAt: row.deleted_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function serializeInvoiceItem(row) {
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

export function serializeCharge(row) {
  return {
    id: row.id,
    name: row.name,
    amount: row.amount,
    taxRate: row.tax_rate,
    taxAmount: row.tax_amount,
    total: row.total,
    sortOrder: row.sort_order,
  };
}

/* --------------------------------- helpers --------------------------------- */

export async function loadCompany(client, companyId) {
  const { rows } = await client.query('SELECT * FROM companies WHERE id = $1', [companyId]);
  if (!rows[0]) throw notFound('Company not found');
  return rows[0];
}

export function resolveTaxMode(company, placeOfSupplyCode) {
  if (company.country && company.country.toLowerCase() !== 'india') return 'none';
  if (company.state_code && placeOfSupplyCode && String(company.state_code) !== String(placeOfSupplyCode)) {
    return 'inter';
  }
  return 'intra';
}

/**
 * Resolves tax rates & snapshot fields for each input line, pulling product defaults
 * where the client did not supply an explicit rate.
 */
export async function prepareDocumentInput(client, { company, input }) {
  const taxMode = resolveTaxMode(company, input.placeOfSupplyCode ?? company.state_code);
  const productIds = [...new Set((input.items ?? []).map((item) => item.productId).filter(Boolean))];
  let productsById = new Map();
  if (productIds.length > 0) {
    const { rows } = await client.query(
      `SELECT p.*, t.cgst_rate, t.sgst_rate, t.igst_rate, t.cess_rate, t.rate AS tax_rate,
              u.name AS unit_name, u.short_name AS unit_short
       FROM products p
       LEFT JOIN tax_configurations t ON t.id = p.tax_config_id
       LEFT JOIN units u ON u.id = p.unit_id
       WHERE p.company_id = $1 AND p.id = ANY($2::uuid[])`,
      [company.id, productIds],
    );
    productsById = new Map(rows.map((row) => [row.id, row]));
  }

  const items = (input.items ?? []).map((item) => {
    const product = item.productId ? productsById.get(item.productId) : null;
    if (item.productId && !product) {
      throw validationError({ issues: [{ path: ['items'], message: 'Selected product was not found' }] });
    }
    const base = {
      productId: item.productId ?? null,
      name: (item.name || product?.name || '').trim(),
      description: item.description ?? product?.description ?? null,
      sku: item.sku ?? product?.sku ?? null,
      hsnSac: item.hsnSac ?? product?.hsn_sac ?? null,
      unit: item.unit ?? product?.unit_short ?? product?.unit_name ?? null,
      quantity: String(item.quantity ?? '1'),
      rate: String(item.rate ?? product?.selling_price ?? '0'),
      discountType: item.discountType ?? null,
      discountValue: String(item.discountValue ?? '0'),
    };
    if (!base.name) {
      throw validationError({ issues: [{ path: ['items'], message: 'Every line needs a description or product' }] });
    }
    // Explicit tax rate from the request always wins.
    if (item.taxRate !== undefined && item.taxRate !== null && item.taxRate !== '') {
      return {
        ...base,
        taxRate: String(item.taxRate),
        taxRates: {
          cgst: taxMode === 'intra' ? Number(item.taxRate) / 2 : 0,
          sgst: taxMode === 'intra' ? Number(item.taxRate) / 2 : 0,
          igst: taxMode === 'inter' ? Number(item.taxRate) : 0,
          cess: 0,
        },
        _taxRateMode: true,
      };
    }
    if (product && product.cgst_rate !== null && product.cgst_rate !== undefined) {
      return {
        ...base,
        taxRates: {
          cgst: taxMode === 'intra' ? product.cgst_rate : 0,
          sgst: taxMode === 'intra' ? product.sgst_rate : 0,
          igst: taxMode === 'inter' ? product.igst_rate : 0,
          cess: product.cess_rate ?? 0,
        },
        taxRate: taxMode === 'inter' ? product.igst_rate : product.cgst_rate + product.sgst_rate,
      };
    }
    return { ...base, taxRate: String(item.taxRate ?? 0) };
  });

  // Remove helper flag before compute resolves explicit splits in inter/none mode.
  const normalizedItems = items.map((item) => {
    if (!item._taxRateMode) return item;
    const rate = Number(item.taxRate);
    return {
      ...item,
      taxRates:
        taxMode === 'inter'
          ? { cgst: 0, sgst: 0, igst: rate, cess: 0 }
          : taxMode === 'none'
            ? { cgst: 0, sgst: 0, igst: 0, cess: 0 }
            : { cgst: rate / 2, sgst: rate / 2, igst: 0, cess: 0 },
    };
  });

  const computed = computeDocument({
    items: normalizedItems,
    charges: (input.charges ?? []).map((charge) => ({
      name: charge.name || 'Charge',
      amount: String(charge.amount ?? 0),
      taxRate: String(charge.taxRate ?? 0),
    })),
    invoiceDiscount: input.invoiceDiscount
      ? { type: input.invoiceDiscount.type, value: String(input.invoiceDiscount.value ?? 0) }
      : null,
    roundOff: Boolean(input.roundOff),
    currencyDecimals: 2,
    taxMode,
  });

  return { taxMode, computed };
}

/* ------------------------------ stock handling ----------------------------- */

export async function applyStockOut(client, { companyId, userId, invoiceId, items }) {
  const aggregated = new Map();
  for (const item of items) {
    if (!item.productId) continue;
    aggregated.set(item.productId, (aggregated.get(item.productId) ?? 0) + Number(item.quantity));
  }
  for (const [productId, totalQty] of aggregated) {
    const { rows } = await client.query(
      'SELECT * FROM products WHERE id = $1 AND company_id = $2 FOR UPDATE',
      [productId, companyId],
    );
    const product = rows[0];
    if (!product) continue;
    if (!product.stock_tracked) continue;
    const current = Number(product.stock_qty);
    if (current < totalQty) {
      throw conflict(
        `Insufficient stock for ${product.name}. Available: ${current}, required: ${totalQty}.`,
        'INSUFFICIENT_STOCK',
      );
    }
    const next = current - totalQty;
    await client.query('UPDATE products SET stock_qty = $1, updated_at = now() WHERE id = $2', [
      String(next),
      productId,
    ]);
    await client.query(
      `INSERT INTO inventory_movements (company_id, product_id, direction, quantity, balance_after, reference_type, reference_id, reason, created_by)
       VALUES ($1, $2, 'out', $3, $4, 'invoice', $5, 'Invoice stock issue', $6)`,
      [companyId, productId, String(totalQty), String(next), invoiceId, userId],
    );
  }
}

export async function reverseStockOut(client, { companyId, userId, invoiceId, items, reason = 'Invoice stock reversal' }) {
  const aggregated = new Map();
  for (const item of items) {
    if (!item.productId) continue;
    aggregated.set(item.productId, (aggregated.get(item.productId) ?? 0) + Number(item.quantity));
  }
  for (const [productId, totalQty] of aggregated) {
    const { rows } = await client.query(
      'SELECT * FROM products WHERE id = $1 AND company_id = $2 FOR UPDATE',
      [productId, companyId],
    );
    const product = rows[0];
    if (!product || !product.stock_tracked) continue;
    const next = Number(product.stock_qty) + totalQty;
    await client.query('UPDATE products SET stock_qty = $1, updated_at = now() WHERE id = $2', [
      String(next),
      productId,
    ]);
    await client.query(
      `INSERT INTO inventory_movements (company_id, product_id, direction, quantity, balance_after, reference_type, reference_id, reason, created_by)
       VALUES ($1, $2, 'in', $3, $4, 'invoice_void', $5, $6, $7)`,
      [companyId, productId, String(totalQty), String(next), invoiceId, reason, userId],
    );
  }
}

/* ------------------------------ persistence -------------------------------- */

async function insertInvoiceItems(client, invoiceId, computedItems) {
  for (let index = 0; index < computedItems.length; index += 1) {
    const item = computedItems[index];
    await client.query(
      `INSERT INTO invoice_items (
        invoice_id, product_id, name, description, sku, hsn_sac, unit, quantity, rate,
        discount_type, discount_value, discount_amount, taxable_value, tax_rate, tax_amount,
        cgst_rate, cgst_amount, sgst_rate, sgst_amount, igst_rate, igst_amount, cess_rate, cess_amount,
        line_total, sort_order
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25)`,
      [
        invoiceId, item.productId, item.name, item.description, item.sku, item.hsnSac, item.unit,
        item.quantity.toFixed(4), item.rate.toFixed(2), item.discountType, item.discountValue ?? 0,
        item.discountAmount.toFixed(2), item.taxableValue.toFixed(2), item.taxRate.toFixed(4),
        item.taxAmount.toFixed(2), item.cgstRate.toFixed(4), item.cgstAmount.toFixed(2),
        item.sgstRate.toFixed(4), item.sgstAmount.toFixed(2), item.igstRate.toFixed(4),
        item.igstAmount.toFixed(2), item.cessRate.toFixed(4), item.cessAmount.toFixed(2),
        item.lineTotal.toFixed(2), index,
      ],
    );
  }
}

async function insertInvoiceCharges(client, invoiceId, computedCharges) {
  for (let index = 0; index < computedCharges.length; index += 1) {
    const charge = computedCharges[index];
    await client.query(
      `INSERT INTO invoice_charges (invoice_id, name, amount, tax_rate, tax_amount, total, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [invoiceId, charge.name, charge.amount.toFixed(2), charge.taxRate.toFixed(4), charge.taxAmount.toFixed(2), charge.total.toFixed(2), index],
    );
  }
}

export async function fetchInvoiceById(client, companyId, invoiceId) {
  const { rows } = await client.query(
    `SELECT i.*, c.name AS customer_name
     FROM invoices i JOIN customers c ON c.id = i.customer_id
     WHERE i.id = $1 AND i.company_id = $2`,
    [invoiceId, companyId],
  );
  const row = rows[0];
  if (!row) throw notFound('Invoice not found');
  const items = await client.query('SELECT * FROM invoice_items WHERE invoice_id = $1 ORDER BY sort_order, id', [invoiceId]);
  const charges = await client.query('SELECT * FROM invoice_charges WHERE invoice_id = $1 ORDER BY sort_order, id', [invoiceId]);
  return {
    ...serializeInvoiceRow(row),
    items: items.rows.map(serializeInvoiceItem),
    charges: charges.rows.map(serializeCharge),
  };
}

export async function getInvoiceDetail(pool, companyId, invoiceId) {
  return fetchInvoiceById(pool, companyId, invoiceId);
}

function issueStatusFor(grandTotal) {
  return Number(grandTotal) > 0 ? 'unpaid' : 'paid';
}

export async function createInvoice(pool, user, input) {
  return withTransaction(pool, async (client) => createInvoiceTx(client, user, input));
}

export async function createInvoiceTx(client, user, input) {
  const status = input.status === 'issued' ? 'issued' : 'draft';
  {
    const company = await loadCompany(client, user.companyId);
    const customerResult = await client.query(
      'SELECT * FROM customers WHERE id = $1 AND company_id = $2 AND deleted_at IS NULL',
      [input.customerId, user.companyId],
    );
    if (!customerResult.rows[0]) {
      throw validationError({ issues: [{ path: ['customerId'], message: 'Select a valid customer' }] });
    }
    if (!input.items || input.items.length === 0) {
      throw validationError({ issues: [{ path: ['items'], message: 'Add at least one line item' }] });
    }

    const { computed } = await prepareDocumentInput(client, { company, input });
    const totals = computed.totals;
    const issueDate = input.issueDate || new Date().toISOString().slice(0, 10);
    const invoiceNumber = await nextDocumentNumber(client, {
      companyId: user.companyId,
      docType: 'invoice',
      prefix: company.invoice_prefix ?? 'INV-',
      date: issueDate,
    });
    const finalStatus = status === 'issued' ? issueStatusFor(totals.grandTotal) : 'draft';
    const balanceDue = status === 'issued' ? totals.grandTotal : 0;

    const { rows } = await client.query(
      `INSERT INTO invoices (
        company_id, invoice_number, customer_id, status, issue_date, due_date, currency_code, exchange_rate,
        place_of_supply, place_of_supply_code, reverse_charge,
        subtotal, discount_total, invoice_discount_type, invoice_discount_value, invoice_discount_amount,
        taxable_total, cgst_total, sgst_total, igst_total, cess_total, tax_total,
        charges_base_total, charges_tax_total, charges_total, round_off, grand_total,
        amount_paid, amount_written_off, balance_due, notes, terms, template,
        source_quotation_id, created_by
      ) VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,
        $12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35
      ) RETURNING *`,
      [
        user.companyId, invoiceNumber, input.customerId, finalStatus, issueDate, input.dueDate || null,
        input.currencyCode || company.currency_code || 'INR', input.exchangeRate || '1',
        input.placeOfSupply || customerResult.rows[0].billing_state || null,
        input.placeOfSupplyCode || customerResult.rows[0].billing_state_code || company.state_code || null,
        Boolean(input.reverseCharge),
        totals.subtotal.toFixed(2), totals.discountTotal.toFixed(2), totals.invoiceDiscountType, totals.invoiceDiscountValue.toFixed(4), totals.invoiceDiscountAmount.toFixed(2),
        totals.taxableTotal.toFixed(2), totals.cgstTotal.toFixed(2), totals.sgstTotal.toFixed(2), totals.igstTotal.toFixed(2), totals.cessTotal.toFixed(2), totals.taxTotal.toFixed(2),
        totals.chargesBaseTotal.toFixed(2), totals.chargesTaxTotal.toFixed(2), totals.chargesTotal.toFixed(2), totals.roundOff.toFixed(2), totals.grandTotal.toFixed(2),
        '0', '0', balanceDue.toFixed(2), input.notes ?? null, input.terms ?? null, input.template || 'classic',
        input.sourceQuotationId ?? null, user.id,
      ],
    );
    const invoice = rows[0];
    await insertInvoiceItems(client, invoice.id, computed.items);
    await insertInvoiceCharges(client, invoice.id, computed.charges);

    if (status === 'issued') {
      await applyStockOut(client, {
        companyId: user.companyId,
        userId: user.id,
        invoiceId: invoice.id,
        items: computed.items,
      });
    }
    await recordAudit(client, {
      companyId: user.companyId,
      userId: user.id,
      action: status === 'issued' ? 'invoice.issued' : 'invoice.draft_created',
      entityType: 'invoice',
      entityId: invoice.id,
      metadata: { invoiceNumber, grandTotal: totals.grandTotal.toFixed(2) },
    });
    return fetchInvoiceById(client, user.companyId, invoice.id);
  }
}

export async function updateInvoice(pool, user, invoiceId, input) {
  return withTransaction(pool, async (client) => {
    const existingResult = await client.query(
      'SELECT * FROM invoices WHERE id = $1 AND company_id = $2 AND deleted_at IS NULL FOR UPDATE',
      [invoiceId, user.companyId],
    );
    const existing = existingResult.rows[0];
    if (!existing) throw notFound('Invoice not found');
    if (existing.status !== 'draft' && existing.status !== 'declined') {
      throw conflict('Only draft or declined invoices can be edited. Void the invoice to issue a corrected one.', 'INVOICE_LOCKED');
    }
    const company = await loadCompany(client, user.companyId);
    if (input.customerId && input.customerId !== existing.customer_id) {
      const customer = await client.query(
        'SELECT 1 FROM customers WHERE id = $1 AND company_id = $2 AND deleted_at IS NULL',
        [input.customerId, user.companyId],
      );
      if (!customer.rowCount) throw validationError({ issues: [{ path: ['customerId'], message: 'Select a valid customer' }] });
    }
    const mergedInput = {
      ...input,
      customerId: input.customerId ?? existing.customer_id,
      issueDate: input.issueDate ?? existing.issue_date,
      dueDate: input.dueDate !== undefined ? input.dueDate : existing.due_date,
    };
    const { computed } = await prepareDocumentInput(client, { company, input: mergedInput });
    const totals = computed.totals;
    const nextStatusInput = input.status === 'issued' ? 'issued' : 'draft';
    const finalStatus = nextStatusInput === 'issued' ? issueStatusFor(totals.grandTotal) : existing.status === 'declined' && nextStatusInput !== 'issued' ? 'declined' : 'draft';

    if (nextStatusInput === 'issued') {
      await applyStockOut(client, {
        companyId: user.companyId,
        userId: user.id,
        invoiceId,
        items: computed.items,
      });
    }
    await client.query('DELETE FROM invoice_items WHERE invoice_id = $1', [invoiceId]);
    await client.query('DELETE FROM invoice_charges WHERE invoice_id = $1', [invoiceId]);
    await insertInvoiceItems(client, invoiceId, computed.items);
    await insertInvoiceCharges(client, invoiceId, computed.charges);

    await client.query(
      `UPDATE invoices SET
        customer_id=$2, status=$3, issue_date=$4, due_date=$5, currency_code=$6, exchange_rate=$7,
        place_of_supply=$8, place_of_supply_code=$9, reverse_charge=$10,
        subtotal=$11, discount_total=$12, invoice_discount_type=$13, invoice_discount_value=$14, invoice_discount_amount=$15,
        taxable_total=$16, cgst_total=$17, sgst_total=$18, igst_total=$19, cess_total=$20, tax_total=$21,
        charges_base_total=$22, charges_tax_total=$23, charges_total=$24, round_off=$25, grand_total=$26,
        balance_due=$27, notes=$28, terms=$29, template=$30, updated_at=now()
       WHERE id=$1`,
      [
        invoiceId, mergedInput.customerId, finalStatus, mergedInput.issueDate, mergedInput.dueDate || null,
        input.currencyCode || existing.currency_code, input.exchangeRate || existing.exchange_rate,
        input.placeOfSupply ?? existing.place_of_supply, input.placeOfSupplyCode ?? existing.place_of_supply_code,
        input.reverseCharge ?? existing.reverse_charge,
        totals.subtotal.toFixed(2), totals.discountTotal.toFixed(2), totals.invoiceDiscountType, totals.invoiceDiscountValue.toFixed(4), totals.invoiceDiscountAmount.toFixed(2),
        totals.taxableTotal.toFixed(2), totals.cgstTotal.toFixed(2), totals.sgstTotal.toFixed(2), totals.igstTotal.toFixed(2), totals.cessTotal.toFixed(2), totals.taxTotal.toFixed(2),
        totals.chargesBaseTotal.toFixed(2), totals.chargesTaxTotal.toFixed(2), totals.chargesTotal.toFixed(2), totals.roundOff.toFixed(2), totals.grandTotal.toFixed(2),
        nextStatusInput === 'issued' ? totals.grandTotal.toFixed(2) : '0',
        input.notes ?? existing.notes, input.terms ?? existing.terms, input.template || existing.template,
      ],
    );
    await recordAudit(client, {
      companyId: user.companyId,
      userId: user.id,
      action: nextStatusInput === 'issued' ? 'invoice.issued' : 'invoice.draft_updated',
      entityType: 'invoice',
      entityId: invoiceId,
    });
    return fetchInvoiceById(client, user.companyId, invoiceId);
  });
}

export async function issueInvoice(pool, user, invoiceId) {
  return withTransaction(pool, async (client) => {
    const { rows } = await client.query(
      'SELECT * FROM invoices WHERE id = $1 AND company_id = $2 AND deleted_at IS NULL FOR UPDATE',
      [invoiceId, user.companyId],
    );
    const invoice = rows[0];
    if (!invoice) throw notFound('Invoice not found');
    if (invoice.status !== 'draft' && invoice.status !== 'declined') {
      throw conflict('Only draft or declined invoices can be issued', 'INVALID_STATUS');
    }
    const items = (await client.query('SELECT * FROM invoice_items WHERE invoice_id = $1', [invoiceId])).rows;
    const productItems = items.map((item) => ({ productId: item.product_id, quantity: item.quantity }));
    await applyStockOut(client, { companyId: user.companyId, userId: user.id, invoiceId, items: productItems });
    const status = issueStatusFor(invoice.grand_total);
    await client.query(
      'UPDATE invoices SET status = $1, balance_due = $2, issue_date = COALESCE(issue_date, CURRENT_DATE), updated_at = now() WHERE id = $3',
      [status, Number(invoice.grand_total) > 0 ? invoice.grand_total : '0', invoiceId],
    );
    await recordAudit(client, {
      companyId: user.companyId,
      userId: user.id,
      action: 'invoice.issued',
      entityType: 'invoice',
      entityId: invoiceId,
    });
    return fetchInvoiceById(client, user.companyId, invoiceId);
  });
}

export async function voidInvoice(pool, user, invoiceId, reason) {
  return withTransaction(pool, async (client) => {
    const { rows } = await client.query(
      'SELECT * FROM invoices WHERE id = $1 AND company_id = $2 AND deleted_at IS NULL FOR UPDATE',
      [invoiceId, user.companyId],
    );
    const invoice = rows[0];
    if (!invoice) throw notFound('Invoice not found');
    if (invoice.status === 'void' || invoice.status === 'cancelled') throw conflict('Invoice is already void');
    if (Number(invoice.amount_paid) > 0 || Number(invoice.amount_written_off) > 0) {
      throw conflict('Invoices with recorded payments or write-offs cannot be voided. Reverse payments first.', 'HAS_PAYMENTS');
    }
    if (['issued', 'unpaid', 'partial', 'paid'].includes(invoice.status)) {
      const items = (await client.query('SELECT * FROM invoice_items WHERE invoice_id = $1', [invoiceId])).rows;
      await reverseStockOut(client, {
        companyId: user.companyId,
        userId: user.id,
        invoiceId,
        items: items.map((item) => ({ productId: item.product_id, quantity: item.quantity })),
        reason: reason ? `Invoice voided: ${reason}` : 'Invoice voided',
      });
    }
    await client.query(
      "UPDATE invoices SET status = 'void', void_reason = $2, balance_due = 0, updated_at = now() WHERE id = $1",
      [invoiceId, reason ?? null],
    );
    await recordAudit(client, {
      companyId: user.companyId,
      userId: user.id,
      action: 'invoice.voided',
      entityType: 'invoice',
      entityId: invoiceId,
      metadata: { reason: reason ?? null },
    });
    return fetchInvoiceById(client, user.companyId, invoiceId);
  });
}

export async function declineInvoice(pool, user, invoiceId) {
  return withTransaction(pool, async (client) => {
    const { rows } = await client.query(
      'SELECT * FROM invoices WHERE id = $1 AND company_id = $2 AND deleted_at IS NULL FOR UPDATE',
      [invoiceId, user.companyId],
    );
    const invoice = rows[0];
    if (!invoice) throw notFound('Invoice not found');
    if (invoice.status !== 'draft') throw conflict('Only draft invoices can be declined', 'INVALID_STATUS');
    await client.query("UPDATE invoices SET status = 'declined', updated_at = now() WHERE id = $1", [invoiceId]);
    await recordAudit(client, { companyId: user.companyId, userId: user.id, action: 'invoice.declined', entityType: 'invoice', entityId: invoiceId });
    return fetchInvoiceById(client, user.companyId, invoiceId);
  });
}

export async function cloneInvoice(pool, user, invoiceId) {
  const source = await getInvoiceDetail(pool, user.companyId, invoiceId);
  return createInvoice(pool, user, {
    customerId: source.customerId,
    issueDate: new Date().toISOString().slice(0, 10),
    dueDate: source.dueDate,
    currencyCode: source.currencyCode,
    exchangeRate: source.exchangeRate,
    placeOfSupply: source.placeOfSupply,
    placeOfSupplyCode: source.placeOfSupplyCode,
    reverseCharge: source.reverseCharge,
    notes: source.notes,
    terms: source.terms,
    template: source.template,
    roundOff: Number(source.roundOff) !== 0,
    invoiceDiscount:
      source.invoiceDiscountType && Number(source.invoiceDiscountValue) > 0
        ? { type: source.invoiceDiscountType, value: source.invoiceDiscountValue }
        : null,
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
    status: 'draft',
  });
}

export async function softDeleteInvoice(pool, user, invoiceId) {
  return withTransaction(pool, async (client) => {
    const { rows } = await client.query(
      'SELECT * FROM invoices WHERE id = $1 AND company_id = $2 AND deleted_at IS NULL FOR UPDATE',
      [invoiceId, user.companyId],
    );
    const invoice = rows[0];
    if (!invoice) throw notFound('Invoice not found');
    if (!['draft', 'declined', 'void'].includes(invoice.status)) {
      throw conflict('Only draft, declined or void invoices can be moved to trash. Void issued invoices first.', 'INVOICE_LOCKED');
    }
    await client.query('UPDATE invoices SET deleted_at = now(), updated_at = now() WHERE id = $1', [invoiceId]);
    await recordAudit(client, { companyId: user.companyId, userId: user.id, action: 'invoice.trashed', entityType: 'invoice', entityId: invoiceId });
    return { deleted: true };
  });
}

export async function restoreInvoice(pool, user, invoiceId) {
  return withTransaction(pool, async (client) => {
    const { rows } = await client.query(
      'UPDATE invoices SET deleted_at = NULL, updated_at = now() WHERE id = $1 AND company_id = $2 AND deleted_at IS NOT NULL RETURNING id',
      [invoiceId, user.companyId],
    );
    if (!rows[0]) throw notFound('Invoice not found in trash');
    await recordAudit(client, { companyId: user.companyId, userId: user.id, action: 'invoice.restored', entityType: 'invoice', entityId: invoiceId });
    return fetchInvoiceById(client, user.companyId, invoiceId);
  });
}

export async function writeOffInvoice(pool, user, invoiceId, reason) {
  return withTransaction(pool, async (client) => {
    const { rows } = await client.query(
      'SELECT * FROM invoices WHERE id = $1 AND company_id = $2 AND deleted_at IS NULL FOR UPDATE',
      [invoiceId, user.companyId],
    );
    const invoice = rows[0];
    if (!invoice) throw notFound('Invoice not found');
    if (!['unpaid', 'partial'].includes(invoice.status)) {
      throw conflict('Only unpaid or partially paid invoices can be written off', 'INVALID_STATUS');
    }
    const balance = Number(invoice.balance_due);
    if (balance <= 0) throw conflict('This invoice has no outstanding balance');
    await client.query(
      `INSERT INTO write_offs (company_id, invoice_id, amount, reason, created_by)
       VALUES ($1, $2, $3, $4, $5)`,
      [user.companyId, invoiceId, balance.toFixed(2), reason ?? null, user.id],
    );
    await client.query(
      `UPDATE invoices SET amount_written_off = amount_written_off + $2, balance_due = 0, status = 'written_off', updated_at = now()
       WHERE id = $1`,
      [invoiceId, balance.toFixed(2)],
    );
    await recordAudit(client, {
      companyId: user.companyId,
      userId: user.id,
      action: 'invoice.written_off',
      entityType: 'invoice',
      entityId: invoiceId,
      metadata: { amount: balance.toFixed(2), reason: reason ?? null },
    });
    return fetchInvoiceById(client, user.companyId, invoiceId);
  });
}

export function buildInvoiceListFilters({ companyId, query }) {
  const params = [companyId];
  const deleted = query.deleted === 'true';
  let where = 'i.company_id = $1 AND i.deleted_at IS ' + (deleted ? 'NOT NULL' : 'NULL');
  const statuses = typeof query.status === 'string' && query.status !== 'all' ? query.status.split(',').filter(Boolean) : [];
  if (statuses.length > 0) {
    params.push(statuses);
    where += ` AND i.status = ANY($${params.length}::text[])`;
  }
  if (query.customerId) {
    params.push(query.customerId);
    where += ` AND i.customer_id = $${params.length}`;
  }
  if (query.from) {
    params.push(query.from);
    where += ` AND i.issue_date >= $${params.length}`;
  }
  if (query.to) {
    params.push(query.to);
    where += ` AND i.issue_date <= $${params.length}`;
  }
  if (query.overdue === 'true') {
    where += " AND i.balance_due > 0 AND i.due_date < CURRENT_DATE AND i.status IN ('unpaid','partial')";
  }
  if (query.search) {
    params.push(`%${query.search}%`);
    where += ` AND (i.invoice_number ILIKE $${params.length} OR c.name ILIKE $${params.length} OR c.company_name ILIKE $${params.length})`;
  }
  return { where, params };
}
