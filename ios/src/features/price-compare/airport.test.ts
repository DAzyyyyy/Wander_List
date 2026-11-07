import { describe, expect, it } from 'vitest';
import { normalizeAirportCode, validAirportCode } from './airport';

describe('airport code', () => {
  it('normalizes user input to a three-letter IATA code', () => {
    expect(normalizeAirportCode(' j-fk9 ')).toBe('JFK');
    expect(normalizeAirportCode('lhrx')).toBe('LHR');
  });

  it('accepts only complete normalized codes', () => {
    expect(validAirportCode('JFK')).toBe(true);
    expect(validAirportCode('jf')).toBe(false);
    expect(validAirportCode('JFK1')).toBe(false);
  });
});
