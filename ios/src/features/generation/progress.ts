// 生成中页面的步骤：把 LangGraph 节点翻译成人话（agent-design.md 的七个节点）。
// 现在 GET /api/agent/runs/{id} 不返回当前节点，只能按耗时估算走到哪一步（P50 约 8–15s）；
// C 补上 current_node 后自动改用真实节点，估算只做兜底。

export type GenerationStep = {
  key: string;
  active: string; // 进行中的文案
  done: string; // 完成后的文案
};

export const STEPS: GenerationStep[] = [
  { key: 'intent', active: '正在理解你的需求…', done: '需求理解好了' },
  { key: 'pois', active: '正在挑选景点…', done: '景点挑好了' },
  { key: 'route', active: '正在规划路线…', done: '路线排好了' },
  { key: 'meals', active: '正在挑餐厅…', done: '餐厅选好了' },
  { key: 'budget', active: '正在计算预算…', done: '预算算好了' },
];

const NODE_TO_STEP: Record<string, number> = {
  parse_intent: 0,
  fetch_candidates: 1,
  cluster_by_geo: 2,
  schedule_days: 2,
  insert_restaurants: 3,
  validate_constraints: 3,
  estimate_budget: 4,
  format_output: 4,
};

/** 每一步大概在第几毫秒开始（估算用） */
const ESTIMATED_STEP_START_MS = [0, 1500, 4500, 8000, 11_000];

/** 当前进行到第几步（0 起）。认识的 current_node 优先，否则按耗时估算 */
export function currentStep(elapsedMs: number, currentNode?: string | null): number {
  if (currentNode && currentNode in NODE_TO_STEP) return NODE_TO_STEP[currentNode];
  let step = 0;
  ESTIMATED_STEP_START_MS.forEach((start, i) => {
    if (elapsedMs >= start) step = i;
  });
  return step;
}

/** 进度条 0–1：已完成的步数 / 总步数；成功才到 1，进行中封顶在最后一步之前 */
export function progressRatio(step: number, succeeded: boolean): number {
  if (succeeded) return 1;
  return Math.min(step, STEPS.length - 1) / STEPS.length;
}
