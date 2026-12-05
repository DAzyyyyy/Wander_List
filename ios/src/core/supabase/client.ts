// 全局唯一的 Supabase 客户端，任何地方都 import { supabase }，不要自己 createClient。
// 会话持久化在 authStorage 里（原生 expo-sqlite / web 浏览器 localStorage），杀掉 App 重开仍是登录态。
// 写法照 Expo v57 官方指南：https://docs.expo.dev/guides/using-supabase/
import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';
import { config } from '../config';
import { authStorage } from './storage';

export const supabase = createClient(config.supabaseUrl, config.supabaseAnonKey, {
  auth: {
    storage: authStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false, // 原生端没有 URL 可读 session
  },
  global: {
    // supabase-js 内部"自动探测"全局 fetch 时会把函数引用单独存起来，调用时
    // this 不再是 window，原生 fetch 要求必须挂在 window 上调才行。注意：裸调用
    // `fetch(...)`（哪怕包一层箭头函数）在 ES module 的严格模式下 this 仍是
    // undefined，一样会触发 "Failed to execute 'fetch' on 'Window': Illegal
    // invocation"——所有登录/注册请求在网页端都发不出去，报错又被误判成
    // "网络连接失败"。这里必须显式把 globalThis 当接收者去调用（`globalThis.fetch(...)`），
    // 跳过它自己（有问题）的探测逻辑。
    fetch: ((...args: Parameters<typeof fetch>) => globalThis.fetch(...args)) as typeof fetch,
  },
});

// 前台才自动刷新 token，退到后台就停，省电也避免后台请求被系统杀
if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') {
      supabase.auth.startAutoRefresh();
    } else {
      supabase.auth.stopAutoRefresh();
    }
  });
}
