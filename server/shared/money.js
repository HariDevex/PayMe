import Decimal from 'decimal.js';

Decimal.set({ precision: 34, rounding: Decimal.ROUND_HALF_UP });

export const D = (value) => {
  if (value instanceof Decimal) return value;
  if (value === null || value === undefined || value === '') return new Decimal(0);
  try {
    return new Decimal(value);
  } catch {
    throw new Error(`Invalid numeric value: ${value}`);
  }
};

export function roundTo(value, decimals = 2) {
  return D(value).toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP);
}

export function moneyString(value, decimals = 2) {
  return roundTo(value, decimals).toFixed(decimals);
}

export function sumDecimals(values) {
  return values.reduce((acc, value) => acc.plus(D(value)), new Decimal(0));
}

/**
 * Core document calculation shared by invoices, quotations, purchase bills and PDFs.
 *
 * Algorithm (documented so PDF and DB outputs always reconcile):
 *  1. For each line: gross = quantity * rate.
 *  2. Line discount = percent of gross, or fixed amount (capped at gross).
 *  3. Line taxable (pre invoice-level discount) = gross - line discount.
 *  4. Invoice-level discount = percent of (sum of line taxable) or fixed (capped at sum).
 *     It is allocated across lines proportionally to line taxable, with any rounding
 *     remainder assigned to the largest line so allocations always sum exactly.
 *  5. Tax is computed per line on (line taxable - allocated invoice discount) using
 *     explicit rates (cgst/sgst/igst/cess). Each tax component is rounded once per line.
 *  6. Charges are added with their own tax rate (split per taxMode) and rounded.
 *  7. Round-off (if enabled) rounds the grand total to the nearest whole currency unit.
 *
 * Rates are percentages (e.g. 18 means 18%). All returned amounts are Decimal values
 * rounded to `currencyDecimals` (default 2).
 */
