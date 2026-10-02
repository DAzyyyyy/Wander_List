const key = (settlementId: string) => `settlement-completed:${settlementId}`;

export async function loadCompletedTransfers(settlementId: string): Promise<string[]> {
  const raw = localStorage.getItem(key(settlementId));
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function saveCompletedTransfers(settlementId: string, ids: string[]): Promise<void> {
  localStorage.setItem(key(settlementId), JSON.stringify(ids));
}
