// Totals per sport over a date range, like the yearly view of sports apps.

import type { Workout } from './export';
import { activityName } from './names';
import { workoutDistance } from './workout';

export interface SportTotals {
  key: string;        // activity type, swimming split into pool / open water
  name: string;
  count: number;
  durationS: number;
  distanceM: number;
}

/** Pool and open water swims are different sports in most apps. */
function sportOf(w: Workout): { key: string; name: string } {
  if (w.activity === 'HKWorkoutActivityTypeSwimming') {
    const open = w.metadata.HKSwimmingLocationType === '2';
    return open ? { key: 'swim-open', name: 'Nyílt vízi úszás' } : { key: 'swim-pool', name: 'Medencés úszás' };
  }
  return { key: w.activity, name: activityName(w.activity) };
}

/** Workouts starting in [from, to) (epoch ms), totalled per sport, longest total time first. */
export function summarize(workouts: Workout[], from: number, to: number): SportTotals[] {
  const bySport = new Map<string, SportTotals>();
  for (const w of workouts) {
    if (w.start < from || w.start >= to) continue;
    const { key, name } = sportOf(w);
    let t = bySport.get(key);
    if (!t) bySport.set(key, t = { key, name, count: 0, durationS: 0, distanceM: 0 });
    t.count++;
    t.durationS += w.durationS;
    t.distanceM += workoutDistance(w) ?? 0;
  }
  return [...bySport.values()].sort((a, b) => b.durationS - a.durationS);
}

export function total(rows: SportTotals[]): Omit<SportTotals, 'key' | 'name'> {
  const sum = (k: 'count' | 'durationS' | 'distanceM') => rows.reduce((n, r) => n + r[k], 0);
  return { count: sum('count'), durationS: sum('durationS'), distanceM: sum('distanceM') };
}
