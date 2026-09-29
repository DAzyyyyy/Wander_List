import Storage from 'expo-sqlite/kv-store';
import type { ExpenseDraft } from './types';

function key(tripId: string, date: string): string {
  return `expense-drafts:${tripId}:${date}`;
}

export async function loadExpenseDrafts(tripId: string, date: string): Promise<ExpenseDraft[]> {
  const raw = await Storage.getItem(key(tripId, date));
  if (!raw) return [];
  try {
    const value = JSON.parse(raw);
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

export async function saveExpenseDrafts(
  tripId: string,
  date: string,
  drafts: ExpenseDraft[],
): Promise<void> {
  if (drafts.length === 0) {
    await Storage.removeItem(key(tripId, date));
    return;
  }
  await Storage.setItem(key(tripId, date), JSON.stringify(drafts));
}
