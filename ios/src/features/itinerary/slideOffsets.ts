// 纯函数，单独成文件是为了 vitest 不用加载 react-native
const SLIDE_DISTANCE = 36;

/** 往后一天（direction=1）：旧内容向左滑走，新内容从右滑入；往前一天相反。 */
export function slideOffsets(from: number, to: number): { out: number; in: number } {
  const direction = to >= from ? 1 : -1;
  return { out: -direction * SLIDE_DISTANCE, in: direction * SLIDE_DISTANCE };
}
