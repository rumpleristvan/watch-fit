// What the export holds about one workout: the samples recorded during it,
// cadence computed from step counts, and Apple's own summary values for comparison.

import type { Sample, ScanResult, Workout } from './export';
import { DISTANCE_TYPES, METRICS, STEPS } from './names';
import { ActiveCumulative, CADENCE_WINDOW_MS, activeSeconds } from './series';

export interface Point { t: number; v: number }  // seconds since workout start, display value

export interface MetricSummary {
  key: string;
  label: string;
  unit: string;
  digits: number;
  count: number;
  average: number;      // mean of samples (pace: from the mean speed)
  minimum: number;
  maximum: number;
  appleAverage?: number; // from <WorkoutStatistics>
  intervalS: number;    // typical time between samples
  points: Point[];
}

export interface WorkoutAnalysis {
  workout: Workout;
  hasDetail: boolean;   // the samples of this workout were read
  sourceMatched: boolean;  // samples come from the device that recorded the workout
  distanceM?: number;
  steps?: number;
  cadence?: MetricSummary;  // steps per minute
  metrics: MetricSummary[];
}

/** True if the scan kept the samples for this workout's time span. */
export function hasDetail(w: Workout, scan: ScanResult): boolean {
  return w.start >= scan.window.from && w.end <= scan.window.to;
}

export function analyzeWorkout(w: Workout, scan: ScanResult): WorkoutAnalysis {
  const all = (type: string) => (scan.samples.get(type) ?? []).filter(s => during(s, w));
  // The iPhone records steps and distance too; take the watch's samples when it has any.
  const ownSource = (list: Sample[]) => {
    const own = list.filter(s => s.source === w.source);
    return own.length ? own : list;
  };
  const anyOwn = [STEPS, ...METRICS.map(m => m.type)].some(t => all(t).some(s => s.source === w.source));

  const metrics: MetricSummary[] = [];
  for (const def of METRICS) {
    const list = ownSource(all(def.type));
    const points = list.map(s => ({ t: (mid(s) - w.start) / 1000, v: def.toDisplay(s.value) })).filter(p => Number.isFinite(p.v));
    if (!points.length) continue;
    const apple = w.stats[def.type]?.average;
    metrics.push({
      key: def.type, label: def.label, unit: def.unit, digits: def.digits,
      ...stats(points), points, intervalS: typicalInterval(list),
      // Averaged before converting: the mean of paces would overweight the slow parts.
      average: def.toDisplay(list.reduce((sum, s) => sum + s.value, 0) / list.length),
      appleAverage: apple === undefined ? undefined : def.toDisplay(apple),
    });
  }

  const steps = ownSource(all(STEPS));
  const a: WorkoutAnalysis = { workout: w, hasDetail: hasDetail(w, scan), sourceMatched: anyOwn, metrics };
  if (steps.length) {
    const count = new ActiveCumulative(steps, w);
    a.steps = count.at(w.end);
    const points = activeSeconds(w).filter((_, i) => i % 5 === 0)
      .map(t => ({ t: (t - w.start) / 1000, v: count.perMinute(t, CADENCE_WINDOW_MS) }));
    if (points.length) {
      // The overall cadence follows Apple Fitness: steps over the active (non-paused) time.
      a.cadence = {
        key: 'cadence', label: 'Kadencia', unit: 'lépés/perc', digits: 0,
        ...stats(points), average: a.steps / (w.durationS / 60), points, intervalS: typicalInterval(steps),
      };
    }
  }
  a.distanceM = workoutDistance(w);
  return a;
}

/** Total distance from the workout's own summary, in metres. */
export function workoutDistance(w: Workout): number | undefined {
  const sums = DISTANCE_TYPES.map(type => w.stats[type]?.sum).filter(sum => sum !== undefined);
  // A multisport workout has one distance per sport; the others have a single one that counts.
  if (w.activity === 'HKWorkoutActivityTypeSwimBikeRun' && sums.length) return sums.reduce((a, b) => a + b, 0);
  return sums[0];
}

const mid = (s: Sample) => (s.start + s.end) / 2;

/** Interval samples that overlap the workout, and instant samples within it. */
function during(s: Sample, w: Workout): boolean {
  return s.start === s.end ? s.start >= w.start && s.start <= w.end : s.start < w.end && s.end > w.start;
}

function stats(points: Point[]): { count: number; average: number; minimum: number; maximum: number } {
  let sum = 0, minimum = Infinity, maximum = -Infinity;
  for (const p of points) { sum += p.v; minimum = Math.min(minimum, p.v); maximum = Math.max(maximum, p.v); }
  return { count: points.length, average: sum / points.length, minimum, maximum };
}

/** Median gap between consecutive sample starts, in seconds. */
function typicalInterval(list: Sample[]): number {
  const starts = list.map(s => s.start).sort((a, b) => a - b);
  const gaps = starts.slice(1).map((t, i) => (t - starts[i]) / 1000).filter(g => g > 0).sort((a, b) => a - b);
  return gaps.length ? gaps[Math.floor(gaps.length / 2)] : 0;
}

/** The samples of one workout in a small, readable form (to download or share). */
export function workoutData(w: Workout, scan: ScanResult): object {
  const iso = (ms: number) => new Date(ms).toISOString();
  const samples: Record<string, object[]> = {};
  for (const [type, list] of scan.samples) {
    const inside = list.filter(s => during(s, w));
    if (inside.length)
      samples[type.replace('HKQuantityTypeIdentifier', '')] =
        inside.map(s => ({ start: iso(s.start), end: iso(s.end), value: s.value, source: s.source }));
  }
  return {
    note: 'Values in base units: m, m/s, s, W, count, count/min.',
    workout: { ...w, start: iso(w.start), end: iso(w.end), events: w.events.map(e => ({ ...e, date: iso(e.date) })) },
    samples,
  };
}
