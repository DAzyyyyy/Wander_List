// 已登录 + 已做完问卷的区域。
// (tabs) 是底部「首页 / 我的」；其他页面（trips/...、记账页等）push 在 tab 上面，进去后不显示 tab bar。
import { Stack } from 'expo-router';

export default function AppLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
