// 行程在别的页面被改过（比如榜单页「加入行程」）：行程页回到前台时要静默重读一次。
// 放模块级 Set 里就够了，不需要进 React state；App 重启后自然清空，那时本来就会重新加载。
const dirty = new Set<string>();

export function markItineraryDirty(tripId: string): void {
  dirty.add(tripId);
}

/** 读取并清除：返回 true 表示需要重读 */
export function takeItineraryDirty(tripId: string): boolean {
  return dirty.delete(tripId);
}
