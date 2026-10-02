// 调 FastAPI 服务（写操作 + 需要外部数据的接口）的唯一入口。
// 读操作（列 trip、读行程、读账单）直接走 supabase SDK，不走这里，见 docs/design/backend/api.md。
//
// 约定：
// - 自动带 Authorization: Bearer <supabase JWT>
// - 401 → 刷新一次 session 重试，刷新失败才登出（docs/design/auth/authentication.md）
// - 非 2xx 一律抛 ApiError，code 对齐 errorCodes.ts
// - 金额字段都是整数分（*_cents），日期是 ISO8601 字符串，前端不做浮点运算
import { config } from '../config';
import { supabase } from '../supabase/client';
import { ERROR_MESSAGES, toErrorCode, type ErrorCode } from './errorCodes';

export class ApiError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly status: number, // 0 = 没拿到 HTTP 响应
    readonly retriable: boolean,
    readonly serverMessage?: string, // 后端原始 message，只用于日志，不给用户看
    readonly details?: Record<string, unknown>, // 例如 INVALID_EXPENSE 的 failed_index
  ) {
    super(ERROR_MESSAGES[code]);
    this.name = 'ApiError';
  }

  /** 给用户看的中文文案 */
  get userMessage(): string {
    return ERROR_MESSAGES[this.code];
  }
}

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

type RequestOptions = {
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined>;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  baseUrl?: string; // 默认 config.apiBaseUrl；调 Agent 服务时传 config.agentBaseUrl
};

async function accessToken(): Promise<string | undefined> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token;
}

function buildUrl(path: string, query?: RequestOptions['query'], baseUrl = config.apiBaseUrl): string {
  const url = `${baseUrl}${path.startsWith('/') ? path : `/${path}`}`;
  if (!query) return url;
  const params = Object.entries(query)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  return params.length ? `${url}?${params.join('&')}` : url;
}

async function send(method: Method, path: string, opts: RequestOptions, token?: string): Promise<Response> {
  const headers: Record<string, string> = { Accept: 'application/json', ...opts.headers };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;

  try {
    return await fetch(buildUrl(path, opts.query, opts.baseUrl), {
      method,
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: opts.signal,
    });
  } catch (e) {
    if (e instanceof Error && e.name === 'AbortError') throw e;
    throw new ApiError('NETWORK_ERROR', 0, true, e instanceof Error ? e.message : String(e));
  }
}

async function parseBody(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function toApiError(status: number, body: unknown): ApiError {
  // 约定格式：{ "error": { "code", "message", "retriable", ...额外字段 } }
  // Agent 服务暂时用 FastAPI 的 HTTPException，形状是 { "detail": { "code", "message" } }，一并认
  const wrapped = body as { error?: unknown; detail?: unknown } | undefined;
  const candidate = wrapped?.error ?? wrapped?.detail;
  const err = candidate && typeof candidate === 'object' && 'code' in candidate ? (candidate as Record<string, unknown>) : undefined;
  if (err && typeof err === 'object') {
    const { code, message, retriable, ...details } = err;
    return new ApiError(
      toErrorCode(code),
      status,
      retriable === true,
      typeof message === 'string' ? message : undefined,
      Object.keys(details).length ? details : undefined,
    );
  }
  // 不是约定格式（比如 FastAPI 默认的 422 {"detail": ...}、网关 502 的 HTML）
  if (status === 401) return new ApiError('UNAUTHENTICATED', status, false);
  return new ApiError(
    status >= 500 ? 'INTERNAL_ERROR' : 'UNKNOWN',
    status,
    status >= 500,
    typeof body === 'string' ? body.slice(0, 200) : JSON.stringify(body),
  );
}

export async function request<T>(method: Method, path: string, opts: RequestOptions = {}): Promise<T> {
  let res = await send(method, path, opts, await accessToken());

  if (res.status === 401) {
    const { data, error } = await supabase.auth.refreshSession();
    if (error || !data.session) {
      await supabase.auth.signOut(); // 触发 onAuthStateChange → 根路由回到登录页
      throw toApiError(401, await parseBody(res));
    }
    res = await send(method, path, opts, data.session.access_token);
  }

  const body = await parseBody(res);
  if (!res.ok) throw toApiError(res.status, body);
  return body as T;
}

export const api = {
  get: <T>(path: string, opts?: Omit<RequestOptions, 'body'>) => request<T>('GET', path, opts),
  post: <T>(path: string, body?: unknown, opts?: RequestOptions) => request<T>('POST', path, { ...opts, body }),
  patch: <T>(path: string, body?: unknown, opts?: RequestOptions) => request<T>('PATCH', path, { ...opts, body }),
  put: <T>(path: string, body?: unknown, opts?: RequestOptions) => request<T>('PUT', path, { ...opts, body }),
  delete: <T>(path: string, opts?: RequestOptions) => request<T>('DELETE', path, opts),
};
