// Hungarian names for workout types and the metrics shown in the app.

const HK_Q = 'HKQuantityTypeIdentifier';

const ACTIVITIES: Record<string, string> = {
  Running: 'Futás', Walking: 'Gyaloglás', Hiking: 'Túrázás', Swimming: 'Úszás', Cycling: 'Kerékpározás',
  Rowing: 'Evezés', Elliptical: 'Elliptikus tréner', StairClimbing: 'Lépcsőzés', Yoga: 'Jóga',
  TraditionalStrengthTraining: 'Hagyományos erősítés', FunctionalStrengthTraining: 'Funkcionális erősítés',
  HighIntensityIntervalTraining: 'HIIT', CoreTraining: 'Törzsedzés', Cooldown: 'Levezetés',
  MixedCardio: 'Vegyes kardió', CrossTraining: 'Crosstréning', Pilates: 'Pilates', Dance: 'Tánc',
  SwimBikeRun: 'Triatlon', PaddleSports: 'Evezős vízisport', Transition: 'Átmenet', Other: 'Egyéb',
};

export function activityName(hkType: string): string {
  const short = hkType.replace('HKWorkoutActivityType', '');
  return ACTIVITIES[short] ?? short;
}

export interface MetricDef {
  type: string;                       // HKQuantityTypeIdentifier...
  label: string;
  unit: string;                       // display unit
  toDisplay: (base: number) => number;  // from base unit (units.ts)
  digits: number;
}

const same = (v: number) => v;

/** Sample-based metrics, in the order they are shown. */
export const METRICS: MetricDef[] = [
  { type: `${HK_Q}HeartRate`, label: 'Pulzus', unit: 'bpm', toDisplay: same, digits: 0 },
  { type: `${HK_Q}RunningSpeed`, label: 'Tempó', unit: 'perc/km', toDisplay: v => (v > 0 ? 1000 / v / 60 : NaN), digits: 2 },
  { type: `${HK_Q}RunningPower`, label: 'Futóteljesítmény', unit: 'W', toDisplay: same, digits: 0 },
  { type: `${HK_Q}RunningStrideLength`, label: 'Lépéshossz', unit: 'cm', toDisplay: v => v * 100, digits: 1 },
  { type: `${HK_Q}RunningGroundContactTime`, label: 'Talajérintési idő', unit: 'ms', toDisplay: v => v * 1000, digits: 0 },
  { type: `${HK_Q}RunningVerticalOscillation`, label: 'Függőleges kilengés', unit: 'cm', toDisplay: v => v * 100, digits: 1 },
  { type: `${HK_Q}CyclingCadence`, label: 'Pedálfordulat', unit: 'rpm', toDisplay: same, digits: 0 },
  { type: `${HK_Q}CyclingPower`, label: 'Kerékpáros teljesítmény', unit: 'W', toDisplay: same, digits: 0 },
];

export const STEPS = `${HK_Q}StepCount`;
export const DISTANCE_TYPES = [
  `${HK_Q}DistanceWalkingRunning`, `${HK_Q}DistanceSwimming`, `${HK_Q}DistanceCycling`,
];
export const SWIM_STROKES = `${HK_Q}SwimmingStrokeCount`;
export const ENERGY = `${HK_Q}ActiveEnergyBurned`;

/** Record types the app keeps while reading the export. */
export const RECORD_TYPES = new Set([...METRICS.map(m => m.type), STEPS, ...DISTANCE_TYPES, SWIM_STROKES]);
