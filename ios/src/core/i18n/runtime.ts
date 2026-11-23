import type { AppLanguage } from './translate';

let activeLanguage: AppLanguage = 'zh';

export function currentLanguage(): AppLanguage {
  return activeLanguage;
}

export function setCurrentLanguage(language: AppLanguage): void {
  activeLanguage = language;
}
