import { describe, expect, it } from 'vitest';
import { Zip, ZipDeflate, ZipPassThrough, strToU8, zipSync } from 'fflate';
import { ExportParser, type ScanOptions } from '../../src/health/export';
import { readExport, isExportXml } from '../../src/health/read';
import { RECORD_TYPES } from '../../src/health/names';
import { analyzeWorkout, hasDetail, workoutData } from '../../src/health/workout';
import { parseHealthDate } from '../../src/health/units';
import { RUN_START, syntheticExport } from '../helpers/synth';

const ALL: ScanOptions = { types: RECORD_TYPES, from: 0, to: Infinity };

function parseInChunks(xml: string, size: number, opts = ALL) {
  const p = new ExportParser(opts);
  for (let i = 0; i < xml.length; i += size) p.push(xml.slice(i, i + size));
  return p.result();
}

describe('export.xml parser', () => {
  it('gives the same result whatever the chunk boundaries', () => {
    const xml = syntheticExport();
    const whole = parseInChunks(xml, xml.length);
    for (const size of [1, 7, 64, 1000]) expect(parseInChunks(xml, size)).toEqual(whole);
  });

  it('reads workouts, statistics directly under <Workout>, events and the route file', () => {
    const { workouts } = parseInChunks(syntheticExport(), 4096);
    expect(workouts.map(w => w.activity)).toEqual([
      'HKWorkoutActivityTypeRunning', 'HKWorkoutActivityTypeWalking', 'HKWorkoutActivityTypeYoga']);
    const run = workouts[0];
    expect(run.start).toBe(RUN_START);
    expect(run.durationS).toBe(1800);
    expect(run.stats.HKQuantityTypeIdentifierDistanceWalkingRunning.sum).toBeCloseTo(4620);  // not the 999 km inside WorkoutActivity
    expect(run.stats.HKQuantityTypeIdentifierRunningGroundContactTime.average).toBeCloseTo(0.306);
    expect(run.metadata.HKIndoorWorkout).toBe('0');
    expect(run.events).toHaveLength(1);
    expect(run.events[0].durationS).toBe(390);
    expect(run.routeFile).toBe('/workout-routes/route_2026-12-18_6.40pm.gpx');
    expect(workouts[1].stats.HKQuantityTypeIdentifierDistanceWalkingRunning.sum).toBeCloseTo(1500);  // old attribute style
    expect(workouts[2].events).toEqual([]);
  });

  it('keeps only the selected types inside the window', () => {
    const r = parseInChunks(syntheticExport(), 4096, { types: RECORD_TYPES, from: RUN_START - 3600_000, to: Infinity });
    expect(r.samples.get('HKQuantityTypeIdentifierHeartRate')).toHaveLength(180);  // not the day before
    expect(r.samples.has('HKQuantityTypeIdentifierBodyMass')).toBe(false);
  });

  it('parses Health dates with their offset', () => {
    expect(parseHealthDate('2026-12-18 18:40:00 +0100')).toBe(RUN_START);
  });
});

