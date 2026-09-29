import { describe, expect, it } from 'vitest';
import { formatCents, parseAmountToCents } from './amount';

describe('parseAmountToCents', () => {
  it.each([
    ['1', 100],
    ['12.3', 1230],
    ['12.34', 1234],
    ['1,234.56', 123456],
  ])('parses %s without floating point math', (raw, expected) => {
    expect(parseAmountToCents(raw)).toBe(expected);
  });

  it.each(['', '0', '0.00', '.5', '1.234', '-1', 'abc'])('rejects %s', (raw) => {
    expect(parseAmountToCents(raw)).toBeNull();
  });
});

it('formats cents consistently', () => {
  expect(formatCents(1234)).toBe('¥12.34');
});
