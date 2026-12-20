import type { Point } from '../health/workout';

export interface ChartSize { width: number; height: number }

const SMALL: ChartSize = { width: 320, height: 130 };

/** A line chart of one metric over the workout (minutes on the x axis). */
export function lineChart(points: Point[], durationS: number, color: string, invert = false, size = SMALL): string {
  const W = size.width, H = size.height, L = 38, R = 8, T = 8, B = 20;
  const vs = points.map(p => p.v).sort((a, b) => a - b);
  // Ignore the outermost 1% so a single bad sample does not flatten the line.
  let lo = vs[Math.floor(vs.length * 0.01)], hi = vs[Math.ceil(vs.length * 0.99) - 1];
  if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * 0.1;
  lo -= pad; hi += pad;
  const span = chartSpan(points, durationS);
  const x = (t: number) => L + (t / span) * (W - L - R);
  const y = (v: number) => {
    const f = (Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo);
    return invert ? T + f * (H - T - B) : H - B - f * (H - T - B);
  };

  const sorted = [...points].sort((a, b) => a.t - b.t);
  const path = sorted.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
  const digits = hi - lo < 10 ? 1 : 0;
  const big = W > SMALL.width;
  const yValues = big ? [0, 0.25, 0.5, 0.75, 1].map(f => lo + pad + f * (hi - lo - 2 * pad)) : [lo + pad, hi - pad];
  const yTicks = yValues.map(v =>
    `<text x="${L - 6}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end">${v.toFixed(digits)}</text>`).join('');
  const mins = span / 60;
  const every = big ? (mins > 90 ? 10 : mins > 40 ? 5 : 2) : (mins > 90 ? 30 : mins > 40 ? 10 : 5);
  const grid = big ? yValues.map(v =>
    `<line x1="${L}" x2="${W - R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="var(--line)" stroke-dasharray="3 4"/>`).join('') : '';
  let xTicks = '';
  for (let m = 0; m <= mins; m += every)
    xTicks += `<text x="${x(m * 60).toFixed(1)}" y="${H - 5}" text-anchor="middle">${m}′</text>`;

  return `<svg viewBox="0 0 ${W} ${H}" role="img">`
    + `<g font-size="11" fill="var(--mute)" font-family="IBM Plex Mono, monospace">${yTicks}${xTicks}</g>`
    + grid + `<line x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}" stroke="var(--line)"/>`
    + `<line class="cursor" x1="0" x2="0" y1="${T}" y2="${H - B}" stroke="var(--mute)" visibility="hidden"/>`
    + `<path d="${path}" fill="none" stroke="${color}" stroke-width="1.6" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`
    + `</svg>`;
}

/** Seconds covered by the x axis. */
export function chartSpan(points: Point[], durationS: number): number {
  return Math.max(durationS, points[points.length - 1].t, 1);
}

/** Left and right edge of the plotted area in chart units, to turn a pointer position into a time. */
export function plotArea(size: ChartSize): { left: number; right: number } {
  return { left: 38, right: size.width - 8 };
}
