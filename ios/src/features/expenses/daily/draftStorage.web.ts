import type { ExpenseDraft } from './types';

function key(tripId: string, date: string): string {
  return `expense-drafts:${tripId}:${date}`;
}

export async function loadExpenseDrafts(tripId: string, date: string): Promise<ExpenseDraft[]> {
  const raw = localStorage.getItem(key(tripId, date));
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
  const storageKey = key(tripId, date);
  if (drafts.length === 0) localStorage.removeItem(storageKey);
  else localStorage.setItem(storageKey, JSON.stringify(drafts));
}
