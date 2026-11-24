import Storage from 'expo-sqlite/kv-store';

const KEY = 'wanderlist.community.favorites';

export async function loadCommunityFavorites(): Promise<string[]> {
  const raw = await Storage.getItem(KEY);
  if (!raw) return [];
  try {
    const value = JSON.parse(raw);
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

export async function saveCommunityFavorites(ids: string[]): Promise<void> {
  await Storage.setItem(KEY, JSON.stringify([...new Set(ids)]));
}
