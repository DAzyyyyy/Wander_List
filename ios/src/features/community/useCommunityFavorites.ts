import { useCallback, useEffect, useState } from 'react';
import { loadCommunityFavorites, saveCommunityFavorites } from './favorites';

export function useCommunityFavorites() {
  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);

  const refresh = useCallback(async () => {
    setFavoriteIds(await loadCommunityFavorites());
    setLoaded(true);
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const toggle = useCallback(async (id: string) => {
    const next = favoriteIds.includes(id)
      ? favoriteIds.filter((item) => item !== id)
      : [...favoriteIds, id];
    await saveCommunityFavorites(next);
    setFavoriteIds(next);
  }, [favoriteIds]);

  return { favoriteIds, loaded, toggle, refresh };
}
