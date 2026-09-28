// 已登录 + 已做完问卷的区域。
// 不用底部 tab：首页右上角进「个人资料」，个人资料右上角回首页；其他页面都 push 在这个 Stack 上。
import { Stack } from 'expo-router';

export default function AppLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
