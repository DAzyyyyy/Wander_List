// Supabase Auth 错误 → 中文文案。code 列表见 https://supabase.com/docs/guides/auth/debugging/error-codes
import type { AuthError } from '@supabase/supabase-js';

const MESSAGES: Record<string, string> = {
  invalid_credentials: '邮箱或密码不对',
  user_already_exists: '这个邮箱已经注册过了，直接登录吧',
  email_exists: '这个邮箱已经注册过了，直接登录吧',
  weak_password: '密码太简单了，至少 6 位',
  email_address_invalid: '邮箱格式不对',
  validation_failed: '邮箱或密码格式不对',
  email_not_confirmed: '邮箱还没验证，去邮箱找一下验证码',
  over_request_rate_limit: '操作太频繁了，稍等一会儿再试',
  over_email_send_rate_limit: '邮件发送太频繁了，稍等一会儿再试',
  signup_disabled: '暂时不开放注册',
  otp_expired: '验证码已过期或不对，重新发送一个试试',
};

export function authErrorMessage(error: AuthError | Error): string {
  const code = 'code' in error && typeof error.code === 'string' ? error.code : undefined;
  if (code && MESSAGES[code]) return MESSAGES[code];
  if (error.name === 'AuthRetryableFetchError' || /network|fetch/i.test(error.message)) {
    return '网络连接失败，检查网络后重试';
  }
  return '出了点问题，稍后再试';
}
