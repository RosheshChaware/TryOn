import { describe, expect, test } from 'vitest';
import { formatDuration, formatPrice } from './format.js';

describe('formatPrice', () => {
  test('formats INR without decimals', () => {
    expect(formatPrice({ amount: 1799, currency: 'INR' })).toBe('₹1,799');
  });
  test('handles missing price', () => {
    expect(formatPrice(null)).toBe('');
  });
});

describe('formatDuration', () => {
  test('m:ss', () => {
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(75.9)).toBe('1:15');
  });
});
