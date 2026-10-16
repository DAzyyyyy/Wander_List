// 纯函数，单独成文件是为了单测不用加载网络层
export function shiftTime(time: string | null, minutes: number): string | null {
  if (!time) return null;
  const [h, m, s] = time.split(':').map(Number);
  const total = Math.max(0, Math.min(23 * 60 + 59, h * 60 + m + minutes));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}:${pad(s || 0)}`;
}
