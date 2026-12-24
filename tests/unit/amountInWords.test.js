import test from 'node:test';
import assert from 'node:assert/strict';
import { amountInWords } from '../../server/shared/amountInWords.js';

test('INR uses Indian numbering', () => {
  assert.equal(amountInWords('1234567.89', { currencyCode: 'INR' }), 'Rupees Twelve Lakh Thirty Four Thousand Five Hundred Sixty Seven and Paise Eighty Nine Only');
  assert.equal(amountInWords('10000000', { currencyCode: 'INR' }), 'Rupees One Crore Only');
  assert.equal(amountInWords('0', { currencyCode: 'INR' }), 'Rupees Zero Only');
});

test('international currencies use international numbering', () => {
  assert.equal(amountInWords('1234567.5', { currencyCode: 'USD' }), 'Dollars One Million Two Hundred Thirty Four Thousand Five Hundred Sixty Seven and Cents Fifty Only');
  assert.equal(amountInWords('-25.05', { currencyCode: 'EUR' }), 'Minus Euros Twenty Five and Cents Five Only');
});

test('unknown currencies fall back to code', () => {
  assert.equal(amountInWords('10', { currencyCode: 'XYZ' }), 'XYZ Ten Only');
});

test('handles zero decimals and precision rounding', () => {
  assert.equal(amountInWords('10.999', { currencyCode: 'INR' }), 'Rupees Eleven Only');
});
