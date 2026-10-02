// 目的地联想：先用内置热门城市清单（即时出结果、不耗 Provider 额度、demo 稳）。
// B 的城市搜索接口上线后，在 searchRemoteDestinations 里接上，本地结果优先、远端补充。
import type { Market } from '@/core/models';

export type Destination = {
  city: string; // 存进 trips.destination_city 的名字（中文，Agent 按这个找数据）
  country: string; // ISO 3166-1 alpha-2
  countryName: string;
  aliases: string[]; // 拼音 / 英文名，只用来匹配
};

const CN = (city: string, ...aliases: string[]): Destination => ({ city, country: 'CN', countryName: '中国', aliases });

const DOMESTIC: Destination[] = [
  CN('成都', 'chengdu'),
  CN('北京', 'beijing', 'peking'),
  CN('上海', 'shanghai'),
  CN('广州', 'guangzhou'),
  CN('深圳', 'shenzhen'),
  CN('杭州', 'hangzhou'),
  CN('西安', 'xian', "xi'an"),
  CN('重庆', 'chongqing'),
  CN('南京', 'nanjing'),
  CN('苏州', 'suzhou'),
  CN('厦门', 'xiamen'),
  CN('青岛', 'qingdao'),
  CN('长沙', 'changsha'),
  CN('武汉', 'wuhan'),
  CN('昆明', 'kunming'),
  CN('大理', 'dali'),
  CN('丽江', 'lijiang'),
  CN('桂林', 'guilin'),
  CN('三亚', 'sanya'),
  CN('哈尔滨', 'haerbin', 'harbin'),
  CN('天津', 'tianjin'),
  CN('拉萨', 'lasa', 'lhasa'),
  CN('乌鲁木齐', 'wulumuqi', 'urumqi'),
  CN('贵阳', 'guiyang'),
  CN('南宁', 'nanning'),
  CN('福州', 'fuzhou'),
  CN('泉州', 'quanzhou'),
  CN('宁波', 'ningbo'),
  CN('黄山', 'huangshan'),
  CN('张家界', 'zhangjiajie'),
  CN('洛阳', 'luoyang'),
  CN('大连', 'dalian'),
  CN('沈阳', 'shenyang'),
  CN('郑州', 'zhengzhou'),
  CN('济南', 'jinan'),
  CN('合肥', 'hefei'),
  CN('南昌', 'nanchang'),
  CN('西宁', 'xining'),
  CN('兰州', 'lanzhou'),
  CN('敦煌', 'dunhuang'),
];

