import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../../server/index.js';

const connectionString = process.env.TEST_DATABASE_URL;
const skip = !connectionString;

let server;
let baseUrl;
let adminToken;
let customerId;
let productId;
let outOfStateCustomerId;

async function api(path, { method = 'GET', body, token = adminToken } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/pdf')) {
    return { status: response.status, buffer: Buffer.from(await response.arrayBuffer()), headers: response.headers };
  }
  const payload = await response.json();
  return { status: response.status, payload };
}

describe('documents: invoices, quotations, payments and PDFs', { skip }, () => {
  before(async () => {
    const { createPool } = await import('../../server/db/pool.js');
    const pool = createPool(connectionString);
    await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await pool.end();
    server = await startServer({ connectionString, port: 0, runDbMigrations: true });
    baseUrl = server.baseUrl;

    const setup = await api('/api/setup/initialize', {
      method: 'POST',
      token: null,
      body: {
        company: { name: 'Document Co', stateCode: '27', currencyCode: 'INR' },
        adminUsername: 'admin',
        adminPassword: 'initial-pass-123',
      },
    });
    assert.equal(setup.status, 201);
    const login = await api('/api/auth/login', {
      method: 'POST',
      token: null,
      body: { username: 'admin', password: 'initial-pass-123' },
    });
    adminToken = login.payload.data.token;

    const customer = await api('/api/customers', {
      method: 'POST',
      body: {
        name: 'Intra Customer',
        billingCity: 'Pune',
        billingState: 'Maharashtra',
        billingStateCode: '27',
        gstin: '27AAAAA0000A1Z5',
      },
    });
    assert.equal(customer.status, 201);
    customerId = customer.payload.data.id;

    const inter = await api('/api/customers', {
      method: 'POST',
      body: { name: 'Inter Customer', billingCity: 'Bengaluru', billingState: 'Karnataka', billingStateCode: '29' },
    });
    assert.equal(inter.status, 201);
    outOfStateCustomerId = inter.payload.data.id;

    const meta = (await api('/api/products/meta')).payload.data;
    const gst18 = meta.taxConfigurations.find((tax) => Number(tax.rate) === 18);
    const pcs = meta.units.find((unit) => unit.shortName === 'PCS');
    const product = await api('/api/products', {
      method: 'POST',
      body: {
        name: 'Widget A',
        type: 'product',
        sku: 'W-A',
        unitId: pcs.id,
        taxConfigId: gst18.id,
        hsnSac: '8471',
        sellingPrice: '1000',
        purchasePrice: '600',
        stockTracked: true,
        openingStock: '20',
      },
    });
    assert.equal(product.status, 201);
    productId = product.payload.data.id;
  });

  after(async () => {
    await server?.close();
  });

  let invoiceId;
  let issuedInvoice;

  test('draft invoice computes intra-state taxes, discounts and charges with DB parity', async () => {
    const created = await api('/api/invoices', {
      method: 'POST',
      body: {
        customerId,
        issueDate: '2026-04-10',
        dueDate: '2026-05-10',
        status: 'draft',
        items: [
          { productId, quantity: '2', rate: '1000', discountType: 'percent', discountValue: '10' },
          { name: 'Installation', quantity: '1', rate: '500', taxRate: '18' },
        ],
        charges: [{ name: 'Freight', amount: '200', taxRate: '18' }],
        invoiceDiscount: { type: 'fixed', value: '100' },
        roundOff: true,
        notes: 'Thank you',
      },
    });
    assert.equal(created.status, 201);
    const inv = created.payload.data;
    invoiceId = inv.id;
    assert.equal(inv.status, 'draft');
    assert.match(inv.invoiceNumber, /^INV-2026-27-\d{4}$/);
    assert.equal(inv.invoiceNumber, 'INV-2026-27-0001');

    // Line 1: gross 2000, line discount 200 -> taxable 1800, tax 18% = 324
    // Line 2: gross 500, taxable 500, tax 18% = 90
    // Invoice discount fixed 100 allocated 77.42 / 22.58 -> taxable 1722.58 / 477.42
    const [line1, line2] = inv.items;
    assert.equal(line1.discountAmount, '200.0000');
    assert.equal(line2.discountAmount, '0.0000');
    assert.equal(line1.cgstRate, '9.0000');
    assert.equal(line1.sgstRate, '9.0000');
    assert.equal(line1.igstRate, '0.0000');
    assert.equal(line1.taxableValue, '1722.5800');
    assert.equal(line2.taxableValue, '477.4200');
    assert.equal(line1.taxAmount, '310.0600');
    assert.equal(line2.taxAmount, '85.9400');
    assert.equal(inv.subtotal, '2500.0000');
    assert.equal(inv.discountTotal, '300.0000');
    assert.equal(inv.invoiceDiscountAmount, '100.0000');
    assert.equal(inv.taxableTotal, '2200.0000');
    assert.equal(inv.cgstTotal, '198.0000');
    assert.equal(inv.sgstTotal, '198.0000');
    assert.equal(inv.igstTotal, '0.0000');
    assert.equal(inv.taxTotal, '396.0000');
    assert.equal(inv.chargesBaseTotal, '200.0000');
    assert.equal(inv.chargesTaxTotal, '36.0000');
    assert.equal(inv.chargesTotal, '236.0000');
    assert.equal(inv.grandTotal, '2832.0000');
    assert.equal(inv.roundOff, '0.0000');
    assert.equal(inv.balanceDue, '0.0000');
    assert.equal(inv.charges[0].name, 'Freight');
    assert.equal(inv.charges[0].taxAmount, '36.0000');

    const db = await server.pool.query('SELECT * FROM invoices WHERE id = $1', [invoiceId]);
    assert.equal(db.rows[0].grand_total, '2832.0000');
    assert.equal(db.rows[0].taxable_total, '2200.0000');

    // Draft must not move stock.
    const product = await api(`/api/products/${productId}`);
    assert.equal(product.payload.data.stockQty, '20.0000');
  });

  test('updating draft recalculates; issuing deducts stock and sets unpaid status', async () => {
    const updated = await api(`/api/invoices/${invoiceId}`, {
      method: 'PUT',
      body: {
        customerId,
        issueDate: '2026-04-10',
        dueDate: '2026-05-10',
        status: 'draft',
        items: [{ productId, quantity: '2', rate: '1000', discountType: 'percent', discountValue: '10' }],
        charges: [{ name: 'Freight', amount: '200', taxRate: '18' }],
        invoiceDiscount: { type: 'fixed', value: '100' },
        roundOff: true,
      },
    });
    assert.equal(updated.status, 200);
    // Line taxable 1800 - 100 = 1700; tax 306; freight 236; round 2242 -> 2242
    const inv = updated.payload.data;
    assert.equal(inv.taxableTotal, '1700.0000');
    assert.equal(inv.taxTotal, '342.0000');
    assert.equal(inv.grandTotal, '2242.0000');

    const issued = await api(`/api/invoices/${invoiceId}/issue`, { method: 'POST' });
    assert.equal(issued.status, 200);
    issuedInvoice = issued.payload.data;
    assert.equal(issuedInvoice.status, 'unpaid');
    assert.equal(issuedInvoice.balanceDue, '2242.0000');

    const product = await api(`/api/products/${productId}`);
    assert.equal(product.payload.data.stockQty, '18.0000');
    const movements = await api(`/api/products/${productId}/movements`);
    assert.equal(movements.payload.data[0].referenceType, 'invoice');
    assert.equal(movements.payload.data[0].referenceId, invoiceId);

    const editLocked = await api(`/api/invoices/${invoiceId}`, {
      method: 'PUT',
      body: {
        customerId,
        items: [{ productId, quantity: '1', rate: '1000' }],
      },
    });
    assert.equal(editLocked.status, 409);
  });

  test('insufficient stock blocks issuing and leaves stock untouched', async () => {
    const draft = await api('/api/invoices', {
      method: 'POST',
      body: {
        customerId,
        status: 'draft',
        items: [{ productId, quantity: '50', rate: '1000' }],
      },
    });
    assert.equal(draft.status, 201);
    const issue = await api(`/api/invoices/${draft.payload.data.id}/issue`, { method: 'POST' });
    assert.equal(issue.status, 409);
    assert.equal(issue.payload.error.code, 'INSUFFICIENT_STOCK');
    const product = await api(`/api/products/${productId}`);
    assert.equal(product.payload.data.stockQty, '18.0000');
  });

  test('inter-state invoice uses IGST and rounds off explicitly', async () => {
    const created = await api('/api/invoices', {
      method: 'POST',
      body: {
        customerId: outOfStateCustomerId,
        status: 'issued',
        items: [{ name: 'Consulting', quantity: '1', rate: '1000.40', taxRate: '18' }],
        roundOff: true,
      },
    });
    assert.equal(created.status, 201);
    const inv = created.payload.data;
    assert.equal(inv.igstTotal, '180.0700');
    assert.equal(inv.cgstTotal, '0.0000');
    // 1000.40 + 180.07 = 1180.47 -> rounded 1180, roundOff = -0.47
    assert.equal(inv.roundOff, '-0.4700');
    assert.equal(inv.grandTotal, '1180.0000');
    assert.equal(inv.status, 'unpaid');
    assert.equal(inv.balanceDue, '1180.0000');
  });

  test('payments: partial, full, over-allocation guard, void restores invoice and stock', async () => {
    const over = await api('/api/payments', {
      method: 'POST',
      body: {
        customerId,
        method: 'upi',
        amount: '3000',
        allocations: [{ invoiceId, amount: '3000' }],
      },
    });
    assert.equal(over.status, 409);
    assert.equal(over.payload.error.code, 'OVER_ALLOCATED');

    const partial = await api('/api/payments', {
      method: 'POST',
      body: {
        customerId,
        method: 'upi',
        paymentDate: '2026-04-20',
        reference: 'UPI-1',
        amount: '1000',
        allocations: [{ invoiceId, amount: '1000' }],
      },
    });
    assert.equal(partial.status, 201);
    const paymentId = partial.payload.data.id;
    assert.equal(partial.payload.data.allocations[0].invoiceNumber, issuedInvoice.invoiceNumber);

    let detail = (await api(`/api/invoices/${invoiceId}`)).payload.data;
    assert.equal(detail.status, 'partial');
    assert.equal(detail.amountPaid, '1000.0000');
    assert.equal(detail.balanceDue, '1242.0000');

    const earlyVoid = await api(`/api/invoices/${invoiceId}/void`, { method: 'POST', body: {} });
    assert.equal(earlyVoid.status, 409);
    assert.equal(earlyVoid.payload.error.code, 'HAS_PAYMENTS');

    const second = await api('/api/payments', {
      method: 'POST',
      body: {
        customerId,
        method: 'cash',
        amount: '1242',
        allocations: [{ invoiceId, amount: '1242' }],
      },
    });
    assert.equal(second.status, 201);
    detail = (await api(`/api/invoices/${invoiceId}`)).payload.data;
    assert.equal(detail.status, 'paid');
    assert.equal(detail.balanceDue, '0.0000');


    const receiptPdf = await api(`/api/payments/${paymentId}/receipt.pdf`);
    assert.equal(receiptPdf.status, 200);
    assert.equal(receiptPdf.buffer.subarray(0, 5).toString(), '%PDF-');

    // Void the full payment; invoice goes back to partial, then void partial payment.
    const voidFull = await api(`/api/payments/${second.payload.data.id}/void`, {
      method: 'POST',
      body: { reason: 'Bounced cheque' },
    });
    assert.equal(voidFull.status, 200);
    detail = (await api(`/api/invoices/${invoiceId}`)).payload.data;
    assert.equal(detail.status, 'partial');
    assert.equal(detail.balanceDue, '1242.0000');

    const voidPartial = await api(`/api/payments/${paymentId}/void`, {
      method: 'POST',
      body: { reason: 'Entry error' },
    });
    assert.equal(voidPartial.status, 200);
    detail = (await api(`/api/invoices/${invoiceId}`)).payload.data;
    assert.equal(detail.status, 'unpaid');
    assert.equal(detail.balanceDue, '2242.0000');

    // Now void invoice: stock returns.
    const voidInvoice = await api(`/api/invoices/${invoiceId}/void`, {
      method: 'POST',
      body: { reason: 'Cancelled order' },
    });
    assert.equal(voidInvoice.status, 200);
    assert.equal(voidInvoice.payload.data.status, 'void');
    assert.equal(voidInvoice.payload.data.voidReason, 'Cancelled order');
    const product = await api(`/api/products/${productId}`);
    assert.equal(product.payload.data.stockQty, '20.0000');
  });

  test('write-off clears balance and sets written_off status', async () => {
    const draft = await api('/api/invoices', {
      method: 'POST',
      body: {
        customerId,
        status: 'issued',
        items: [{ name: 'Small job', quantity: '1', rate: '500', taxRate: '18' }],
      },
    });
    assert.equal(draft.status, 201);
    const target = draft.payload.data;
    const writeOff = await api(`/api/invoices/${target.id}/write-off`, {
      method: 'POST',
      body: { reason: 'Bad debt' },
    });
    assert.equal(writeOff.status, 200);
    assert.equal(writeOff.payload.data.status, 'written_off');
    assert.equal(writeOff.payload.data.balanceDue, '0.0000');
    assert.equal(writeOff.payload.data.amountWrittenOff, '590.0000');
  });

  test('invoice PDF endpoint produces a valid PDF for all templates', async () => {
    const view = await api(`/api/invoices/${invoiceId}`);
    assert.equal(view.status, 200);

    for (const template of ['classic', 'modern', 'minimal', 'compact', 'executive', 'grid_classic']) {
      const pdf = await api(`/api/invoices/${invoiceId}/pdf?template=${template}&download=1`);
      assert.equal(pdf.status, 200);
      assert.match(pdf.headers.get('content-type'), /application\/pdf/);
      assert.match(pdf.headers.get('content-disposition'), /attachment/);
      assert.equal(pdf.buffer.subarray(0, 5).toString(), '%PDF-');
      assert.ok(pdf.buffer.length > 2000, 'PDF should have content');
    }
  });

  test('quotations: create, status transitions, convert to invoice once and PDF', async () => {
    const created = await api('/api/quotations', {
      method: 'POST',
      body: {
        customerId,
        issueDate: '2026-04-12',
        validUntil: '2026-05-12',
        items: [{ productId, quantity: '1', rate: '1000' }],
        notes: 'Valid for 30 days',
      },
    });
    assert.equal(created.status, 201);
    const quote = created.payload.data;
    assert.equal(quote.quotationNumber, 'QTN-2026-27-0001');
    assert.equal(quote.status, 'draft');
    assert.equal(quote.grandTotal, '1180.0000');

    const accepted = await api(`/api/quotations/${quote.id}/accept`, { method: 'POST' });
    assert.equal(accepted.status, 200);
    assert.equal(accepted.payload.data.status, 'accepted');

    const quotePdf = await api(`/api/quotations/${quote.id}/pdf?template=modern&orientation=landscape`);
    assert.equal(quotePdf.status, 200);
    assert.equal(quotePdf.buffer.subarray(0, 5).toString(), '%PDF-');

    const converted = await api(`/api/quotations/${quote.id}/convert`, { method: 'POST' });
    assert.equal(converted.status, 201);
    assert.equal(converted.payload.data.quotation.status, 'converted');
    assert.equal(converted.payload.data.invoice.invoiceNumber, 'INV-2026-27-0005');
    assert.equal(converted.payload.data.invoice.sourceQuotationId, quote.id);
    assert.equal(converted.payload.data.invoice.grandTotal, '1180.0000');
    assert.equal(converted.payload.data.invoice.status, 'unpaid');

    // Stock was 20; quote conversion issued 1 unit.
    const product = await api(`/api/products/${productId}`);
    assert.equal(product.payload.data.stockQty, '19.0000');

    const again = await api(`/api/quotations/${quote.id}/convert`, { method: 'POST' });
    assert.equal(again.status, 409);
    assert.equal(again.payload.error.code, 'ALREADY_CONVERTED');

    const declineLocked = await api(`/api/quotations/${quote.id}/decline`, { method: 'POST' });
    assert.equal(declineLocked.status, 409);
  });

  test('invoice list filters and soft delete/restore for eligible statuses', async () => {
    const list = (await api('/api/invoices?status=void')).payload.data;
    assert.equal(list.total, 1);
    assert.equal(list.items[0].status, 'void');

    const search = (await api('/api/invoices?search=Intra')).payload.data;
    assert.ok(search.total >= 1);

    const trashVoid = await api(`/api/invoices/${invoiceId}`, { method: 'DELETE' });
    assert.equal(trashVoid.status, 200);
    assert.equal((await api('/api/invoices')).payload.data.total, 0);

    const restored = await api(`/api/invoices/${invoiceId}/restore`, { method: 'POST' });
    assert.equal(restored.status, 200);
    assert.equal(restored.payload.data.deletedAt, null);
  });
});
