/** 社区行程里「站点标题 → 地图 POI」的匹配规则。纯函数，方便单测。 */

const MEALS = '早餐|午餐|晚餐|夜宵|breakfast|lunch|dinner';
const MEAL_ONLY = new RegExp(`^(${MEALS})$`, 'i');
const MEAL_PREFIX = new RegExp(`^(${MEALS})\\s*[·・•]\\s*`, 'i');
const BRANCH_SUFFIX = /[(（][^()（）]*[)）]\s*$/u;

/**
 * 站点标题里真正的地名。用餐行是「午餐 · 店名」，要去掉前缀再搜；
 * 只有「晚餐」两个字（没选餐厅）返回 null，不搜也不显示照片框。
 */
export function placeKeyword(title: string): string | null {
  const text = title.trim();
  if (!text || MEAL_ONLY.test(text)) return null;
  return text.replace(MEAL_PREFIX, '').trim() || null;
}

/** 去掉分店后缀「(德胜门店)」、空格和标点，再转小写。 */
export function normalizeName(value: string): string {
  return value.trim().replace(BRANCH_SUFFIX, '').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '');
}

/** 0 = 完全一致，1 = 前缀一致（「北京动物园」↔「北京动物园西门」），null = 不算同一个地方。 */
export function matchRank(label: string, wanted: string[]): 0 | 1 | null {
  const name = normalizeName(label);
  if (!name) return null;
  let best: 0 | 1 | null = null;
  for (const target of wanted) {
    if (!target) continue;
    if (name === target) return 0;
    // 短的一方至少 3 个字，避免「北京」这种城市名把什么都匹配上
    const shorter = Math.min(name.length, target.length);
    if (shorter >= 3 && (name.startsWith(target) || target.startsWith(name))) best = 1;
  }
  return best;
}

/** 按匹配程度排序后的候选 poi_id，完全一致的排前面；同等级保持原顺序。 */
export function rankCandidates<T extends { poi_id: string; name: string; name_en?: string | null }>(items: T[], wanted: string[]): string[] {
  const scored: { id: string; rank: 0 | 1; index: number }[] = [];
  items.forEach((item, index) => {
    const ranks = [matchRank(item.name, wanted), item.name_en ? matchRank(item.name_en, wanted) : null].filter((r): r is 0 | 1 => r !== null);
    if (ranks.length) scored.push({ id: item.poi_id, rank: Math.min(...ranks) as 0 | 1, index });
  });
  scored.sort((a, b) => a.rank - b.rank || a.index - b.index);
  return [...new Set(scored.map((s) => s.id))];
}

/**
 * 限制同时在飞的请求数。社区行程一屏十几个站点，同时发会打满高德个人 key 的 QPS，
 * 服务端返回 504；排队 + 失败重试一次就能拿到。
 */
export function createLimiter(maxConcurrent: number, retryDelayMs = 800) {
  let active = 0;
  const waiting: (() => void)[] = [];
  const acquire = () => new Promise<void>((resolve) => {
    if (active < maxConcurrent) { active += 1; resolve(); } else waiting.push(() => { active += 1; resolve(); });
  });
  const release = () => { active -= 1; waiting.shift()?.(); };
  return async function run<T>(task: () => Promise<T>): Promise<T> {
    await acquire();
    try {
      try { return await task(); } catch {
        await new Promise((r) => setTimeout(r, retryDelayMs));
        return await task();
      }
    } finally { release(); }
  };
}
