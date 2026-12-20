import { describe, expect, it } from 'vitest';
import { ExportParser } from '../../src/health/export';
import { RECORD_TYPES } from '../../src/health/names';
import { parseGpx } from '../../src/health/gpx';
import { buildRows, canConvert, encodeActivity, totals } from '../../src/fit/activity';
import { MSG, dataMessages, parseFit, type DataMessage } from '../../src/fit/fit';
import { RUN_START, RUN_S, syntheticExport } from '../helpers/synth';

function scanOf(xml: string) {
  const p = new ExportParser({ types: RECORD_TYPES, from: 0, to: Infinity });
  p.push(xml);
  return p.result();
}

const field = (m: DataMessage, num: number) => m.vals[num];

// A fix every 5 s along a straight line, climbing from 80 m to 90 m.
const gpx = '<gpx><trk><trkseg>' + Array.from({ length: RUN_S / 5 + 1 }, (_, i) => {
  const f = i / (RUN_S / 5);
  const time = new Date(RUN_START + i * 5000).toISOString();
  return `<trkpt lon="${20.1 + f * 0.01}" lat="${46.25 + f * 0.01}"><ele>${80 + f * 10}</ele><time>${time}</time></trkpt>`;
}).join('') + '</trkseg></trk></gpx>';

describe('FIT activity', () => {
  const scan = scanOf(syntheticExport());
  const run = scan.workouts[0];
  const route = parseGpx(gpx);
  const rows = buildRows(run, scan, route);

  it('has one row per active second with every value', () => {
    expect(canConvert(run)).toBe(true);
    expect(canConvert(scan.workouts[2])).toBe(false);  // yoga
    expect(rows).toHaveLength(RUN_S + 1);
    const mid = rows[900];
    expect(mid.cadence).toBeCloseTo(160);
    expect(mid.stepLength).toBeCloseTo(0.965);
    expect(mid.groundContact).toBeCloseTo(0.306);
    expect(mid.verticalOsc).toBeCloseTo(0.095);
    expect(mid.speed).toBeCloseTo(9.25 / 3.6);
    expect(mid.lat).toBeCloseTo(46.255);
    expect(mid.altitude).toBeCloseTo(85);
    expect(rows.at(-1)!.distance).toBeCloseTo(4620);
  });

  it('writes a valid FIT file with the standard fields', () => {
    const t = totals(run, scan, rows);
    expect(t.steps).toBeCloseTo(4800);
    expect(t.avgCadence).toBeCloseTo(160);
    const file = parseFit(encodeActivity(run, rows, t));  // checks both CRCs
    const records = dataMessages(file.msgs, MSG.RECORD);
    expect(records).toHaveLength(RUN_S + 1);
    const r = records[900];
    expect(field(r, 4)).toBe(80);         // cadence, strides per minute
    expect(field(r, 85)).toBe(9650);      // step length, mm × 10
    expect(field(r, 41)).toBe(3060);      // stance time, ms × 10
    expect(field(r, 39)).toBe(950);       // vertical oscillation, mm × 10
    expect(field(r, 253)).toBe(Math.round(RUN_START / 1000) - 631065600 + 900);
    const session = dataMessages(file.msgs, MSG.SESSION)[0];
    expect(field(session, 5)).toBe(1);                 // running
    expect(field(session, 18)).toBe(80);               // avg cadence
    expect(field(session, 9)).toBe(462000);            // distance, cm
    expect(field(session, 10)).toBe(2400);             // strides
    expect(dataMessages(file.msgs, 34)).toHaveLength(1);
  });

  it('leaves pauses out of the records and marks them with timer events', () => {
    const paused = { ...run, events: [
      { type: 'HKWorkoutEventTypePause', date: RUN_START + 600_000, durationS: 0 },
      { type: 'HKWorkoutEventTypeResume', date: RUN_START + 660_000, durationS: 0 },
    ] };
    const pr = buildRows(paused, scan);
    expect(pr).toHaveLength(RUN_S + 1 - 59);
    const file = parseFit(encodeActivity(paused, pr, totals(paused, scan, pr)));
    const events = dataMessages(file.msgs, MSG.EVENT).map(e => field(e, 1));
    expect(events).toEqual([0, 4, 0, 4]);  // start, stop (pause), start (resume), stop
  });
});
