// Builds a FIT activity file (one record per second) from an Apple Watch workout in the
// Health export: GPS from the route, distance, speed, heart rate, cadence, power and
// running dynamics. Strava and other apps read these standard FIT fields.

import type { ScanResult, Workout } from '../health/export';
import { positionAt, type TrackPoint } from '../health/gpx';
import { ENERGY } from '../health/names';
import { CADENCE_WINDOW_MS, Cumulative, Instant, activeSeconds, pauses } from '../health/series';
import { FIT_EPOCH, MSG, buildFile, concat, u16le } from './fit';

const Q = 'HKQuantityTypeIdentifier';

/** FIT sport for the workouts the app can convert (on foot, where cadence means steps). */
const SPORTS: Record<string, number> = {
  HKWorkoutActivityTypeRunning: 1,
  HKWorkoutActivityTypeWalking: 11,
  HKWorkoutActivityTypeHiking: 17,
};

export const canConvert = (w: Workout) => w.activity in SPORTS;

/** One second of the workout; undefined where the watch has no value. */
export interface Row {
  time: number;           // epoch ms
  lat?: number;
  lon?: number;
  altitude?: number;      // m
  distance?: number;      // m from the start
  speed?: number;         // m/s
  heartRate?: number;     // bpm
  cadence?: number;       // steps per minute
  power?: number;         // W
  stepLength?: number;    // m
  groundContact?: number; // s
  verticalOsc?: number;   // m
}

/** Samples of one type around the workout, from the watch that recorded it when it has any
 *  (the iPhone counts steps and distance too). */
function samplesFor(w: Workout, scan: ScanResult, type: string) {
  const all = (scan.samples.get(Q + type) ?? []).filter(s => s.end >= w.start - 60_000 && s.start <= w.end + 60_000);
  const own = all.filter(s => s.source === w.source);
  return own.length ? own : all;
}

export function buildRows(w: Workout, scan: ScanResult, route: TrackPoint[] = []): Row[] {
  const samples = (type: string) => samplesFor(w, scan, type);
  const steps = new Cumulative(samples('StepCount'));
  const distance = new Cumulative(samples('DistanceWalkingRunning'));
  const hr = new Instant(samples('HeartRate'), 30_000);
  const speed = new Instant(samples('RunningSpeed'), 15_000);
  const power = new Instant(samples('RunningPower'), 15_000);
  const stepLength = new Instant(samples('RunningStrideLength'), 20_000);
  const contact = new Instant(samples('RunningGroundContactTime'), 20_000);
  const osc = new Instant(samples('RunningVerticalOscillation'), 20_000);
  const startDistance = distance.at(w.start);

  return activeSeconds(w).map(t => {
    const pos = positionAt(route, t);
    return {
      time: t,
      lat: pos?.lat, lon: pos?.lon, altitude: pos?.ele,
      distance: distance.isEmpty ? undefined : distance.at(t) - startDistance,
      speed: speed.at(t) ?? (distance.isEmpty ? undefined : distance.perMinute(t, 10_000) / 60),
      heartRate: hr.at(t),
      cadence: steps.isEmpty ? undefined : steps.perMinute(t, CADENCE_WINDOW_MS),
      power: power.at(t),
      stepLength: stepLength.at(t),
      groundContact: contact.at(t),
      verticalOsc: osc.at(t),
    };
  });
}

// ---------- encoding ----------

// FIT base types and their sizes / invalid values.
const ENUM = 0x00, UINT8 = 0x02, UINT16 = 0x84, SINT32 = 0x85, UINT32 = 0x86, UINT32Z = 0x8c;
const SIZE: Record<number, number> = { [ENUM]: 1, [UINT8]: 1, [UINT16]: 2, [SINT32]: 4, [UINT32]: 4, [UINT32Z]: 4 };
const INVALID: Record<number, number> = {
  [ENUM]: 0xff, [UINT8]: 0xff, [UINT16]: 0xffff, [SINT32]: 0x7fffffff, [UINT32]: 0xffffffff, [UINT32Z]: 0,
};
const MSG_ACTIVITY = 34;

type Field = [num: number, baseType: number];

