import Storage from 'expo-sqlite/kv-store';
import { normalizeAirportCode, validAirportCode } from './airport';

const KEY = 'price-compare:departure-airport:v1';

export async function getSavedDepartureAirport(): Promise<string | null> {
  const value = normalizeAirportCode((await Storage.getItem(KEY)) ?? '');
  return validAirportCode(value) ? value : null;
}

export async function saveDepartureAirport(value: string): Promise<void> {
  const airport = normalizeAirportCode(value);
  if (!validAirportCode(airport)) return;
  await Storage.setItem(KEY, airport);
}
