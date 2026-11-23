import Storage from 'expo-sqlite/kv-store';

export const languageStorage = {
  get: () => Storage.getItem('wanderlist.language'),
  set: (value: string) => Storage.setItem('wanderlist.language', value),
};
