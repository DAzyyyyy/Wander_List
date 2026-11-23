const KEY = 'wanderlist.language';

export const languageStorage = {
  get: async () => (typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY)),
  set: async (value: string) => {
    if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, value);
  },
};