export function computeDocument({
  items = [],
  charges = [],
  invoiceDiscount = null,
  roundOff = false,
  currencyDecimals = 2,
  taxMode = 'intra', // 'intra' | 'inter' | 'none'
} = {}) {
  const dp = currencyDecimals;
  const zero = new Decimal(0);

  const complexLines = items.map((item, index) => {
    const quantity = D(item.quantity);
    const rate = D(item.rate);
    const gross = roundTo(quantity.times(rate), dp);
    const discountType = item.discountType || null;
    const discountValue = D(item.discountValue);
    let discountAmount = zero;
    if (discountType === 'percent') {
      discountAmount = roundTo(gross.times(discountValue).div(100), dp);
    } else if (discountType === 'fixed') {
      discountAmount = roundTo(discountValue, dp);
    }
    if (discountAmount.gt(gross)) discountAmount = gross;
    if (discountAmount.lt(0)) discountAmount = zero;
    const taxableBeforeDocDiscount = roundTo(gross.minus(discountAmount), dp);
    return {
      index,
      quantity,
      rate,
      gross,
      discountType,
      discountValue,
      discountAmount,
      taxableBeforeDocDiscount,
      invoiceDiscountShare: zero,
      taxableValue: taxableBeforeDocDiscount,
      taxRates: resolveTaxRates(item, taxMode),
    };
  });

  const subtotal = sumDecimals(complexLines.map((line) => line.gross));
  const lineDiscountTotal = sumDecimals(complexLines.map((line) => line.discountAmount));
  const totalTaxableBeforeDocDiscount = sumDecimals(
    complexLines.map((line) => line.taxableBeforeDocDiscount),
  );

  // Invoice-level discount
  let docDiscountAmount = zero;
  if (invoiceDiscount?.type === 'percent') {
    docDiscountAmount = roundTo(totalTaxableBeforeDocDiscount.times(D(invoiceDiscount.value)).div(100), dp);
  } else if (invoiceDiscount?.type === 'fixed') {
    docDiscountAmount = roundTo(D(invoiceDiscount.value), dp);
  }
  if (docDiscountAmount.gt(totalTaxableBeforeDocDiscount)) {
    docDiscountAmount = totalTaxableBeforeDocDiscount;
  }
  if (docDiscountAmount.lt(0)) docDiscountAmount = zero;
  const invoiceDiscountType = invoiceDiscount?.type ?? null;
  const invoiceDiscountValue = D(invoiceDiscount?.value);

  if (docDiscountAmount.gt(0) && totalTaxableBeforeDocDiscount.gt(0)) {
    let allocated = zero;
    let largestIndex = 0;
    let largestBase = new Decimal(-1);
    for (const line of complexLines) {
      const share = roundTo(
        line.taxableBeforeDocDiscount.times(docDiscountAmount).div(totalTaxableBeforeDocDiscount),
        dp,
      );
      line.invoiceDiscountShare = share;
      allocated = allocated.plus(share);
      if (line.taxableBeforeDocDiscount.gt(largestBase)) {
        largestBase = line.taxableBeforeDocDiscount;
        largestIndex = line.index;
      }
    }
    const remainder = docDiscountAmount.minus(allocated);
    if (!remainder.isZero()) {
      complexLines[largestIndex].invoiceDiscountShare =
        complexLines[largestIndex].invoiceDiscountShare.plus(remainder);
    }
  }

  // Taxes on lines
  let cgstTotal = zero;
  let sgstTotal = zero;
  let igstTotal = zero;
  let cessTotal = zero;

  const computedItems = complexLines.map((line) => {
    const taxableValue = roundTo(line.taxableBeforeDocDiscount.minus(line.invoiceDiscountShare), dp);
    const cgstAmount = roundTo(taxableValue.times(line.taxRates.cgst).div(100), dp);
    const sgstAmount = roundTo(taxableValue.times(line.taxRates.sgst).div(100), dp);
    const igstAmount = roundTo(taxableValue.times(line.taxRates.igst).div(100), dp);
    const cessAmount = roundTo(taxableValue.times(line.taxRates.cess).div(100), dp);
    const taxAmount = cgstAmount.plus(sgstAmount).plus(igstAmount).plus(cessAmount);
    const lineTotal = taxableValue.plus(taxAmount);
    cgstTotal = cgstTotal.plus(cgstAmount);
    sgstTotal = sgstTotal.plus(sgstAmount);
    igstTotal = igstTotal.plus(igstAmount);
    cessTotal = cessTotal.plus(cessAmount);
    return {
      ...line,
      taxRate: line.taxRates.cgst.plus(line.taxRates.sgst).plus(line.taxRates.igst).plus(line.taxRates.cess),
      taxableValue,
      cgstRate: line.taxRates.cgst,
      cgstAmount,
      sgstRate: line.taxRates.sgst,
      sgstAmount,
      igstRate: line.taxRates.igst,
      igstAmount,
      cessRate: line.taxRates.cess,
      cessAmount,
      taxAmount,
      lineTotal,
    };
  });

  // Charges
  const computedCharges = charges.map((charge, index) => {
    const amount = roundTo(D(charge.amount), dp);
    const totalRate = D(charge.taxRate);
    let rateSplit;
    if (charge.taxRates) {
      rateSplit = charge.taxRates;
    } else if (taxMode === 'inter') {
      rateSplit = { cgst: zero, sgst: zero, igst: roundTo(totalRate, 4), cess: zero };
    } else if (taxMode === 'none') {
      rateSplit = { cgst: zero, sgst: zero, igst: zero, cess: zero };
    } else {
      const half = roundTo(totalRate.div(2), 4);
      rateSplit = { cgst: half, sgst: half, igst: zero, cess: zero };
    }
    const cgstAmount = roundTo(amount.times(rateSplit.cgst).div(100), dp);
    const sgstAmount = roundTo(amount.times(rateSplit.sgst).div(100), dp);
    const igstAmount = roundTo(amount.times(rateSplit.igst).div(100), dp);
    const cessAmount = roundTo(amount.times(rateSplit.cess).div(100), dp);
    const taxAmount = cgstAmount.plus(sgstAmount).plus(igstAmount).plus(cessAmount);
    const total = amount.plus(taxAmount);
    cgstTotal = cgstTotal.plus(cgstAmount);
    sgstTotal = sgstTotal.plus(sgstAmount);
    igstTotal = igstTotal.plus(igstAmount);
    cessTotal = cessTotal.plus(cessAmount);
    return {
      index,
      name: charge.name || 'Charge',
      amount,
      taxRate: totalRate,
      cgstAmount,
      sgstAmount,
      igstAmount,
      cessAmount,
      taxAmount,
      total,
    };
  });

  const taxableTotal = sumDecimals(computedItems.map((item) => item.taxableValue));
  const chargesBaseTotal = sumDecimals(computedCharges.map((charge) => charge.amount));
  const chargesTaxTotal = sumDecimals(computedCharges.map((charge) => charge.taxAmount));
  const chargesTotal = chargesBaseTotal.plus(chargesTaxTotal);
  const taxTotal = cgstTotal.plus(sgstTotal).plus(igstTotal).plus(cessTotal);
  const totalBeforeRoundOff = taxableTotal.plus(chargesBaseTotal).plus(taxTotal);

  let roundOffAmount = zero;
  let grandTotal = roundTo(totalBeforeRoundOff, dp);
  if (roundOff) {
    const rounded = roundTo(totalBeforeRoundOff, 0);
    roundOffAmount = roundTo(rounded.minus(totalBeforeRoundOff), dp);
    grandTotal = roundTo(rounded, dp);
  }

  const discountTotal = lineDiscountTotal.plus(docDiscountAmount);

  const fields = {
    subtotal,
    lineDiscountTotal,
    invoiceDiscountType,
    invoiceDiscountValue,
    invoiceDiscountAmount: docDiscountAmount,
    discountTotal,
    taxableTotal,
    chargesBaseTotal,
    chargesTaxTotal,
    chargesTotal,
    cgstTotal,
    sgstTotal,
    igstTotal,
    cessTotal,
    taxTotal,
    totalBeforeRoundOff,
    roundOff: roundOffAmount,
    grandTotal,
  };

  return {
    items: computedItems,
    charges: computedCharges,
    totals: fields,
    decimalFields: fields,
    // Serialized strings ready for SQL NUMERIC columns / API responses
    sql: Object.fromEntries(
      Object.entries(fields).map(([key, value]) => [
        key,
        value instanceof Decimal ? value.toFixed(dp === 0 ? 2 : Math.max(dp, 2)) : value,
      ]),
    ),
  };
}

