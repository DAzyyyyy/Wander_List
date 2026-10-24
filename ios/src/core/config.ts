// 所有 EXPO_PUBLIC_ 变量在这里统一读，别的文件不要直接碰 process.env。
// Expo 只会内联「字面量写法」的 process.env.EXPO_PUBLIC_XXX，不能用解构或动态 key。

function required(name: string, value: string | undefined): string {
  if (!value) {
    throw new Error(`缺少环境变量 ${name}：复制 ios/.env.example 为 ios/.env 并填好，然后重启 expo start`);
  }
  return value;
}

export const config = {
  supabaseUrl: required('EXPO_PUBLIC_SUPABASE_URL', process.env.EXPO_PUBLIC_SUPABASE_URL),
  supabaseAnonKey: required('EXPO_PUBLIC_SUPABASE_ANON_KEY', process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY),
  apiBaseUrl: required('EXPO_PUBLIC_API_BASE_URL', process.env.EXPO_PUBLIC_API_BASE_URL).replace(/\/+$/, ''),
  // C 的 Agent 服务（/api/itinerary/*、/api/agent/*）。没填就当和 backend 合成一个服务部署
  agentBaseUrl: (process.env.EXPO_PUBLIC_AGENT_BASE_URL || process.env.EXPO_PUBLIC_API_BASE_URL || '').replace(/\/+$/, ''),
  // 一键修改的本地假实现（后端 replan 没好之前调动画用）：'ok' | 'fail'，留空 = 走真接口
  replanFake: process.env.EXPO_PUBLIC_REPLAN_FAKE ?? '',
  // 国内行程地图坐标是否转 GCJ-02：默认按设备时区判断（见 mapCoordPolicy.ts），'1' / '0' 强制开 / 关
  mapGcj02Override: process.env.EXPO_PUBLIC_MAP_GCJ02 ?? '',
} as const;
