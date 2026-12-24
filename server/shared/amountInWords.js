import { D } from './money.js';

const ONES = [
  'Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
  'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

const CURRENCY_WORDS = {
  INR: ['Rupees', 'Paise'],
  NPR: ['Nepalese Rupees', 'Paisa'],
  USD: ['Dollars', 'Cents'],
  EUR: ['Euros', 'Cents'],
  GBP: ['Pounds', 'Pence'],
  AUD: ['Australian Dollars', 'Cents'],
  CAD: ['Canadian Dollars', 'Cents'],
  SGD: ['Singapore Dollars', 'Cents'],
  AED: ['UAE Dirhams', 'Fils'],
  SAR: ['Saudi Riyals', 'Halalas'],
  JPY: ['Yen', 'Sen'],
  CNY: ['Yuan', 'Fen'],
  BDT: ['Taka', 'Paisa'],
  PKR: ['Pakistani Rupees', 'Paisa'],
  LKR: ['Sri Lankan Rupees', 'Cents'],
  ZAR: ['Rand', 'Cents'],
  MYR: ['Ringgit', 'Sen'],
  THB: ['Baht', 'Satang'],
  IDR: ['Rupiah', 'Sen'],
  CHF: ['Swiss Francs', 'Rappen'],
};

function twoDigits(n) {
  if (n < 20) return ONES[n];
  const tens = Math.floor(n / 10);
  const ones = n % 10;
  return `${TENS[tens]}${ones ? ` ${ONES[ones]}` : ''}`;
}

function threeDigits(n) {
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  const parts = [];
  if (hundreds > 0) parts.push(`${ONES[hundreds]} Hundred`);
  if (rest > 0) parts.push(twoDigits(rest));
  return parts.join(' ');
}

function integerToWordsIndian(n) {
  if (n === 0) return 'Zero';
  const crore = Math.floor(n / 10000000);
  const lakh = Math.floor((n % 10000000) / 100000);
  const thousand = Math.floor((n % 100000) / 1000);
  const hundreds = n % 1000;
  const parts = [];
  if (crore > 0) parts.push(`${integerToWordsIndian(crore)} Crore`);
  if (lakh > 0) parts.push(`${threeDigits(lakh)} Lakh`);
  if (thousand > 0) parts.push(`${threeDigits(thousand)} Thousand`);
  if (hundreds > 0) parts.push(threeDigits(hundreds));
  return parts.join(' ');
}

function integerToWordsInternational(n) {
  if (n === 0) return 'Zero';
  const units = [
    [1_000_000_000_000, 'Trillion'],
    [1_000_000_000, 'Billion'],
    [1_000_000, 'Million'],
    [1_000, 'Thousand'],
  ];
  const parts = [];
  let remaining = n;
  for (const [value, label] of units) {
    if (remaining >= value) {
      const count = Math.floor(remaining / value);
      parts.push(`${integerToWordsInternational(count)} ${label}`);
      remaining %= value;
    }
  }
  if (remaining > 0) parts.push(threeDigits(remaining));
  return parts.join(' ');
}

export function amountInWords(amount, { currencyCode = 'INR', currencyName, minorName } = {}) {
  const rounded = D(amount).toDecimalPlaces(2, 4);
  const negative = rounded.isNegative();
  const abs = rounded.abs();
  const integer = abs.floor().toNumber();
  const fraction = abs.minus(abs.floor()).times(100).toDecimalPlaces(0, 4).toNumber();
  const code = String(currencyCode).toUpperCase();
  const [defaultMajor, defaultMinor] = CURRENCY_WORDS[code] ?? [code, 'Cents'];
  const major = currencyName || defaultMajor;
  const minor = minorName || defaultMinor;
  const indian = code === 'INR' || code === 'NPR' || code === 'PKR' || code === 'BDT' || code === 'LKR';
  const toWords = indian ? integerToWordsIndian : integerToWordsInternational;
  const majorWords = `${major} ${toWords(integer)}`;
  const parts = [majorWords];
  if (fraction > 0) parts.push(`${minor} ${twoDigits(fraction)}`);
  return `${negative ? 'Minus ' : ''}${parts.join(' and ')} Only`;
}
