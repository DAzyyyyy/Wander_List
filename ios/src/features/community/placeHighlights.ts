const highlights: Record<string, [string, string]> = {
  '断桥': ['沿湖散步，欣赏西湖和远山。', 'Walk along West Lake and enjoy the views.'],
  '曲院风荷': ['漫步湖畔园林，夏天可赏荷花。', 'Stroll the lakeside gardens; see lotus flowers in summer.'],
  '雷峰塔': ['登塔俯瞰西湖，欣赏湖光与城市景色。', 'Climb the pagoda for views over West Lake and the city.'],
  '灵隐寺': ['游览古寺，感受山林中的寺院文化。', 'Explore this historic temple in a wooded setting.'],
  '法喜寺': ['参观寺院，欣赏山间建筑。', 'Visit the temple and its hillside architecture.'],
  '龙井村': ['走走茶园，体验龙井茶文化。', 'Walk among tea fields and explore Longjing tea culture.'],
  '小河直街': ['沿运河老街散步，看看临水建筑。', 'Stroll a historic canal street and see its waterfront buildings.'],
  '桥西历史街区': ['漫步运河街区，感受老杭州生活。', 'Walk the canal-side neighborhood and explore local heritage.'],
  '湖滨夜景': ['傍晚沿湖漫步，欣赏城市灯光。', 'Walk by the lake in the evening and enjoy the city lights.'],
};
export function placeHighlight(name: string, language: 'zh' | 'en'): string | undefined {
  return highlights[name]?.[language === 'zh' ? 0 : 1];
}
