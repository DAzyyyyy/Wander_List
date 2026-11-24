const KEY = 'wanderlist.community.favorites';

export async function loadCommunityFavorites(): Promise<string[]> {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

export async function saveCommunityFavorites(ids: string[]): Promise<void> {
  localStorage.setItem(KEY, JSON.stringify([...new Set(ids)]));
}