/** Writes definition and data messages; one local message type per global message. */
class Writer {
  private parts: Uint8Array[] = [];
  private defs = new Map<number, { local: number; fields: Field[] }>();

  define(gnum: number, fields: Field[]): void {
    const local = this.defs.size;
    this.defs.set(gnum, { local, fields });
    this.parts.push(Uint8Array.from([0x40 | local, 0, 0, ...u16le(gnum), fields.length,
      ...fields.flatMap(([num, type]) => [num, SIZE[type], type])]));
  }

  /** values in field order; undefined or out-of-range values are written as invalid */
  write(gnum: number, values: (number | undefined)[]): void {
    const { local, fields } = this.defs.get(gnum)!;
    const size = fields.reduce((n, [, type]) => n + SIZE[type], 1);
    const bytes = new Uint8Array(size);
    const view = new DataView(bytes.buffer);
    bytes[0] = local;
    let o = 1;
    fields.forEach(([, type], i) => {
      let v = values[i] === undefined || !Number.isFinite(values[i]) ? INVALID[type] : Math.round(values[i]!);
      if (type === SINT32) {
        if (v < -0x7fffffff || v > 0x7ffffffe) v = INVALID[type];
        view.setInt32(o, v, true);
      } else {
        if (v < 0 || v >= INVALID[type] && type !== UINT32Z) v = INVALID[type];
        if (SIZE[type] === 1) view.setUint8(o, v);
        else if (SIZE[type] === 2) view.setUint16(o, v, true);
        else view.setUint32(o, v, true);
      }
      o += SIZE[type];
    });
    this.parts.push(bytes);
  }

  body(): Uint8Array { return concat(this.parts); }
}

const fitTime = (ms: number) => Math.round(ms / 1000) - FIT_EPOCH;
const semicircles = (deg?: number) => (deg === undefined ? undefined : deg * (2 ** 31 / 180));

export interface Totals {
  timerS: number;
  distanceM?: number;
  steps?: number;
  avgHr?: number; maxHr?: number;
  avgCadence?: number; maxCadence?: number;   // steps per minute
  avgPower?: number; maxPower?: number;
  avgSpeed?: number; maxSpeed?: number;
  calories?: number;
}

export function totals(w: Workout, scan: ScanResult, rows: Row[]): Totals {
  const avg = (k: keyof Row) => mean(rows.map(r => r[k]));
  const max = (k: keyof Row) => Math.max(...rows.map(r => r[k] ?? -Infinity));
  const finite = (v: number) => (Number.isFinite(v) ? v : undefined);
  const distanceM = rows.at(-1)?.distance;
  const stepCount = new Cumulative(samplesFor(w, scan, 'StepCount'));
  const steps = stepCount.isEmpty ? undefined : stepCount.at(w.end) - stepCount.at(w.start);
  return {
    timerS: Math.min(w.durationS, (w.end - w.start) / 1000),
    distanceM,
    steps,
    avgHr: avg('heartRate'), maxHr: finite(max('heartRate')),
    // Like Apple Fitness: steps over the active time.
    avgCadence: steps === undefined ? avg('cadence') : steps / (w.durationS / 60),
    maxCadence: finite(max('cadence')),
    avgPower: avg('power'), maxPower: finite(max('power')),
    avgSpeed: distanceM === undefined ? avg('speed') : distanceM / w.durationS,
    maxSpeed: finite(max('speed')),
    calories: w.stats[ENERGY]?.sum,
  };
}