describe('workout analysis', () => {
  const scan = parseInChunks(syntheticExport(), 4096);
  const run = analyzeWorkout(scan.workouts[0], scan);
  const metric = (label: string) => run.metrics.find(m => m.label === label)!;

  it('counts the watch steps only and gives cadence like Fitness', () => {
    expect(run.sourceMatched).toBe(true);
    expect(run.steps).toBeCloseTo(4800);
    expect(run.cadence!.average).toBeCloseTo(160);
    expect(run.cadence!.intervalS).toBe(10);
  });

  it('converts running dynamics to display units', () => {
    expect(metric('Talajérintési idő').average).toBeCloseTo(306);
    expect(metric('Talajérintési idő').appleAverage).toBeCloseTo(306);
    expect(metric('Függőleges kilengés').average).toBeCloseTo(9.5);
    expect(metric('Lépéshossz').average).toBeCloseTo(96.5);
    expect(metric('Tempó').average).toBeCloseTo(6.486, 2);  // 6:29 /km
    expect(metric('Pulzus').maximum).toBeCloseTo(148.33, 1);
    expect(run.distanceM).toBeCloseTo(4620);
  });

  it('averages pace from the speed, not from the paces', () => {
    let n = 0;  // a minute at 10 km/h, a minute at 5 km/h, repeated: 7.5 km/h on average
    const xml = syntheticExport().replace(/(RunningSpeed".*?value=")9.25/g, (_, p) => p + (Math.floor(n++ / 6) % 2 ? 5 : 10));
    const s = parseInChunks(xml, 4096);
    expect(analyzeWorkout(s.workouts[0], s).metrics.find(m => m.label === 'Tempó')!.average).toBeCloseTo(8);
  });

  it('knows when the samples were not read', () => {
    const recent = parseInChunks(syntheticExport(), 4096, { types: RECORD_TYPES, from: RUN_START + 3600_000, to: Infinity });
    expect(hasDetail(recent.workouts[0], recent)).toBe(false);
    expect(hasDetail(recent.workouts[2], recent)).toBe(true);
  });

  it('exports one workout as plain data', () => {
    const data = workoutData(scan.workouts[0], scan) as { samples: Record<string, unknown[]> };
    expect(data.samples.StepCount).toHaveLength(180 + 30);
    expect(JSON.stringify(data)).not.toContain('BodyMass');
  });
});

describe('reading the file', () => {
  const xml = syntheticExport();
  const expected = parseInChunks(xml, xml.length);

  it('reads export.xml directly', async () => {
    expect(await readExport(new Blob([xml]), ALL)).toEqual(expected);
  });

  it('reads the ZIP (stored with data descriptors, as a streaming zipper writes it)', async () => {
    const parts: Uint8Array[] = [];
    const zip = new Zip((err, chunk) => { if (err) throw err; parts.push(chunk); });
    const add = (name: string, text: string) => {
      const f = new ZipDeflate(name, { level: 6 });
      zip.add(f);
      f.push(strToU8(text), true);
    };
    add('apple_health_export/export_cda.xml', '<ClinicalDocument/>');
    add('apple_health_export/export.xml', xml);
    add('apple_health_export/workout-routes/route_2026-12-18_6.40pm.gpx', '<gpx/>');
    zip.end();
    const seen: number[] = [];
    const r = await readExport(new Blob(parts as BlobPart[]), ALL, read => seen.push(read));
    expect(r).toEqual(expected);
    expect(seen.length).toBeGreaterThan(0);
  });

  it('finds the end of an entry even when its data contains the data-descriptor signature', async () => {
    const parts: Uint8Array[] = [];
    const zip = new Zip((err, chunk) => { if (err) throw err; parts.push(chunk); });
    const other = new ZipPassThrough('apple_health_export/electrocardiograms/ecg.csv');
    zip.add(other);
    other.push(strToU8('PK\x07\x08 looks like a data descriptor'), true);
    const f = new ZipPassThrough('apple_health_export/exportálás.xml');
    zip.add(f);
    f.push(strToU8(xml.replace('<HealthData', '<!-- PK\x07\x08 --><HealthData')), true);
    zip.end();
    expect(await readExport(new Blob(parts as BlobPart[]), ALL)).toEqual(expected);
  });

  it('reads a ZIP with sizes in the local headers', async () => {
    const z = zipSync({ 'apple_health_export/export.xml': strToU8(xml) });
    expect(await readExport(new Blob([z as BlobPart]), ALL)).toEqual(expected);
  });

  it('says so when the ZIP has no export', async () => {
    const z = zipSync({ 'other/readme.txt': strToU8('x') });
    await expect(readExport(new Blob([z as BlobPart]), ALL)).rejects.toThrow(/export\.xml/);
  });

  it('finds the export file, localised names included', () => {
    expect(isExportXml('apple_health_export/export.xml')).toBe(true);
    expect(isExportXml('apple_health_export/exportar.xml')).toBe(true);
    expect(isExportXml('apple_health_export/export_cda.xml')).toBe(false);
    expect(isExportXml('apple_health_export/electrocardiograms/ecg.xml')).toBe(false);
  });
});
