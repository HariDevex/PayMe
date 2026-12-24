import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import { amountInWords } from '../shared/amountInWords.js';
import { D } from '../shared/money.js';

const FONT_DIR = path.join(path.dirname(new URL(import.meta.url).pathname), 'fonts');
const REGULAR_FONT = path.join(FONT_DIR, 'DejaVuSans.ttf');
const BOLD_FONT = path.join(FONT_DIR, 'DejaVuSans-Bold.ttf');
const DEV_LOGO_PATH = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../assets/images/haridevx_logo.png');

const PAGE_SIZES = {
  A4: [595.28, 841.89],
  A5: [419.53, 595.28],
  A6: [297.64, 419.53],
};

export const TEMPLATE_KEYS = ['classic', 'modern', 'minimal', 'compact', 'executive', 'grid_classic'];

const TEMPLATES = {
  classic: {
    label: 'Classic',
    band: true,
    bandColor: '#0F172A',
    accent: '#2563EB',
    titleColor: '#FFFFFF',
    tableHeaderFill: '#1E3A8A',
    tableHeaderText: '#FFFFFF',
    grid: false,
    boxedTotals: true,
    padding: 5,
    rowLine: '#CBD5E1',
  },
  modern: {
    label: 'Modern',
    band: false,
    accent: '#2563EB',
    titleColor: '#0F172A',
    tableHeaderFill: '#DBEAFE',
    tableHeaderText: '#1E3A8A',
    grid: false,
    boxedTotals: false,
    padding: 6,
    rowLine: '#E2E8F0',
  },
  minimal: {
    label: 'Minimal',
    band: false,
    accent: '#111827',
    titleColor: '#111827',
    tableHeaderFill: null,
    tableHeaderText: '#111827',
    grid: false,
    boxedTotals: false,
    padding: 5,
    rowLine: '#D1D5DB',
    thin: true,
  },
  compact: {
    label: 'Compact',
    band: false,
    accent: '#0E7490',
    titleColor: '#155E75',
    tableHeaderFill: '#ECFEFF',
    tableHeaderText: '#155E75',
    grid: false,
    boxedTotals: true,
    padding: 3.5,
    rowLine: '#CBD5E1',
    compact: true,
  },
  executive: {
    label: 'Executive',
    band: true,
    bandColor: '#1E293B',
    accent: '#C9A227',
    titleColor: '#FFFFFF',
    tableHeaderFill: '#1E293B',
    tableHeaderText: '#FFFFFF',
    grid: false,
    boxedTotals: true,
    padding: 5.5,
    rowLine: '#94A3B8',
  },
  grid_classic: {
    label: 'Grid Classic',
    band: false,
    accent: '#1F2937',
    titleColor: '#111827',
    tableHeaderFill: '#E5E7EB',
    tableHeaderText: '#111827',
    grid: true,
    boxedTotals: true,
    padding: 5,
    rowLine: '#6B7280',
  },
};

function getTemplate(key) {
  return TEMPLATES[key] ?? TEMPLATES.classic;
}

function formatMoney(value, code = 'INR') {
  const amount = D(value ?? 0);
  const formatted = amount.toFixed(2);
  const negative = formatted.startsWith('-');
  const [intPart, decPart] = (negative ? formatted.slice(1) : formatted).split('.');
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const symbol = code === 'INR' ? 'Rs.' : code === 'USD' ? '$' : code === 'EUR' ? 'EUR' : code === 'GBP' ? 'GBP ' : `${code} `;
  return `${negative ? '-' : ''}${symbol}${grouped}.${decPart}`;
}

