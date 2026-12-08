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

  it('translates the complete invite entry and its accessibility label', () => {
    expect(translateText('有邀请码？加入同行人的行程', 'en')).toBe('Have an invite code? Join a trip');
    expect(translateText('使用邀请码加入行程', 'en')).toBe('Join a trip with an invite code');
    expect(translateText('有邀请码？加入同行人的行程', 'zh')).toBe('有邀请码？加入同行人的行程');
  });

  it('translates the invite entry and QR scanner flow', () => {
    const inputs = ['行程邀请码', '加入同行旅程', '向创建者索取 6 位邀请码', '加入行程', '正在加入…', '扫码加入', '需要相机权限', '授权相机才能扫描同行人分享的邀请码二维码。', '允许访问相机', '把邀请码二维码对准框内'];
    for (const input of inputs) expect(translateText(input, 'en')).not.toMatch(/[\u3400-\u9fff]/);
    expect(translateText('扫码加入', 'en')).toBe('Scan QR code');
  });

  it('translates known fragments in runtime messages', () => {
    expect(translateText('今天共 3 笔', 'en')).not.toMatch(/[\u3400-\u9fff]/);
  });

  it('translates preferences, flight inputs and validation messages', () => {
    const inputs = [
      '安排三餐', '可多选，未选择的餐次不会安排', '早餐', '午餐', '晚餐', '饭点偏好',
      '早一点', '正常', '晚一点', '灵活', '逐日游玩时间',
      '工作日和周末分别填写开始与结束时间；留空使用默认时间。',
      '工作日开始 HH:MM', '工作日结束 HH:MM', '周末开始 HH:MM', '周末结束 HH:MM',
      '请成对输入有效时间，且结束时间晚于开始时间', '航班时间',
      '选填，使用目的地当地时间（24 小时制）。抵达后预留 1 小时，出发前预留 1.5 小时。',
      '首日抵达时间，例如 14:30', '末日出发时间，例如 18:00', '请输入有效时间，格式为 HH:MM',
    ];
    for (const input of inputs) expect(translateText(input, 'en')).not.toMatch(/[\u3400-\u9fff]/);
  });

  it('formats variable itinerary copy without mixing languages or plural errors', () => {
    expect(translateText('共 3 天，最多 14 天', 'en')).toBe('3 days total · maximum 14 days');
    expect(translateText('1 人', 'en')).toBe('1 traveler');
    expect(translateText('2 人', 'en')).toBe('2 travelers');
    expect(translateText('1 小时', 'en')).toBe('1 hour');
    expect(translateText('1.5 小时', 'en')).toBe('1.5 hours');
    expect(translateText('480 米', 'en')).toBe('480 m');
    expect(translateText('对第 1 天的安排说点什么…', 'en')).toBe('Ask about your Day 1 plans…');
    expect(translateText('抵达 Shanghai', 'en')).toBe('Arrive in Shanghai');
    expect(translateText('离开 Shanghai', 'en')).toBe('Depart from Shanghai');
    expect(translateText('午餐 · 蟹园一品', 'en')).toBe('Lunch · 蟹园一品');
    expect(translateText('1 小时', 'zh')).toBe('1 小时');
  });

  it('translates budget preview and confirmation copy as complete phrases', () => {
    const cases = [
      ['查看建议预算', 'View Suggested Budget'],
      ['建议总预算', 'Suggested Total Budget'],
      ['预算分配参考', 'Estimated Budget Breakdown'],
      ['如果不合适，可以拖动滑杆调整。', 'Drag the slider to adjust your budget.'],
      ['购物与其他', 'Shopping and Other'],
      ['确认预算并生成行程', 'Confirm Budget and Generate Itinerary'],
      ['返回修改行程信息', 'Back to Edit Trip Details'],
      ['Beijing · 3 天 · 1 人', 'Beijing · 3 days · 1 traveler'],
      ['Beijing · 1 天 · 2 人', 'Beijing · 1 day · 2 travelers'],
    ];
    for (const [source, english] of cases) {
      expect(translateText(source, 'en')).toBe(english);
      expect(translateText(source, 'zh')).toBe(source);
    }
  });

  it('does not leave Chinese characters in the generated English catalog', () => {
    expect(Object.values(EN_TRANSLATIONS).filter((value) => /[\u3400-\u9fff]/.test(value))).toEqual([]);
  });
});
