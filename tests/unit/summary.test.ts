import { expect, it } from 'vitest';
import { ExportParser } from '../../src/health/export';
import { RECORD_TYPES } from '../../src/health/names';
import { workoutDistance } from '../../src/health/workout';
import { summarize, total } from '../../src/health/summary';
import { syntheticExport } from '../helpers/synth';

it('totals workouts per sport within the range, longest time first', () => {
  const p = new ExportParser({ types: RECORD_TYPES, from: 0, to: 0 });
  p.push(syntheticExport());
  const { workouts } = p.result();
  // synthetic export: a 30 min run (4.62 km) on 2026-12-18, 15 min yoga on 2026-12-19, a walk in 2025
  const rows = summarize(workouts, Date.UTC(2026, 0, 1), Date.UTC(2027, 0, 1));
  expect(rows.map(r => [r.name, r.count, r.durationS, Math.round(r.distanceM)])).toEqual([
    ['Futás', 1, 1800, 4620],
    ['Jóga', 1, 900, 0],
  ]);
  expect(total(rows)).toEqual({ count: 2, durationS: 2700, distanceM: 4620 });
  expect(summarize(workouts, Date.UTC(2025, 0, 1), Date.UTC(2026, 0, 1)).map(r => r.name)).toEqual(['Gyaloglás']);
});

it('adds up the distances of a triathlon', () => {
  const stat = (type: string, sum: number) => `<WorkoutStatistics type="HKQuantityTypeIdentifier${type}" sum="${sum}" unit="km"/>`;
  const p = new ExportParser({ types: RECORD_TYPES, from: 0, to: 0 });
  p.push('<Workout workoutActivityType="HKWorkoutActivityTypeSwimBikeRun" duration="60" durationUnit="min" '
    + 'startDate="2026-06-01 10:00:00 +0200" endDate="2026-06-01 11:00:00 +0200">'
    + stat('DistanceSwimming', 0.75) + stat('DistanceCycling', 20) + stat('DistanceWalkingRunning', 5) + '</Workout>');
  expect(workoutDistance(p.result().workouts[0])).toBeCloseTo(25_750);
});
