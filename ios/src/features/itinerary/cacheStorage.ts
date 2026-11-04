// 离线缓存的底层存储：原生端用 expo-sqlite 的 kv-store。web 端见 cacheStorage.web.ts（web 上不能 import expo-sqlite）。
import Storage from 'expo-sqlite/kv-store';

export const cacheStorage = {
  getItem: (key: string): Promise<string | null> => Storage.getItem(key),
  setItem: (key: string, value: string): Promise<void> => Storage.setItem(key, value),
  removeItem: (key: string): Promise<void> => Storage.removeItem(key),
};
