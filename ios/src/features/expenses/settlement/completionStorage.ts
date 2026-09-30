import Storage from 'expo-sqlite/kv-store';

const key = (settlementId: string) => `settlement-completed:${settlementId}`;

export async function loadCompletedTransfers(settlementId: string): Promise<string[]> {
  const raw = await Storage.getItem(key(settlementId));
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function saveCompletedTransfers(settlementId: string, ids: string[]): Promise<void> {
  await Storage.setItem(key(settlementId), JSON.stringify(ids));
}
