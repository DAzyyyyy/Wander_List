// web 端直接用浏览器自带的 localStorage。
// 静态渲染（node 环境）时没有 localStorage，返回 undefined 让 SDK 退回内存存储。
export const authStorage = typeof localStorage !== 'undefined' ? localStorage : undefined;
