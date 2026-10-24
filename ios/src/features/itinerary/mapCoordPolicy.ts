// 国内行程画地图前要不要把 WGS-84 转成 GCJ-02（Task 3.6）。
// 真机验证：手机在美国、系统「地区」设成 CN 时，Apple 地图仍画 WGS-84 底图，转了反而往东南偏约 300m，
// 所以不能看「地区」设置，要看手机实际在哪。这里用时区（自动时区跟着网络 / 所在位置走）近似「人在中国大陆」。
// 这是推断：没拿人在国内的手机实测过；EXPO_PUBLIC_MAP_GCJ02=1 / 0 可以强制开 / 关。

// 中国大陆的 IANA 时区（含历史别名）；香港 / 澳门 / 台湾不在内，Apple 在那几处不做偏移
const MAINLAND_TIME_ZONES = new Set(['Asia/Shanghai', 'Asia/Chongqing', 'Asia/Harbin', 'Asia/Urumqi', 'Asia/Kashgar', 'PRC']);

export function shouldConvertToGcj(override: string | undefined, timeZone: string | null | undefined): boolean {
  if (override === '1') return true;
  if (override === '0') return false;
  return timeZone != null && MAINLAND_TIME_ZONES.has(timeZone);
}
