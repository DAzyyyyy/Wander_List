import { getLocales } from 'expo-localization';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { languageStorage } from './storage';
import { currentLanguage, setCurrentLanguage } from './runtime';
import { translateText, type AppLanguage } from './translate';

export type { AppLanguage } from './translate';

type LanguageContextValue = {
  language: AppLanguage;
  locale: 'zh-CN' | 'en-US';
  setLanguage: (language: AppLanguage) => Promise<void>;
  t: (source: string) => string;
};

function deviceLanguage(): AppLanguage {
  return getLocales()[0]?.languageCode === 'zh' ? 'zh' : 'en';
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

setCurrentLanguage(deviceLanguage());

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<AppLanguage>(currentLanguage());

  useEffect(() => {
    void languageStorage.get().then((stored) => {
      if (stored !== 'zh' && stored !== 'en') return;
      setCurrentLanguage(stored);
      setLanguageState(stored);
    });
  }, []);

  const setLanguage = useCallback(async (next: AppLanguage) => {
    setCurrentLanguage(next);
    setLanguageState(next);
    await languageStorage.set(next);
  }, []);

  const value = useMemo<LanguageContextValue>(() => ({
    language,
    locale: language === 'zh' ? 'zh-CN' : 'en-US',
    setLanguage,
    t: (source) => translateText(source, language),
  }), [language, setLanguage]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useI18n(): LanguageContextValue {
  const value = useContext(LanguageContext);
  if (!value) throw new Error('useI18n must be used inside LanguageProvider');
  return value;
}

export { currentLanguage } from './runtime';
