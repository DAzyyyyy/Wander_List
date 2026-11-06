import { describe, expect, it } from 'vitest';
import { ACTION_LABEL, canEditCard, menuActions, replanErrorOverride } from './editable';

describe('canEditCard', () => {
  it('景点要有 poi_id；用餐一定能改；其他不能', () => {
    expect(canEditCard({ kind: 'poi', poi_id: 'p' })).toBe(true);
    expect(canEditCard({ kind: 'poi', poi_id: null })).toBe(false);
    expect(canEditCard({ kind: 'meal', poi_id: null })).toBe(true);
    expect(canEditCard({ kind: 'meal', poi_id: 'r' })).toBe(true);
    expect(canEditCard({ kind: 'transit', poi_id: 'x' })).toBe(false);
    expect(canEditCard({ kind: 'lodging', poi_id: 'x' })).toBe(false);
    expect(canEditCard({ kind: 'free', poi_id: null })).toBe(false);
  });
});

describe('menuActions', () => {
  it('用餐没有「调整时间」', () => {
    expect(menuActions('meal')).toEqual(['replace', 'remove']);
    expect(menuActions('poi')).toEqual(['replace', 'shift_time', 'remove']);
  });
  it('用餐叫「换一家」', () => {
    expect(ACTION_LABEL.replace('meal')).toBe('换一家');
    expect(ACTION_LABEL.replace('poi')).toBe('换一个');
  });
});

describe('replanErrorOverride', () => {
  it('shift_time 撞 DAY_FULL', () => {
    expect(replanErrorOverride('shift_time', 'poi', 'DAY_FULL')).toContain('换个时间');
  });
  it('用餐换不到店', () => {
    expect(replanErrorOverride('replace', 'meal', 'NO_ALTERNATIVE')).toContain('餐厅');
    expect(replanErrorOverride('replace', 'poi', 'NO_ALTERNATIVE')).toBeNull();
  });
  it('餐厅榜 insert 撞 DAY_FULL', () => {
    expect(replanErrorOverride('insert', 'restaurant', 'DAY_FULL')).toContain('不营业');
    expect(replanErrorOverride('insert', 'poi', 'DAY_FULL')).toBeNull();
  });
  it('其他情况用通用文案', () => {
    expect(replanErrorOverride('remove', 'meal', 'ITEM_LOCKED')).toBeNull();
  });
});
