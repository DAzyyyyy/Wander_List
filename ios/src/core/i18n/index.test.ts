import { describe, expect, it } from 'vitest';
import { translateText } from './translate';
import { EN_TRANSLATIONS } from './translations.generated';

describe('translateText', () => {
  it('keeps Chinese unchanged in Chinese mode', () => {
    expect(translateText('生成行程', 'zh')).toBe('生成行程');
  });

  it('translates exact UI copy and preserves whitespace', () => {
    expect(translateText(' 生成行程 ', 'en')).toBe(' Generate Itinerary ');
    expect(translateText('天', 'en')).toBe('days');
  });

  it('translates known fragments in runtime messages', () => {
    expect(translateText('今天共 3 笔', 'en')).not.toMatch(/[\u3400-\u9fff]/);
  });

  it('does not leave Chinese characters in the generated English catalog', () => {
    expect(Object.values(EN_TRANSLATIONS).filter((value) => /[\u3400-\u9fff]/.test(value))).toEqual([]);
  });
});
