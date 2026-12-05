export function weatherDescription(code: number, zh: boolean): string {
  if (code === 0) return zh ? '晴朗' : 'Clear';
  if (code <= 3) return zh ? '多云' : 'Cloudy';
  if (code === 45 || code === 48) return zh ? '有雾' : 'Foggy';
  if (code >= 95) return zh ? '雷雨' : 'Thunderstorms';
  if ((code >= 71 && code <= 77) || code >= 85 && code <= 86) return zh ? '下雪' : 'Snow';
  if (code >= 51 && code <= 82) return zh ? '有雨' : 'Rain';
  return zh ? '天气变化中' : 'Changing conditions';
}

export function clothingAdvice(feels: number, code: number, zh: boolean): string {
  const clothes = feels < 5 ? (zh ? '穿上厚外套，记得保暖' : 'A warm coat will keep you cozy') : feels < 15 ? (zh ? '外套加长袖，出门刚刚好' : 'A jacket and long sleeves should feel good') : feels < 23 ? (zh ? '薄外套或长袖就很舒服' : 'A light jacket or long sleeves should be comfortable') : feels < 30 ? (zh ? '轻薄透气的衣服就好' : 'Light, breathable clothes are a good fit') : (zh ? '穿轻薄衣服，注意防晒补水' : 'Dress lightly, stay hydrated and use sun protection');
  const wet = (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95;
  const snow = (code >= 71 && code <= 77) || (code >= 85 && code <= 86);
  return clothes + (wet ? (zh ? '，别忘了带伞 ☂️' : ' — take an umbrella ☂️') : snow ? (zh ? '，留意路面湿滑 ❄️' : ' — watch for slippery paths ❄️') : ' ✨');
}
