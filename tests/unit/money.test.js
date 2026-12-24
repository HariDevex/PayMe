import test from 'node:test';
import assert from 'node:assert/strict';
import { computeDocument, D, moneyString, roundTo } from '../../server/shared/money.js';

const s = (value) => moneyString(value);

test('simple intra-state line splits tax into CGST and SGST', () => {
  const result = computeDocument({
    items: [{ quantity: 2, rate: 100, taxRate: 18 }],
    taxMode: 'intra',
  });
  assert.equal(s(result.totals.subtotal), '200.00');
  assert.equal(s(result.totals.taxableTotal), '200.00');
  assert.equal(s(result.totals.cgstTotal), '18.00');
  assert.equal(s(result.totals.sgstTotal), '18.00');
  assert.equal(s(result.totals.igstTotal), '0.00');
  assert.equal(s(result.totals.taxTotal), '36.00');
  assert.equal(s(result.totals.grandTotal), '236.00');
});

test('inter-state line uses IGST only', () => {
  const result = computeDocument({
    items: [{ quantity: 1, rate: 999.5, taxRate: 18 }],
    taxMode: 'inter',
  });
  assert.equal(s(result.totals.igstTotal), '179.91');
  assert.equal(s(result.totals.cgstTotal), '0.00');
  assert.equal(s(result.totals.grandTotal), '1179.41');
});

test('line discounts support percent and fixed and are capped at gross', () => {
  const result = computeDocument({
    items: [
      { quantity: 3, rate: 50, discountType: 'percent', discountValue: 10, taxRate: 0 },
      { quantity: 1, rate: 40, discountType: 'fixed', discountValue: 500, taxRate: 0 },
    ],
    taxMode: 'none',
  });
  assert.equal(s(result.items[0].discountAmount), '15.00');
  assert.equal(s(result.items[0].taxableValue), '135.00');
  assert.equal(s(result.items[1].discountAmount), '40.00');
  assert.equal(s(result.items[1].taxableValue), '0.00');
  assert.equal(s(result.totals.discountTotal), '55.00');
  assert.equal(s(result.totals.taxableTotal), '135.00');
});

test('invoice-level percent discount is allocated proportionally and tax is computed after discount', () => {
  const result = computeDocument({
    items: [
      { quantity: 1, rate: 100, taxRate: 10 },
      { quantity: 1, rate: 200, taxRate: 10 },
    ],
    invoiceDiscount: { type: 'percent', value: 10 },
    taxMode: 'intra',
  });
  assert.equal(s(result.totals.invoiceDiscountAmount), '30.00');
  assert.equal(s(result.items[0].invoiceDiscountShare), '10.00');
  assert.equal(s(result.items[1].invoiceDiscountShare), '20.00');
  assert.equal(s(result.items[0].taxableValue), '90.00');
  assert.equal(s(result.items[1].taxableValue), '180.00');
  assert.equal(s(result.totals.taxableTotal), '270.00');
  assert.equal(s(result.totals.cgstTotal), '13.50');
  assert.equal(s(result.totals.sgstTotal), '13.50');
  assert.equal(s(result.totals.grandTotal), '297.00');
  assert.equal(s(result.totals.discountTotal), '30.00');
});

test('invoice-level fixed discount allocation remainder goes to the largest line', () => {
  const result = computeDocument({
    items: [
      { quantity: 1, rate: 10, taxRate: 0 },
      { quantity: 1, rate: 10, taxRate: 0 },
      { quantity: 1, rate: 10, taxRate: 0 },
    ],
    invoiceDiscount: { type: 'fixed', value: 10 },
    taxMode: 'none',
  });
  const shares = result.items.map((item) => Number(s(item.invoiceDiscountShare)));
  assert.equal(shares.reduce((a, b) => a + b, 0).toFixed(2), '10.00');
  assert.deepEqual(shares, [3.34, 3.33, 3.33]);
  assert.equal(s(result.totals.grandTotal), '20.00');
});

test('charges add tax and GST on charge is included in totals', () => {
  const result = computeDocument({
    items: [{ quantity: 1, rate: 1000, taxRate: 18 }],
    charges: [{ name: 'Shipping', amount: 100, taxRate: 18 }],
    taxMode: 'inter',
  });
  assert.equal(s(result.totals.chargesBaseTotal), '100.00');
  assert.equal(s(result.totals.chargesTaxTotal), '18.00');
  assert.equal(s(result.totals.chargesTotal), '118.00');
  assert.equal(s(result.totals.igstTotal), '198.00');
  assert.equal(s(result.totals.grandTotal), '1298.00');
});

test('round-off records an explicit adjustment that reconciles grand total', () => {
  const result = computeDocument({
    items: [{ quantity: 1, rate: 100.4, taxRate: 0 }],
    roundOff: true,
    taxMode: 'none',
  });
  assert.equal(s(result.totals.totalBeforeRoundOff), '100.40');
  assert.equal(s(result.totals.roundOff), '-0.40');
  assert.equal(s(result.totals.grandTotal), '100.00');
  assert.equal(
    Number(result.totals.taxableTotal.plus(result.totals.chargesTotal).plus(result.totals.roundOff).toFixed(2)),
    Number(result.totals.grandTotal.toFixed(2)),
  );
});

test('decimal arithmetic avoids floating point drift', () => {
  const result = computeDocument({
    items: [
      { quantity: 3, rate: 0.1, taxRate: 0 },
      { quantity: 1, rate: 0.2, taxRate: 0 },
    ],
    taxMode: 'none',
  });
  assert.equal(s(result.totals.grandTotal), '0.50');
  assert.equal(D('0.1').plus(D('0.2')).toFixed(2), '0.30');
  assert.equal(s(roundTo('1.005', 2)), '1.01');
});

test('zero/empty document computes zero totals', () => {
  const result = computeDocument({});
  assert.equal(s(result.totals.grandTotal), '0.00');
  assert.equal(s(result.totals.taxTotal), '0.00');
  assert.equal(result.items.length, 0);
});

test('tax and round-off totals across multiple fractional lines sum correctly', () => {
  const result = computeDocument({
    items: [
      { quantity: 1.5, rate: 33.33, taxRate: 5, discountType: 'percent', discountValue: 2.5 },
      { quantity: 2, rate: 19.99, taxRate: 12 },
      { quantity: 0.75, rate: 101.1, taxRate: 18 },
    ],
    charges: [{ name: 'Packing', amount: 25, taxRate: 18 }],
    invoiceDiscount: { type: 'fixed', value: 20 },
    roundOff: true,
    taxMode: 'intra',
  });
  const t = result.totals;
  assert.equal(
    s(t.taxableTotal.plus(t.chargesBaseTotal).plus(t.taxTotal).plus(t.roundOff)),
    s(t.grandTotal),
  );
  assert.equal(s(result.items.reduce((acc, item) => acc.plus(item.taxableValue), D(0))), s(t.taxableTotal));
});