export function resolveTaxRates(item, taxMode) {
  const explicit = item.taxRates;
  if (explicit) {
    return {
      cgst: roundTo(explicit.cgst ?? 0, 4),
      sgst: roundTo(explicit.sgst ?? 0, 4),
      igst: roundTo(explicit.igst ?? 0, 4),
      cess: roundTo(explicit.cess ?? 0, 4),
    };
  }
  const total = D(item.taxRate ?? 0);
  if (taxMode === 'none') {
    return { cgst: zero4(), sgst: zero4(), igst: zero4(), cess: zero4() };
  }
  if (taxMode === 'inter') {
    return { cgst: zero4(), sgst: zero4(), igst: roundTo(total, 4), cess: zero4() };
  }
  const half = roundTo(total.div(2), 4);
  return { cgst: half, sgst: half, igst: zero4(), cess: zero4() };
}

function zero4() {
  return new Decimal(0);
}

export function computeDocumentFromItems({ items, charges, invoiceDiscount, roundOff, currencyDecimals = 2, taxMode = 'intra' }) {
  return computeDocument({
    items: items.map((item) => ({
      ...item,
      quantity: D(item.quantity),
      rate: D(item.rate),
      discountValue: D(item.discountValue ?? 0),
      taxRate: D(item.taxRate ?? 0),
    })),
    charges: charges.map((charge) => ({ ...charge, amount: D(charge.amount), taxRate: D(charge.taxRate ?? 0) })),
    invoiceDiscount: invoiceDiscount
      ? { type: invoiceDiscount.type, value: D(invoiceDiscount.value ?? 0) }
      : null,
    roundOff,
    currencyDecimals,
    taxMode,
  });
}

export function decimalToSql(value, decimals = 2) {
  return roundTo(value, Math.max(decimals, 2)).toFixed(Math.max(decimals, 2));
}