function dateText(value) {
  if (!value) return '-';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function safeText(value) {
  if (value === null || value === undefined) return '';
  return String(value);
}

function companyLines(company) {
  const lines = [];
  if (company.address_line1) lines.push(company.address_line1);
  if (company.address_line2) lines.push(company.address_line2);
  const cityLine = [company.city, company.state, company.pincode].filter(Boolean).join(', ');
  if (cityLine) lines.push(cityLine);
  if (company.phone) lines.push(`Phone: ${company.phone}`);
  if (company.email) lines.push(company.email);
  if (company.website) lines.push(company.website);
  if (company.gstin) lines.push(`GSTIN: ${company.gstin}`);
  if (company.tax_id_number && company.tax_id_number !== company.gstin) {
    lines.push(`${company.tax_id_label || 'Tax ID'}: ${company.tax_id_number}`);
  }
  return lines;
}

function customerLines(customer) {
  const lines = [];
  if (customer.company_name) lines.push(customer.company_name);
  const cityLine = [customer.billing_city, customer.billing_state, customer.billing_pincode].filter(Boolean).join(', ');
  if (customer.billing_address_line1) lines.push(customer.billing_address_line1);
  if (customer.billing_address_line2) lines.push(customer.billing_address_line2);
  if (cityLine) lines.push(cityLine);
  if (customer.phone) lines.push(`Phone: ${customer.phone}`);
  if (customer.email) lines.push(customer.email);
  if (customer.gstin) lines.push(`GSTIN: ${customer.gstin}`);
  return lines;
}

/**
 * Core renderer for invoices, quotations and other sales documents.
 */
export async function renderSalesDocument(pdfInput) {
  const {
    docType = 'invoice', // invoice | quotation
    company,
    customer,
    document: docData,
    items,
    charges = [],
    options = {},
    payments = [],
  } = pdfInput;

  const template = getTemplate(options.template || docData.template);
  const pageSizeKey = PAGE_SIZES[options.size] ? options.size : 'A4';
  const [pw, ph] = PAGE_SIZES[pageSizeKey];
  const landscape = options.orientation === 'landscape';
  const pageWidth = landscape ? ph : pw;
  const pageHeight = landscape ? pw : ph;
  const margin = Math.max(18, Number(options.margin ?? 36));
  const baseFont = Math.min(20, Math.max(6.5, Number(options.fontSize ?? 10)));
  const compact = Boolean(template.compact);
  const pad = template.padding;
  const innerWidth = pageWidth - margin * 2;
  const letterhead = Math.max(0, Number(options.letterheadSpace ?? 0));
  const title = docType === 'quotation' ? 'QUOTATION' : 'TAX INVOICE';
  const number = docType === 'quotation' ? docData.quotationNumber : docData.invoiceNumber;
  const currency = docData.currencyCode || company.currency_code || 'INR';

  const pdf = new PDFDocument({
    size: [pageWidth, pageHeight],
    margin,
    bufferPages: true,
    autoFirstPage: true,
    info: {
      Title: `${title} ${number ?? ''}`.trim(),
      Author: company.name || 'PayMe',
      Creator: 'PayMe',
    },
  });
  try {
    pdf.registerFont('body', REGULAR_FONT);
    pdf.registerFont('bold', BOLD_FONT);
  } catch {
    // Fallback to built-in fonts if custom fonts are unavailable.
  }
  const hasCustomFonts = Boolean(pdf._fontFamilies?.body);
  const setFont = (size, bold = false) => {
    pdf.font(hasCustomFonts ? (bold ? 'bold' : 'body') : bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size);
  };

  const chunks = [];
  pdf.on('data', (chunk) => chunks.push(chunk));
  const finished = new Promise((resolve, reject) => {
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
    pdf.on('error', reject);
  });

  // Content origin (letterhead space on first page)
  let cursorY = margin + letterhead;

  // ----------------------------- Header band / branding -----------------------------
  if (template.band) {
    if (letterhead > 0) {
      const rectY = margin;
      pdf.save().rect(margin, rectY, innerWidth, 0).restore();
    }
    const bandHeight = compact ? 58 : 70;
    pdf.save().rect(margin, margin, innerWidth, bandHeight).fill(template.bandColor).restore();
    let bandTextY = margin + 14;
    if (company.logo_path && fs.existsSync(company.logo_path)) {
      try {
        pdf.image(company.logo_path, margin + 14, margin + 12, { fit: [110, bandHeight - 24] });
      } catch {
        // ignore invalid logo
      }
    }
    const leftX = margin + (company.logo_path && fs.existsSync(company.logo_path) ? 134 : 16);
    setFont(baseFont + 5, true);
    pdf.fillColor(template.titleColor).text(safeText(company.name), leftX, bandTextY, {
      width: innerWidth * 0.55 - (leftX - margin),
      ellipsis: true,
    });
    bandTextY += baseFont + 7;
    setFont(baseFont - 1.5, false);
    pdf.fillColor('#CBD5E1').text(companyLines(company).slice(0, 2).join(' | '), leftX, bandTextY, {
      width: innerWidth * 0.55,
      ellipsis: true,
    });
    setFont(baseFont + 5, true);
    pdf.fillColor(template.titleColor).text(title, margin + innerWidth * 0.6, margin + 14, {
      width: innerWidth * 0.4 - 16,
      align: 'right',
    });
    setFont(baseFont - 0.5, false);
    pdf.fillColor('#E2E8F0').text(`# ${number ?? 'DRAFT'}`, margin + innerWidth * 0.6, margin + 14 + baseFont + 8, {
      width: innerWidth * 0.4 - 16,
      align: 'right',
    });
    if (template.accent && template.key === 'executive') {
      // kept for template visual identity (accent line under band)
    }
    cursorY = margin + bandHeight + 14;
  } else {
    let topY = margin + letterhead;
    if (company.logo_path && fs.existsSync(company.logo_path)) {
      try {
        pdf.image(company.logo_path, margin, topY, { fit: [120, 46] });
        topY += 52;
      } catch {
        // ignore
      }
    }
    setFont(baseFont + (compact ? 3 : 5), true);
    pdf.fillColor(template.accent).text(safeText(company.name), margin, topY, { width: innerWidth * 0.58 });
    topY += baseFont + 6;
    setFont(baseFont - 1.5, false);
    pdf.fillColor('#334155');
    for (const line of companyLines(company).slice(0, 5)) {
      pdf.text(line, margin, topY, { width: innerWidth * 0.58 });
      topY += baseFont + 1.5;
    }
    setFont(baseFont + (compact ? 5 : 9), true);
    pdf.fillColor(template.titleColor).text(title, margin + innerWidth * 0.6, margin + letterhead, {
      width: innerWidth * 0.4,
      align: 'right',
    });
    setFont(baseFont, true);
    pdf.fillColor('#111827').text(`# ${number ?? 'DRAFT'}`, margin + innerWidth * 0.6, margin + letterhead + baseFont + 10, {
      width: innerWidth * 0.4,
      align: 'right',
    });
    setFont(baseFont - 1.5, false);
    pdf.fillColor('#475569');
    let metaY = margin + letterhead + baseFont * 2 + 18;
    const metaLines = [
      `Date: ${dateText(docData.issueDate)}`,
      docType === 'quotation' ? `Valid Until: ${dateText(docData.validUntil)}` : `Due Date: ${dateText(docData.dueDate)}`,
      `Currency: ${currency}`,
    ];
    for (const line of metaLines) {
      pdf.text(line, margin + innerWidth * 0.6, metaY, { width: innerWidth * 0.4, align: 'right' });
      metaY += baseFont + 2;
    }
    cursorY = Math.max(topY, metaY) + 10;
    if (template.accent && !template.thin) {
      pdf.save().moveTo(margin, cursorY).lineTo(margin + innerWidth, cursorY).lineWidth(1.2).strokeColor(template.accent).stroke().restore();
      cursorY += 10;
    }
  }

  // ----------------------------- Bill To / meta boxes -----------------------------
  const boxTop = cursorY;
  const leftWidth = innerWidth * 0.56;
  setFont(baseFont - 2, true);
  pdf.fillColor('#64748B').text(docType === 'quotation' ? 'PREPARED FOR' : 'BILL TO', margin, boxTop, { width: leftWidth });
  let by = boxTop + baseFont + 2;
  setFont(baseFont + 1, true);
  pdf.fillColor('#0F172A').text(safeText(customer.name), margin, by, { width: leftWidth });
  by += baseFont + 4;
  setFont(baseFont - 1, false);
  pdf.fillColor('#334155');
  for (const line of customerLines(customer)) {
    if (by > boxTop + 90) break;
    pdf.text(line, margin, by, { width: leftWidth });
    by += baseFont + 1.5;
  }

  const rightX = margin + innerWidth * 0.62;
  const rightWidth = innerWidth * 0.38;
  let ry = boxTop;
  const metaRows =
    docType === 'quotation'
      ? [
          ['Quotation No.', number ?? 'DRAFT'],
          ['Date', dateText(docData.issueDate)],
          ['Valid Until', dateText(docData.validUntil)],
          ['Place of Supply', docData.placeOfSupply || '-'],
        ]
      : [
          ['Invoice No.', number ?? 'DRAFT'],
          ['Invoice Date', dateText(docData.issueDate)],
          ['Due Date', dateText(docData.dueDate)],
          ['Place of Supply', docData.placeOfSupply || '-'],
          ...(docData.reverseCharge ? [['Reverse Charge', 'Yes']] : []),
        ];
  setFont(baseFont - 1, false);
  for (const [label, value] of metaRows) {
    pdf.fillColor('#64748B').text(label, rightX, ry, { width: rightWidth * 0.48 });
    pdf.fillColor('#0F172A').text(safeText(value), rightX + rightWidth * 0.48, ry, {
      width: rightWidth * 0.52,
      align: 'right',
    });
    ry += baseFont + 3;
  }

  cursorY = Math.max(by, ry) + 12;

  // ----------------------------- Items table -----------------------------
  const columns = [
    { key: 'sn', label: '#', ratio: 0.035, align: 'left' },
    { key: 'desc', label: 'Description', ratio: 0.335, align: 'left' },
    { key: 'qty', label: 'Qty', ratio: 0.08, align: 'right' },
    { key: 'rate', label: 'Rate', ratio: 0.11, align: 'right' },
    { key: 'disc', label: 'Discount', ratio: 0.085, align: 'right' },
    { key: 'taxable', label: 'Taxable', ratio: 0.12, align: 'right' },
    { key: 'tax', label: 'Tax', ratio: 0.1, align: 'right' },
    { key: 'amount', label: 'Amount', ratio: 0.125, align: 'right' },
  ].map((col) => ({ ...col, width: innerWidth * col.ratio }));
  columns[columns.length - 1].width =
    innerWidth - columns.slice(0, -1).reduce((acc, col) => acc + col.width, 0);

  const headerHeight = baseFont + pad * 2 + 2;
  const bottomReserved = 96;

  const drawTableHeader = () => {
    if (template.tableHeaderFill) {
      pdf.save().rect(margin, cursorY, innerWidth, headerHeight).fill(template.tableHeaderFill).restore();
    }
    setFont(baseFont - 1, true);
    pdf.fillColor(template.tableHeaderText || '#111827');
    let x = margin;
    for (const col of columns) {
      pdf.text(col.label, x + 4, cursorY + pad + 1, {
        width: col.width - 8,
        align: col.align,
        lineBreak: false,
        ellipsis: true,
      });
      x += col.width;
    }
    cursorY += headerHeight;
    if (!template.tableHeaderFill) {
      pdf.save().moveTo(margin, cursorY).lineTo(margin + innerWidth, cursorY).lineWidth(0.8).strokeColor(template.accent).stroke().restore();
    }
  };

  drawTableHeader();

  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    const descLines = [safeText(item.name)];
    const subParts = [];
    if (item.description) subParts.push(safeText(item.description));
    const metaParts = [];
    if (item.hsnSac) metaParts.push(`HSN/SAC: ${item.hsnSac}`);
    if (item.sku) metaParts.push(`SKU: ${item.sku}`);
    setFont(baseFont - 1, false);
    const descText = [descLines[0], ...subParts, metaParts.join(' | ')].filter(Boolean).join('\n');
    const descHeight = pdf.heightOfString(descText, { width: columns[1].width - 8, lineGap: 1 });
    const rowHeight = Math.max(baseFont + pad * 2 + 2, descHeight + pad * 2 + 2);

    if (cursorY + rowHeight > pageHeight - margin - bottomReserved) {
      pdf.addPage({ size: [pageWidth, pageHeight], margin });
      cursorY = margin;
      drawTableHeader();
    }

    // zebra / grid borders
    if (template.grid || (index % 2 === 1 && !template.thin)) {
      if (template.grid) {
        pdf.save().rect(margin, cursorY, innerWidth, rowHeight).lineWidth(0.5).strokeColor(template.rowLine).stroke().restore();
      } else {
        pdf.save().rect(margin, cursorY, innerWidth, rowHeight).fill('#F8FAFC').restore();
      }
    }

    const discount = D(item.discountAmount ?? 0);
    const values = {
      sn: String(index + 1),
      qty: `${D(item.quantity).toNumber()}${item.unit ? ` ${item.unit}` : ''}`,
      rate: formatMoney(item.rate, currency),
      disc: discount.gt(0) ? `-${formatMoney(discount, currency)}` : '-',
      taxable: formatMoney(item.taxableValue, currency),
      tax: D(item.taxAmount ?? 0).gt(0) ? `${formatMoney(item.taxAmount, currency)}\n(${D(item.taxRate).toNumber()}%)` : '-',
      amount: formatMoney(item.lineTotal, currency),
    };
    let x = margin;
    for (const col of columns) {
      setFont(baseFont - 1, col.key === 'amount' || col.key === 'desc');
      pdf.fillColor('#0F172A');
      if (col.key === 'desc') {
        pdf.text(safeText(item.name), x + 4, cursorY + pad, { width: col.width - 8 });
        let detailY = cursorY + pad + baseFont + 1;
        setFont(baseFont - 2, false);
        pdf.fillColor('#64748B');
        if (item.description) {
          pdf.text(safeText(item.description), x + 4, detailY, { width: col.width - 8 });
          detailY += pdf.heightOfString(safeText(item.description), { width: col.width - 8 }) + 1;
        }
        if (metaParts.length > 0) {
          pdf.text(metaParts.join(' | '), x + 4, detailY, { width: col.width - 8 });
        }
      } else {
        pdf.text(values[col.key], x + 4, cursorY + pad, {
          width: col.width - 8,
          align: col.align,
        });
      }
      x += col.width;
    }
    if (template.grid) {
      // vertical grid lines
      pdf.save().lineWidth(0.5).strokeColor(template.rowLine);
      let vx = margin;
      for (const col of columns) {
        pdf.moveTo(vx, cursorY).lineTo(vx, cursorY + rowHeight).stroke();
        vx += col.width;
      }
      pdf.restore();
    } else {
      pdf.save().moveTo(margin, cursorY + rowHeight).lineTo(margin + innerWidth, cursorY + rowHeight).lineWidth(0.4).strokeColor(template.rowLine).stroke().restore();
    }
    cursorY += rowHeight;
  }

  // Charges rows
  for (const charge of charges) {
    const label = safeText(charge.name) + (D(charge.taxRate).gt(0) ? ` (incl. ${D(charge.taxRate).toNumber()}% tax)` : '');
    setFont(baseFont - 1, false);
    pdf.fillColor('#0F172A').text(label, margin + 4, cursorY + pad, { width: innerWidth * 0.6 });
    pdf.text(formatMoney(charge.total, currency), margin + innerWidth - 140, cursorY + pad, { width: 136, align: 'right' });
    cursorY += baseFont + pad * 2;
  }

  cursorY += 12;
  if (cursorY > pageHeight - margin - 170) {
    pdf.addPage({ size: [pageWidth, pageHeight], margin });
    cursorY = margin;
  }

  // ----------------------------- Totals -----------------------------
  const totalsWidth = Math.min(270, innerWidth);
  const totalsX = margin + innerWidth - totalsWidth;
  let ty = cursorY;
  const totalsRows = [];
  totalsRows.push(['Subtotal', formatMoney(docData.subtotal, currency)]);
  if (D(docData.discountTotal).gt(0)) totalsRows.push(['Discount', `-${formatMoney(docData.discountTotal, currency)}`]);
  totalsRows.push(['Taxable Value', formatMoney(docData.taxableTotal, currency)]);
  if (D(docData.cgstTotal).gt(0)) totalsRows.push(['CGST', formatMoney(docData.cgstTotal, currency)]);
  if (D(docData.sgstTotal).gt(0)) totalsRows.push(['SGST', formatMoney(docData.sgstTotal, currency)]);
  if (D(docData.igstTotal).gt(0)) totalsRows.push(['IGST', formatMoney(docData.igstTotal, currency)]);
  if (D(docData.cessTotal).gt(0)) totalsRows.push(['Cess', formatMoney(docData.cessTotal, currency)]);
  if (D(docData.chargesBaseTotal ?? docData.chargesTotal).gt(0)) totalsRows.push(['Charges', formatMoney(D(docData.chargesBaseTotal ?? docData.chargesTotal).plus(docData.chargesTaxTotal ?? 0), currency)]);
  if (!D(docData.roundOff).isZero()) totalsRows.push(['Round Off', formatMoney(docData.roundOff, currency)]);

  const lineH = baseFont + 7;
  const totalsBoxHeight = totalsRows.length * lineH + lineH + 16;
  if (template.boxedTotals) {
    pdf.save()
      .roundedRect(totalsX - 10, ty - 6, totalsWidth + 10, totalsBoxHeight, 4)
      .lineWidth(0.6)
      .strokeColor(template.rowLine)
      .stroke()
      .restore();
  }
  setFont(baseFont - 1, false);
  for (const [label, value] of totalsRows) {
    pdf.fillColor('#475569').text(label, totalsX, ty, { width: totalsWidth * 0.5 });
    pdf.fillColor('#0F172A').text(value, totalsX + totalsWidth * 0.5, ty, { width: totalsWidth * 0.5, align: 'right' });
    ty += lineH;
  }
  pdf.save().moveTo(totalsX, ty + 1).lineTo(totalsX + totalsWidth, ty + 1).lineWidth(0.8).strokeColor(template.accent).stroke().restore();
  ty += 7;
  setFont(baseFont + 2, true);
  pdf.fillColor('#0F172A');
  const grandLabel = docType === 'quotation' ? 'Quotation Total' : 'Grand Total';
  pdf.text(grandLabel, totalsX, ty, { width: totalsWidth * 0.5 });
  pdf.text(formatMoney(docData.grandTotal, currency), totalsX + totalsWidth * 0.5, ty, {
    width: totalsWidth * 0.5,
    align: 'right',
  });
  ty += lineH + 2;

  if (docType === 'invoice') {
    const paid = D(docData.amountPaid ?? 0);
    const balance = D(docData.balanceDue ?? 0);
    const writtenOff = D(docData.amountWrittenOff ?? 0);
    setFont(baseFont - 1, false);
    pdf.fillColor('#475569').text('Amount Paid', totalsX, ty, { width: totalsWidth * 0.5 });
    pdf.fillColor('#0F172A').text(formatMoney(paid, currency), totalsX + totalsWidth * 0.5, ty, { width: totalsWidth * 0.5, align: 'right' });
    ty += lineH;
    if (writtenOff.gt(0)) {
      pdf.fillColor('#475569').text('Written Off', totalsX, ty, { width: totalsWidth * 0.5 });
      pdf.fillColor('#0F172A').text(formatMoney(writtenOff, currency), totalsX + totalsWidth * 0.5, ty, { width: totalsWidth * 0.5, align: 'right' });
      ty += lineH;
    }
    setFont(baseFont, true);
    const dueColor = balance.gt(0) ? '#B91C1C' : '#15803D';
    pdf.fillColor('#0F172A').text('Amount Due', totalsX, ty, { width: totalsWidth * 0.5 });
    pdf.fillColor(dueColor).text(formatMoney(balance, currency), totalsX + totalsWidth * 0.5, ty, { width: totalsWidth * 0.5, align: 'right' });
    ty += lineH;
  }

  // ----------------------------- Left column: words, notes, tax summary -----------------------------
  const leftColWidth = innerWidth - totalsWidth - 20;
  let ly = cursorY - 4;
  setFont(baseFont - 1.5, true);
  pdf.fillColor('#64748B').text('Amount in Words', margin, ly, { width: leftColWidth });
  ly += baseFont + 2;
  setFont(baseFont - 1, false);
  pdf.fillColor('#0F172A').text(
    amountInWords(docData.grandTotal, { currencyCode: currency }),
    margin,
    ly,
    { width: leftColWidth },
  );
  ly += pdf.heightOfString(amountInWords(docData.grandTotal, { currencyCode: currency }), { width: leftColWidth }) + 10;

  if (docData.notes) {
    setFont(baseFont - 1.5, true);
    pdf.fillColor('#64748B').text('Notes', margin, ly, { width: leftColWidth });
    ly += baseFont + 2;
    setFont(baseFont - 1, false);
    pdf.fillColor('#334155').text(safeText(docData.notes), margin, ly, { width: leftColWidth });
    ly += pdf.heightOfString(safeText(docData.notes), { width: leftColWidth }) + 8;
  }
  if (docData.terms) {
    setFont(baseFont - 1.5, true);
    pdf.fillColor('#64748B').text('Terms & Conditions', margin, ly, { width: leftColWidth });
    ly += baseFont + 2;
    setFont(baseFont - 1, false);
    pdf.fillColor('#475569').text(safeText(docData.terms), margin, ly, { width: leftColWidth });
    ly += pdf.heightOfString(safeText(docData.terms), { width: leftColWidth }) + 8;
  }

  let bottomY = Math.max(ty, ly);

  // PAID IN FULL stamp
  const isFullyPaid =
    docType === 'invoice' &&
    (docData.status === 'paid' || (D(docData.amountPaid ?? 0).gt(0) && D(docData.balanceDue ?? 0).lte(0)));
  if (isFullyPaid && docData.status !== 'draft') {
    const stampW = 132;
    const stampH = 42;
    const stampX = margin + innerWidth - stampW - 14;
    const stampY = bottomY + 12;
    pdf.save()
      .translate(stampX + stampW / 2, stampY + stampH / 2)
      .rotate(-8)
      .lineWidth(2)
      .strokeColor('#15803D')
      .roundedRect(-stampW / 2, -stampH / 2, stampW, stampH, 4)
      .stroke()
      .restore();
    pdf.save()
      .translate(stampX + stampW / 2, stampY + stampH / 2)
      .rotate(-8)
      .font(hasCustomFonts ? 'bold' : 'Helvetica-Bold')
      .fontSize(baseFont + 4)
      .fillColor('#15803D')
      .text('PAID IN FULL', -stampW / 2, -stampH / 2 + 12, { width: stampW, align: 'center' })
      .restore();
  }

  if (docType === 'quotation') {
    const qy = bottomY + 14;
    setFont(baseFont - 2, false);
    pdf.fillColor('#64748B').text('This is a quotation, not a tax invoice.', margin, qy);
  }

  if (payments.length > 0 && docType === 'invoice') {
    // Payment history stays on a new page if there is not enough room.
    if (bottomY + 30 > pageHeight - margin - 40) {
      pdf.addPage({ size: [pageWidth, pageHeight], margin });
      ly = margin;
    } else {
      ly = bottomY + 16;
    }
    let py = ly + 4;
    setFont(baseFont - 1.5, true);
    pdf.fillColor('#64748B').text('PAYMENT HISTORY', margin, ly);
    py = ly + baseFont + 4;
    setFont(baseFont - 1.5, false);
    for (const payment of payments) {
      pdf.fillColor('#334155').text(
        `${dateText(payment.paymentDate ?? payment.payment_date)} · ${safeText(payment.paymentNumber ?? payment.payment_number)} · ${safeText(payment.method).replace('_', ' ')} · ${formatMoney(payment.allocatedAmount ?? payment.allocated_amount ?? payment.amount, currency)}`,
        margin,
        py,
      );
      py += baseFont + 3;
    }
    bottomY = py;
  }

  // ----------------------------- Footer on all pages -----------------------------
  const range = pdf.bufferedPageRange();
  for (let i = 0; i < range.count; i += 1) {
    pdf.switchToPage(range.start + i);
    const footerY = pageHeight - margin + 6;
    pdf.save().moveTo(margin, footerY - 4).lineTo(margin + innerWidth, footerY - 4).lineWidth(0.4).strokeColor('#CBD5E1').stroke().restore();
    setFont(baseFont - 2.5, false);
    pdf.fillColor('#64748B').text(
      `Generated offline by PayMe · Page ${i + 1} of ${range.count}`,
      margin,
      footerY,
      { width: innerWidth * 0.72, lineBreak: false, ellipsis: true },
    );
    if (fs.existsSync(DEV_LOGO_PATH)) {
      try {
        pdf.image(DEV_LOGO_PATH, margin + innerWidth - 52, footerY - 2, { fit: [52, 13] });
      } catch {
        // ignore logo failure
      }
    }
    pdf.fillColor('#64748B').text('Developed by hariDevX', margin + innerWidth - 160, footerY, {
      width: 158,
      align: 'right',
      lineBreak: false,
      visible: false,
    });
  }

  pdf.end();
  return finished;
}

