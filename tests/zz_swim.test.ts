import { it } from 'vitest';
import { openAsBlob, writeFileSync } from 'node:fs';
import { readExport } from '../src/health/read';
import { RECORD_TYPES } from '../src/health/names';
import { workoutData } from '../src/health/workout';
it('swim', async () => {
  const blob = await openAsBlob('/mnt/user-data/uploads/exportálás.zip');
  const r = await readExport(blob, { types: RECORD_TYPES, from: Date.UTC(2026, 10, 30), to: Date.UTC(2026, 11, 4) });
  for (const w of r.workouts.filter(w => w.activity.endsWith('Swimming') && w.start > Date.UTC(2026, 10, 30) && w.start < Date.UTC(2026, 11, 4))) {
    const day = new Date(w.start).toISOString().slice(0, 16);
    writeFileSync(`/tmp/hx/swim_${day}.json`, JSON.stringify(workoutData(w, r), null, 1));
    console.log('S', day, Math.round(w.durationS), Object.keys(w.stats).map(k => k.slice(24)).join(','), JSON.stringify(w.metadata));
  }
}, 600_000);
