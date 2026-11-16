// 已登录 + 已做完问卷的区域。
// (tabs) 是带底部导航栏的三个主页面（首页 / 行程 / 收藏）；
// 其他页面（行程详情、个人资料等）都 push 在这个 Stack 上，会盖住 tab 栏。
import { Stack } from 'expo-router';

export default function AppLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