export function renderPaymentReceipt({ company, customer, payment, allocations = [], options = {} }) {
  const pageWidth = PAGE_SIZES.A4[0];
  const pageHeight = PAGE_SIZES.A4[1];
  const margin = Math.max(24, Number(options.margin ?? 42));
  const innerWidth = pageWidth - margin * 2;
  const currency = payment.currencyCode || company.currency_code || 'INR';
  const pdf = new PDFDocument({
    size: [pageWidth, pageHeight],
    margin,
    bufferPages: true,
    info: { Title: `Payment Receipt ${payment.paymentNumber}`, Author: company.name || 'PayMe', Creator: 'PayMe' },
  });
  try {
    pdf.registerFont('body', REGULAR_FONT);
    pdf.registerFont('bold', BOLD_FONT);
  } catch {
    // fallback
  }
  const hasCustomFonts = Boolean(pdf._fontFamilies?.body);
  const setFont = (size, bold = false) =>
    pdf.font(hasCustomFonts ? (bold ? 'bold' : 'body') : bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size);

  const chunks = [];
  pdf.on('data', (chunk) => chunks.push(chunk));
  const finished = new Promise((resolve, reject) => {
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
    pdf.on('error', reject);
  });

  let y = margin;
  pdf.save().rect(margin, y, innerWidth, 64).fill('#0F172A').restore();
  setFont(16, true);
  pdf.fillColor('#FFFFFF').text(safeText(company.name), margin + 16, y + 14, { width: innerWidth * 0.55, ellipsis: true });
  setFont(9, false);
  pdf.fillColor('#CBD5E1').text(companyLines(company).slice(0, 2).join(' | '), margin + 16, y + 38, { width: innerWidth * 0.55 });
  setFont(16, true);
  pdf.fillColor('#FFFFFF').text('PAYMENT RECEIPT', margin + innerWidth * 0.55, y + 14, { width: innerWidth * 0.45 - 16, align: 'right' });
  setFont(9, false);
  pdf.fillColor('#E2E8F0').text(`# ${payment.paymentNumber}`, margin + innerWidth * 0.55, y + 38, { width: innerWidth * 0.45 - 16, align: 'right' });
  y += 86;

  setFont(9, true);
  pdf.fillColor('#64748B').text('RECEIVED FROM', margin, y);
  y += 14;
  setFont(12, true);
  pdf.fillColor('#0F172A').text(safeText(customer.name), margin, y, { width: innerWidth * 0.55 });
  y += 18;
  setFont(9, false);
  pdf.fillColor('#334155');
  for (const line of customerLines(customer).slice(0, 4)) {
    pdf.text(line, margin, y, { width: innerWidth * 0.55 });
    y += 12;
  }

  const rx = margin + innerWidth * 0.62;
  const rw = innerWidth * 0.38;
  let ry = margin + 86;
  const meta = [
    ['Receipt No.', payment.paymentNumber],
    ['Payment Date', dateText(payment.paymentDate)],
    ['Method', safeText(payment.method).replace('_', ' ')],
    ['Reference', payment.reference || '-'],
    ['Status', payment.status === 'void' ? 'VOID' : 'Completed'],
  ];
  setFont(9, false);
  for (const [label, value] of meta) {
    pdf.fillColor('#64748B').text(label, rx, ry, { width: rw * 0.45 });
    pdf.fillColor('#0F172A').text(safeText(value), rx + rw * 0.45, ry, { width: rw * 0.55, align: 'right' });
    ry += 15;
  }
  y = Math.max(y, ry) + 14;

  pdf.save().rect(margin, y, innerWidth, 58).fill('#F1F5F9').strokeColor('#CBD5E1').lineWidth(0.6).stroke().restore();
  setFont(9, false);
  pdf.fillColor('#64748B').text('AMOUNT RECEIVED', margin + 14, y + 10);
  setFont(20, true);
  pdf.fillColor('#15803D').text(formatMoney(payment.amount, currency), margin + 14, y + 25, { width: innerWidth - 28 });
  y += 76;

  setFont(9, false);
  pdf.fillColor('#334155').text(amountInWords(payment.amount, { currencyCode: currency }), margin, y, { width: innerWidth });
  y += 26;

  if (allocations.length > 0) {
    setFont(10, true);
    pdf.fillColor('#0F172A').text('Applied to invoices', margin, y);
    y += 18;
    pdf.save().rect(margin, y, innerWidth, 22).fill('#1E293B').restore();
    setFont(8.5, true);
    pdf.fillColor('#FFFFFF').text('Invoice', margin + 8, y + 6).text('Allocated Amount', margin + innerWidth - 160, y + 6, { width: 152, align: 'right' });
    y += 22;
    setFont(9, false);
    for (const alloc of allocations) {
      pdf.fillColor('#0F172A').text(safeText(alloc.invoiceNumber), margin + 8, y + 6, { width: innerWidth * 0.5 });
      pdf.text(formatMoney(alloc.amount, currency), margin + innerWidth - 160, y + 6, { width: 152, align: 'right' });
      pdf.save().moveTo(margin, y + 22).lineTo(margin + innerWidth, y + 22).lineWidth(0.4).strokeColor('#CBD5E1').stroke().restore();
      y += 22;
    }
    const allocatedTotal = allocations.reduce((acc, alloc) => acc.plus(D(alloc.amount)), D(0));
    const unallocated = D(payment.amount).minus(allocatedTotal);
    setFont(9, true);
    pdf.fillColor('#0F172A').text('Allocated Total', margin + 8, y + 8)
      .text(formatMoney(allocatedTotal, currency), margin + innerWidth - 160, y + 8, { width: 152, align: 'right' });
    y += 22;
    if (unallocated.gt(0)) {
      pdf.fillColor('#475569').text('Unallocated (advance)', margin + 8, y + 6)
        .text(formatMoney(unallocated, currency), margin + innerWidth - 160, y + 6, { width: 152, align: 'right' });
      y += 22;
    }
  }

  if (payment.notes) {
    setFont(9, true);
    pdf.fillColor('#64748B').text('Notes', margin, y + 8);
    setFont(9, false);
    pdf.fillColor('#334155').text(safeText(payment.notes), margin, y + 22, { width: innerWidth });
  }

  const sigY = pageHeight - margin - 64;
  pdf.save().moveTo(margin + innerWidth - 190, sigY).lineTo(margin + innerWidth, sigY).lineWidth(0.6).strokeColor('#64748B').stroke().restore();
  setFont(9, false);
  pdf.fillColor('#64748B').text('Authorised Signatory', margin + innerWidth - 190, sigY + 6, { width: 190, align: 'center' });
  setFont(8, false);
  pdf.fillColor('#94A3B8').text(`Generated offline by PayMe · ${company.name}`, margin, pageHeight - margin + 10);

  pdf.end();
  return finished;
}
