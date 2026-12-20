// A small synthetic Apple Health export.xml with the same structure as a real one.

const WATCH = 'István Apple Watch-ja';
const PHONE = 'István iPhone-ja';
const Q = 'HKQuantityTypeIdentifier';

/** "2026-12-18 18:40:00 +0100" for a UTC epoch ms, in +0100. */
export function hd(ms: number): string {
  const d = new Date(ms + 3600_000).toISOString();
  return `${d.slice(0, 10)} ${d.slice(11, 19)} +0100`;
}

const rec = (type: string, src: string, unit: string, start: number, end: number, value: number) =>
  ` <Record type="${Q}${type}" sourceName="${src}" sourceVersion="11.2" unit="${unit}" creationDate="${hd(end)}" startDate="${hd(start)}" endDate="${hd(end)}" value="${value}"/>`;

export const RUN_START = Date.UTC(2026, 11, 18, 17, 40, 0);  // 18:40 local
export const RUN_S = 1800;                                     // 30 minutes, no pauses

export function syntheticExport(): string {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE HealthData [',
    '<!ELEMENT HealthData (ExportDate,Me,(Record|Correlation|Workout|ActivitySummary|ClinicalRecord)*)>',
    '<!ATTLIST Record',
    '  type          CDATA #REQUIRED',
    '>',
    ']>',
    '<HealthData locale="hu_HU">',
    ' <ExportDate value="2026-12-20 20:00:00 +0100"/>',
    ' <Me HKCharacteristicTypeIdentifierBiologicalSex="HKBiologicalSexMale"/>',
    rec('HeartRate', WATCH, 'count/min', RUN_START - 86400_000, RUN_START - 86400_000, 60), // day before
  ];
  // During the run: steps every 10 s from the watch (160 spm → 26.67 steps), the phone counts too.
  for (let s = 0; s < RUN_S; s += 10) {
    const t = RUN_START + s * 1000;
    lines.push(rec('StepCount', WATCH, 'count', t, t + 10_000, 160 / 6));
    lines.push(rec('HeartRate', WATCH, 'count/min', t, t, 140 + (s % 60) / 6));
    lines.push(rec('RunningGroundContactTime', WATCH, 'ms', t, t, 306));
    lines.push(rec('RunningVerticalOscillation', WATCH, 'cm', t, t, 9.5));
    lines.push(rec('RunningStrideLength', WATCH, 'm', t, t, 0.965));
    lines.push(rec('RunningPower', WATCH, 'W', t, t + 10_000, 250));
    lines.push(rec('RunningSpeed', WATCH, 'km/hr', t, t, 9.25));
  }
  for (let s = 0; s < RUN_S; s += 60) {
    const t = RUN_START + s * 1000;
    lines.push(rec('StepCount', PHONE, 'count', t, t + 60_000, 150));
    lines.push(rec('DistanceWalkingRunning', WATCH, 'km', t, t + 60_000, 0.154));
  }
  // A Body Mass record with a child element must not confuse the scanner.
  lines.push(` <Record type="${Q}BodyMass" sourceName="Egészség &amp; Co" unit="kg" startDate="${hd(RUN_START)}" endDate="${hd(RUN_START)}" value="80">`);
  lines.push('  <MetadataEntry key="HKWasUserEntered" value="1"/>');
  lines.push(' </Record>');

  const end = RUN_START + RUN_S * 1000;
  lines.push(
    ` <Workout workoutActivityType="HKWorkoutActivityTypeRunning" duration="30" durationUnit="min" sourceName="${WATCH}" sourceVersion="11.2" creationDate="${hd(end)}" startDate="${hd(RUN_START)}" endDate="${hd(end)}">`,
    '  <MetadataEntry key="HKIndoorWorkout" value="0"/>',
    `  <WorkoutEvent type="HKWorkoutEventTypeSegment" date="${hd(RUN_START)}" duration="6.5" durationUnit="min"/>`,
    `  <WorkoutStatistics type="${Q}DistanceWalkingRunning" startDate="${hd(RUN_START)}" endDate="${hd(end)}" sum="4.62" unit="km"/>`,
    `  <WorkoutStatistics type="${Q}HeartRate" startDate="${hd(RUN_START)}" endDate="${hd(end)}" average="144.6" minimum="140" maximum="149.8" unit="count/min"/>`,
    `  <WorkoutStatistics type="${Q}RunningGroundContactTime" startDate="${hd(RUN_START)}" endDate="${hd(end)}" average="306" unit="ms"/>`,
    `  <WorkoutActivity uuid="x" startDate="${hd(RUN_START)}" endDate="${hd(end)}" duration="30" durationUnit="min">`,
    `   <WorkoutStatistics type="${Q}DistanceWalkingRunning" startDate="${hd(RUN_START)}" endDate="${hd(end)}" sum="999" unit="km"/>`,
    '  </WorkoutActivity>',
    `  <WorkoutRoute sourceName="${WATCH}" startDate="${hd(RUN_START)}" endDate="${hd(end)}">`,
    '   <MetadataEntry key="HKMetadataKeySyncVersion" value="2"/>',
    '   <FileReference path="/workout-routes/route_2026-12-18_6.40pm.gpx"/>',
    '  </WorkoutRoute>',
    ' </Workout>',
    // An older-style workout with totals as attributes, and a self-closing one.
    ` <Workout workoutActivityType="HKWorkoutActivityTypeWalking" duration="20" durationUnit="min" totalDistance="1.5" totalDistanceUnit="km" sourceName="${PHONE}" startDate="2025-03-01 10:00:00 +0100" endDate="2025-03-01 10:20:00 +0100">`,
    ' </Workout>',
    ` <Workout workoutActivityType="HKWorkoutActivityTypeYoga" duration="15" durationUnit="min" sourceName="${WATCH}" startDate="2026-12-19 07:00:00 +0100" endDate="2026-12-19 07:15:00 +0100"/>`,
    ' <ActivitySummary dateComponents="2026-12-18" activeEnergyBurned="500"/>',
    '</HealthData>',
  );
  return lines.join('\n') + '\n';
}
