import type { Point } from '../health/workout';

/** A small line chart of one metric over the workout (minutes on the x axis). */
export function lineChart(points: Point[], durationS: number, color: string, invert = false): string {
  const W = 320, H = 130, L = 38, R = 8, T = 8, B = 20;
  const vs = points.map(p => p.v).sort((a, b) => a - b);
  // Ignore the outermost 1% so a single bad sample does not flatten the line.
  let lo = vs[Math.floor(vs.length * 0.01)], hi = vs[Math.ceil(vs.length * 0.99) - 1];
  if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * 0.1;
  lo -= pad; hi += pad;
  const span = Math.max(durationS, points[points.length - 1].t, 1);
  const x = (t: number) => L + (t / span) * (W - L - R);
  const y = (v: number) => {
    const f = (Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo);
    return invert ? T + f * (H - T - B) : H - B - f * (H - T - B);
  };

  const sorted = [...points].sort((a, b) => a.t - b.t);
  const path = sorted.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
  const digits = hi - lo < 10 ? 1 : 0;
  const yTicks = [lo + pad, hi - pad].map(v =>
    `<text x="${L - 6}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end">${v.toFixed(digits)}</text>`).join('');
  const mins = span / 60, every = mins > 90 ? 30 : mins > 40 ? 10 : 5;
  let xTicks = '';
  for (let m = 0; m <= mins; m += every)
    xTicks += `<text x="${x(m * 60).toFixed(1)}" y="${H - 5}" text-anchor="middle">${m}′</text>`;

  return `<svg viewBox="0 0 ${W} ${H}" role="img">`
    + `<g font-size="11" fill="var(--mute)" font-family="IBM Plex Mono, monospace">${yTicks}${xTicks}</g>`
    + `<line x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}" stroke="var(--line)"/>`
    + `<path d="${path}" fill="none" stroke="${color}" stroke-width="1.6" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`
    + `</svg>`;
}
