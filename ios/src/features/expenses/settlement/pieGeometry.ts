export type PieWedge = {
  path: string;
  fullCircle: boolean;
};

function pointOnCircle(cx: number, cy: number, radius: number, angle: number) {
  const radians = (angle - 90) * Math.PI / 180;
  return {
    x: cx + radius * Math.cos(radians),
    y: cy + radius * Math.sin(radians),
  };
}

export function buildPieWedge(
  cx: number,
  cy: number,
  radius: number,
  startAngle: number,
  percentage: number,
): PieWedge {
  if (percentage >= 0.999999) return { path: '', fullCircle: true };
  const safePercentage = Math.max(0, Math.min(1, percentage));
  const endAngle = startAngle + safePercentage * 360;
  const start = pointOnCircle(cx, cy, radius, startAngle);
  const end = pointOnCircle(cx, cy, radius, endAngle);
  const largeArc = safePercentage > 0.5 ? 1 : 0;
  return {
    fullCircle: false,
    path: `M ${cx} ${cy} L ${start.x} ${start.y} A ${radius} ${radius} 0 ${largeArc} 1 ${end.x} ${end.y} Z`,
  };
}
