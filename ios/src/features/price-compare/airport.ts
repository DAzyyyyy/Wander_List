export function normalizeAirportCode(value: string): string {
  return value.replace(/[^a-z]/gi, '').toUpperCase().slice(0, 3);
}

export function validAirportCode(value: string): boolean {
  return /^[A-Z]{3}$/.test(value);
}