const OVERSEAS: Destination[] = [
  { city: '东京', country: 'JP', countryName: '日本', aliases: ['tokyo', 'dongjing'] },
  { city: '大阪', country: 'JP', countryName: '日本', aliases: ['osaka', 'daban'] },
  { city: '京都', country: 'JP', countryName: '日本', aliases: ['kyoto', 'jingdu'] },
  { city: '北海道', country: 'JP', countryName: '日本', aliases: ['hokkaido', 'sapporo', 'beihaidao'] },
  { city: '冲绳', country: 'JP', countryName: '日本', aliases: ['okinawa', 'chongsheng'] },
  { city: '首尔', country: 'KR', countryName: '韩国', aliases: ['seoul', 'shouer'] },
  { city: '济州', country: 'KR', countryName: '韩国', aliases: ['jeju', 'jizhou'] },
  { city: '釜山', country: 'KR', countryName: '韩国', aliases: ['busan', 'fushan'] },
  { city: '曼谷', country: 'TH', countryName: '泰国', aliases: ['bangkok', 'mangu'] },
  { city: '清迈', country: 'TH', countryName: '泰国', aliases: ['chiang mai', 'chiangmai', 'qingmai'] },
  { city: '普吉岛', country: 'TH', countryName: '泰国', aliases: ['phuket', 'pujidao'] },
  { city: '新加坡', country: 'SG', countryName: '新加坡', aliases: ['singapore', 'xinjiapo'] },
  { city: '吉隆坡', country: 'MY', countryName: '马来西亚', aliases: ['kuala lumpur', 'jilongpo'] },
  { city: '巴厘岛', country: 'ID', countryName: '印度尼西亚', aliases: ['bali', 'balidao'] },
  { city: '河内', country: 'VN', countryName: '越南', aliases: ['hanoi', 'henei'] },
  { city: '胡志明市', country: 'VN', countryName: '越南', aliases: ['ho chi minh', 'saigon', 'huzhiming'] },
  { city: '岘港', country: 'VN', countryName: '越南', aliases: ['da nang', 'danang', 'xiangang'] },
  { city: '巴黎', country: 'FR', countryName: '法国', aliases: ['paris', 'bali'] },
  { city: '伦敦', country: 'GB', countryName: '英国', aliases: ['london', 'lundun'] },
  { city: '罗马', country: 'IT', countryName: '意大利', aliases: ['rome', 'roma', 'luoma'] },
  { city: '米兰', country: 'IT', countryName: '意大利', aliases: ['milan', 'milano'] },
  { city: '巴塞罗那', country: 'ES', countryName: '西班牙', aliases: ['barcelona', 'basailuona'] },
  { city: '柏林', country: 'DE', countryName: '德国', aliases: ['berlin', 'bolin'] },
  { city: '阿姆斯特丹', country: 'NL', countryName: '荷兰', aliases: ['amsterdam', 'amusitedan'] },
  { city: '苏黎世', country: 'CH', countryName: '瑞士', aliases: ['zurich', 'sulishi'] },
  { city: '伊斯坦布尔', country: 'TR', countryName: '土耳其', aliases: ['istanbul', 'yisitanbuer'] },
  { city: '迪拜', country: 'AE', countryName: '阿联酋', aliases: ['dubai', 'dibai'] },
  { city: '纽约', country: 'US', countryName: '美国', aliases: ['new york', 'newyork', 'nyc', 'niuyue'] },
  { city: '洛杉矶', country: 'US', countryName: '美国', aliases: ['los angeles', 'la', 'luoshanji'] },
  { city: '旧金山', country: 'US', countryName: '美国', aliases: ['san francisco', 'sf', 'jiujinshan'] },
  { city: '悉尼', country: 'AU', countryName: '澳大利亚', aliases: ['sydney', 'xini'] },
  { city: '墨尔本', country: 'AU', countryName: '澳大利亚', aliases: ['melbourne', 'moerben'] },
];

function normalize(s: string): string {
  return s.trim().toLowerCase().replace(/[\s'’·-]/g, '');
}

/** 0 = 名字前缀，1 = 别名前缀，2 = 名字/别名包含，-1 = 不匹配 */
function score(d: Destination, q: string): number {
  const name = normalize(d.city);
  const aliases = d.aliases.map(normalize);
  if (name.startsWith(q)) return 0;
  if (aliases.some((a) => a.startsWith(q))) return 1;
  if (name.includes(q) || aliases.some((a) => a.includes(q))) return 2;
  return -1;
}

/** 本地联想：按市场过滤，前缀匹配优先，保持清单里的热门顺序 */
export function searchLocalDestinations(query: string, market: Market, limit = 6): Destination[] {
  const q = normalize(query);
  if (!q) return [];
  const pool = market === 'domestic' ? DOMESTIC : OVERSEAS;
  return pool
    .map((d, i) => ({ d, s: score(d, q), i }))
    .filter((x) => x.s >= 0)
    .sort((a, b) => a.s - b.s || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.d);
}

/** 完全等于清单里某个城市名时返回它（用户没点联想、直接打完整名字的情况） */
export function findExactDestination(query: string, market: Market): Destination | undefined {
  const q = normalize(query);
  const pool = market === 'domestic' ? DOMESTIC : OVERSEAS;
  return pool.find((d) => normalize(d.city) === q);
}

/** 热门推荐：输入框为空时展示 */
export function popularDestinations(market: Market, limit = 6): Destination[] {
  return (market === 'domestic' ? DOMESTIC : OVERSEAS).slice(0, limit);
}

// TODO(B 接口上线后): 调 GET /api/search/destinations?q=&market= 补充本地没有的城市
export async function searchRemoteDestinations(_query: string, _market: Market): Promise<Destination[]> {
  return [];
}
