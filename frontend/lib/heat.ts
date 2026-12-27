/** Color means speed everywhere: cool blue is slow, hot orange is fast. */
const STOPS = [
  [74, 159, 224],
  [92, 201, 190],
  [240, 194, 122],
  [255, 122, 51],
];

export function heatColor(heat: number, alpha = 1, lighten = 0): string {
  const h = Math.min(1, Math.max(0, heat));
  const last = STOPS.length - 1;
  const i = Math.min(last - 1, Math.floor(h * last));
  const f = h * last - i;
  const rgb = STOPS[i].map((v, k) =>
    Math.round(Math.min(255, Math.max(0, v + (STOPS[i + 1][k] - v) * f + lighten))),
  );
  return `rgba(${rgb.join(",")},${alpha})`;
}

/** 1x is 0, 30x and above is 1. Logarithmic, so 2x is already visible. */
export function speedHeat(before: number, after: number): number {
  return Math.min(1, Math.max(0, Math.log(before / Math.max(after, 0.001)) / Math.log(30)));
}

/** CSS background that looks like a small glass ball. */
export function ballStyle(heat: number) {
  return {
    background: `radial-gradient(circle at 34% 28%, ${heatColor(heat, 1, 90)}, ${heatColor(heat)} 52%, ${heatColor(heat, 1, -70)})`,
  };
}