export function encodeActivity(w: Workout, rows: Row[], t: Totals): Uint8Array {
  const f = new Writer();
  const sport = SPORTS[w.activity] ?? 0;
  const start = fitTime(w.start), end = fitTime(w.end);
  const elapsed = (w.end - w.start) / 1000;

  f.define(MSG.FILE_ID, [[0, ENUM], [1, UINT16], [2, UINT16], [3, UINT32Z], [4, UINT32]]);
  f.write(MSG.FILE_ID, [4 /* activity */, 255 /* development */, 0, start, start]);

  f.define(MSG.EVENT, [[253, UINT32], [0, ENUM], [1, ENUM]]);
  const TIMER = 0, START = 0, STOP_ALL = 4;
  f.write(MSG.EVENT, [start, TIMER, START]);

  f.define(MSG.RECORD, [
    [253, UINT32], [0, SINT32], [1, SINT32], [5, UINT32], [73, UINT32], [78, UINT32],
    [3, UINT8], [4, UINT8], [53, UINT8], [7, UINT16], [39, UINT16], [41, UINT16], [85, UINT16],
  ]);
  const spans = pauses(w);
  let p = 0;
  for (const r of rows) {
    // Pauses are timer stop/start events; no records are written while paused.
    while (p < spans.length && spans[p].to <= r.time) {
      f.write(MSG.EVENT, [fitTime(spans[p].from), TIMER, STOP_ALL]);
      f.write(MSG.EVENT, [fitTime(spans[p].to), TIMER, START]);
      p++;
    }
    // FIT running cadence: strides per minute, whole part plus 1/128 fractions
    const strides128 = r.cadence === undefined ? undefined : Math.round((r.cadence / 2) * 128);
    f.write(MSG.RECORD, [
      fitTime(r.time),
      semicircles(r.lat), semicircles(r.lon),
      r.distance === undefined ? undefined : r.distance * 100,
      r.speed === undefined ? undefined : r.speed * 1000,
      r.altitude === undefined ? undefined : (r.altitude + 500) * 5,
      r.heartRate,
      strides128 === undefined ? undefined : Math.floor(strides128 / 128),
      strides128 === undefined ? undefined : strides128 % 128,
      r.power,
      r.verticalOsc === undefined ? undefined : r.verticalOsc * 1000 * 10,   // mm, scale 10
      r.groundContact === undefined ? undefined : r.groundContact * 1000 * 10, // ms, scale 10
      r.stepLength === undefined ? undefined : r.stepLength * 1000 * 10,     // mm, scale 10
    ]);
  }
  f.write(MSG.EVENT, [end, TIMER, STOP_ALL]);

  const half = (v?: number) => (v === undefined ? undefined : v / 2);
  const common = [
    end, start, elapsed * 1000, t.timerS * 1000,
    t.distanceM === undefined ? undefined : t.distanceM * 100,
    half(t.steps), t.calories,
    t.avgSpeed === undefined ? undefined : t.avgSpeed * 1000,
    t.maxSpeed === undefined ? undefined : t.maxSpeed * 1000,
    t.avgHr, t.maxHr, half(t.avgCadence), half(t.maxCadence), t.avgPower, t.maxPower,
  ];
  const commonFields = (speed: number, hr: number, cad: number, pow: number): Field[] => [
    [253, UINT32], [2, UINT32], [7, UINT32], [8, UINT32], [9, UINT32], [10, UINT32], [11, UINT16],
    [speed, UINT16], [speed + 1, UINT16], [hr, UINT8], [hr + 1, UINT8], [cad, UINT8], [cad + 1, UINT8],
    [pow, UINT16], [pow + 1, UINT16],
  ];

  f.define(MSG.LAP, [...commonFields(13, 15, 17, 19), [0, ENUM], [1, ENUM], [25, ENUM]]);
  f.write(MSG.LAP, [...common, 9 /* lap */, 1 /* stop */, sport]);

  f.define(MSG.SESSION, [...commonFields(14, 16, 18, 20), [0, ENUM], [1, ENUM], [5, ENUM], [6, ENUM], [25, UINT16], [26, UINT16]]);
  f.write(MSG.SESSION, [...common, 8 /* session */, 1 /* stop */, sport, 0, 0, 1]);

  const local = end - new Date(w.end).getTimezoneOffset() * 60;
  f.define(MSG_ACTIVITY, [[253, UINT32], [0, UINT32], [1, UINT16], [2, ENUM], [3, ENUM], [4, ENUM], [5, UINT32]]);
  f.write(MSG_ACTIVITY, [end, t.timerS * 1000, 1, 0 /* manual */, 26 /* activity */, 1 /* stop */, local]);

  const header = Uint8Array.from([14, 0x20, ...u16le(2132), 0, 0, 0, 0, 0x2e, 0x46, 0x49, 0x54, 0, 0]);
  return buildFile(header, f.body());
}

function mean(values: (number | undefined)[]): number | undefined {
  const v = values.filter((x): x is number => x !== undefined && Number.isFinite(x));
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : undefined;
}
