// 对齐 docs/design/backend/api.md 的「错误响应」表 + backend/app 里实际抛出的 code。
// 后端加新 code 时这里也要加，否则会落到 UNKNOWN 的兜底文案。

export const ERROR_CODES = [
  'UNAUTHENTICATED',
  'NOT_TRIP_MEMBER',
  'NOT_TRIP_OWNER',
  'NOT_FOUND',
  'INVALID_CODE',
  'ALREADY_MEMBER',
  'TRIP_FULL',
  'OWNER_CANNOT_LEAVE',
  'UNSETTLED_EXPENSES',
  'INVALID_EXPENSE',
  'PROVIDER_TIMEOUT',
  'LLM_UNAVAILABLE',
  'BUDGET_INFEASIBLE',
  'DAY_FULL',
  'NO_ALTERNATIVE',
  'ITEM_LOCKED',
  'ALREADY_IN_ITINERARY',
  'NO_BASE_LOCATION',
  'VALIDATION_ERROR',
  'INTERNAL_ERROR',
] as const;

/** 客户端自己产生的 code：没联网、响应不是约定格式 */
export type ClientErrorCode = 'NETWORK_ERROR' | 'UNKNOWN';

export type ErrorCode = (typeof ERROR_CODES)[number] | ClientErrorCode;

export const ERROR_MESSAGES: Record<ErrorCode, string> = {
  UNAUTHENTICATED: '登录已过期，请重新登录',
  NOT_TRIP_MEMBER: '你还不是这个行程的成员',
  NOT_TRIP_OWNER: '只有行程创建者可以删除行程',
  NOT_FOUND: '内容不存在或已被删除',
  INVALID_CODE: '邀请码不存在，检查一下再试',
  ALREADY_MEMBER: '你已经在这个行程里了',
  TRIP_FULL: '这个行程人数已满',
  OWNER_CANNOT_LEAVE: '行程创建者不能直接退出，请先转移或结束行程',
  UNSETTLED_EXPENSES: '还有未结清账单，结算后才能退出',
  INVALID_EXPENSE: '有一笔账填得不对，改一下再提交',
  PROVIDER_TIMEOUT: '数据源响应太慢，稍后重试',
  LLM_UNAVAILABLE: '行程助手暂时不可用，先展示缓存结果',
  BUDGET_INFEASIBLE: '预算太低，排不出行程',
  DAY_FULL: '这一天排不下了，换一天试试',
  NO_ALTERNATIVE: '附近没有合适的替代景点了，先保留这个吧',
  ITEM_LOCKED: '这个安排已锁定，不能修改',
  ALREADY_IN_ITINERARY: '这个地方已经在行程里了',
  NO_BASE_LOCATION: '行程里还没有定位信息，暂时没法重新安排',
  VALIDATION_ERROR: '请求格式不对，请重试',
  INTERNAL_ERROR: '服务器出错了，稍后再试',
  NETWORK_ERROR: '网络连接失败，检查网络后重试',
  UNKNOWN: '出了点问题，稍后再试',
};

export function toErrorCode(raw: unknown): ErrorCode {
  return typeof raw === 'string' && (ERROR_CODES as readonly string[]).includes(raw)
    ? (raw as ErrorCode)
    : 'UNKNOWN';
}
