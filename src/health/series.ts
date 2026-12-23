// Turns Health samples into values at any second of a workout.

import type { Sample, Workout } from './export';

/** Cadence counts steps over this window, centred on each second. The watch stores steps
 *  in 2–3 s pieces, so a shorter window jumps between e.g. 160 and 180. */
export const CADENCE_WINDOW_MS = 10_000;

/** Running total of an interval quantity (steps, distance), spread evenly over each sample. */
export class Cumulative {
  private times: number[] = [];   // epoch ms
  private totals: number[] = [];

  constructor(samples: Sample[]) {
    let total = 0;
    for (const s of [...samples].sort((a, b) => a.start - b.start)) {
      const start = Math.max(s.start, this.times[this.times.length - 1] ?? -Infinity);
      this.add(start, total);
      total += s.value;
      this.add(Math.max(s.end, start), total);
    }
  }

  private add(t: number, total: number): void {
    const last = this.times.length - 1;
    if (last >= 0 && this.times[last] === t) this.totals[last] = Math.max(this.totals[last], total);
    else { this.times.push(t); this.totals.push(total); }
  }

  get isEmpty(): boolean { return this.times.length === 0; }

  /** Total up to time t (ms), linear inside a sample, flat between samples. */
  at(t: number): number {
    const i = upperBound(this.times, t);
    if (i === 0) return 0;
    if (i === this.times.length) return this.totals[i - 1];
    const t0 = this.times[i - 1], t1 = this.times[i];
    return this.totals[i - 1] + (this.totals[i] - this.totals[i - 1]) * (t - t0) / (t1 - t0);
  }
}

/** An interval quantity counted only while the workout was running: whatever was
 *  recorded before the start, after the end or during a pause is left out. */
export class ActiveCumulative {
  private raw: Cumulative;
  private spans: { from: number; to: number }[];

  constructor(samples: Sample[], private w: Workout) {
    this.raw = new Cumulative(samples);
    this.spans = pauses(w);
  }

  get isEmpty(): boolean { return this.raw.isEmpty; }

  /** Total from the start of the workout up to time t (ms). */
  at(t: number): number { return this.overActive(t, x => this.raw.at(x)); }

  /** Rate per minute over a window centred on t. Only the running part of the window counts,
   *  so the rate does not drop next to a pause or at either end of the workout. */
  perMinute(t: number, windowMs: number): number {
    const a = t - windowMs / 2, b = t + windowMs / 2;
    const activeMs = this.overActive(b, x => x) - this.overActive(a, x => x);
    return activeMs > 0 ? (this.at(b) - this.at(a)) / (activeMs / 60000) : 0;
  }

  /** Growth of f from the start of the workout to t, without its growth during pauses. */
  private overActive(t: number, f: (t: number) => number): number {
    const end = Math.min(Math.max(t, this.w.start), this.w.end);
    let sum = f(end) - f(this.w.start);
    for (const p of this.spans) {
      const from = Math.max(p.from, this.w.start), to = Math.min(p.to, end);
      if (to > from) sum -= f(to) - f(from);
    }
    return sum;
  }
}

/** Instant (point) values, linearly interpolated; undefined across gaps longer than maxGapMs. */
export class Instant {
  private times: number[] = [];
  private values: number[] = [];

  constructor(samples: Sample[], private maxGapMs: number) {
    for (const s of [...samples].sort((a, b) => a.start - b.start)) {
      const t = (s.start + s.end) / 2;
      if (this.times.length && this.times[this.times.length - 1] === t) continue;
      this.times.push(t);
      this.values.push(s.value);
    }
  }

  at(t: number): number | undefined {
    const i = upperBound(this.times, t);
    if (i > 0 && this.times[i - 1] === t) return this.values[i - 1];
    if (i === 0 || i === this.times.length) {
      // Before the first or after the last sample: hold the edge value for a short while.
      const j = i === 0 ? 0 : i - 1;
      return this.times.length && Math.abs(this.times[j] - t) <= this.maxGapMs / 2 ? this.values[j] : undefined;
    }
    const t0 = this.times[i - 1], t1 = this.times[i];
    if (t1 - t0 > this.maxGapMs) return undefined;
    return this.values[i - 1] + (this.values[i] - this.values[i - 1]) * (t - t0) / (t1 - t0);
  }
}

/** Index of the first element greater than t. */
function upperBound(a: number[], t: number): number {
  let lo = 0, hi = a.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (a[mid] <= t) lo = mid + 1; else hi = mid;
  }
  return lo;
}

/** Paused spans of the workout (manual pause and auto-pause), in epoch ms. */
export function pauses(w: Workout): { from: number; to: number }[] {
  const spans: { from: number; to: number }[] = [];
  let since: number | null = null;
  let manual = false, motion = false;  // the two kinds can overlap
  for (const e of [...w.events].sort((a, b) => a.date - b.date)) {
    // Exact names: HKWorkoutEventTypePauseOrResumeRequest is only a request, not a pause.
    switch (e.type.replace('HKWorkoutEventType', '')) {
      case 'Pause': manual = true; break;
      case 'Resume': manual = false; break;
      case 'MotionPaused': motion = true; break;
      case 'MotionResumed': motion = false; break;
      default: continue;
    }
    if (manual || motion) since ??= e.date;
    else if (since !== null) { spans.push({ from: since, to: e.date }); since = null; }
  }
  if (since !== null) spans.push({ from: since, to: w.end });
  return spans;
}

/** Whole seconds (epoch ms) of the workout when it was running, pauses left out. */
export function activeSeconds(w: Workout): number[] {
  const out: number[] = [];
  const spans = pauses(w);
  for (let t = Math.ceil(w.start / 1000) * 1000; t <= w.end; t += 1000)
    if (!spans.some(p => t > p.from && t < p.to)) out.push(t);
  return out;
}
