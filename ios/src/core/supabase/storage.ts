// 原生端：expo-sqlite 提供一个持久化的 localStorage 全局，用来存 Supabase 会话。
// web 端见 storage.web.ts —— 不能在 web 上 import expo-sqlite，它的 worker 会让 web 打包失败。
import 'expo-sqlite/localStorage/install';

export const authStorage = localStorage;
