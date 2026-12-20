import './style.css';
import { readExport, readRoute } from '../health/read';
import { parseGpx } from '../health/gpx';
import { buildRows, canConvert, encodeActivity, totals } from '../fit/activity';
import type { ScanResult, Workout } from '../health/export';
import { RECORD_TYPES, activityName } from '../health/names';
import { analyzeWorkout, hasDetail, workoutData, workoutDistance, type MetricSummary, type WorkoutAnalysis } from '../health/workout';
import { lineChart } from './chart';

const DETAIL_DAYS = 180;  // samples of workouts this recent are kept on the first read

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const fileInput = $<HTMLInputElement>('file');
const drop = $('drop');
const err = $('err');

let file: File | null = null;
let scan: ScanResult | null = null;
let selected: Workout | null = null;
const extraScans = new Map<Workout, ScanResult>();  // older workouts read on request

// ---------- reading ----------

fileInput.addEventListener('change', () => { if (fileInput.files?.[0]) open(fileInput.files[0]); });
drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', e => {
  e.preventDefault();
  drop.classList.remove('over');
  const f = e.dataTransfer?.files[0];
  if (f) open(f);
});

async function open(f: File): Promise<void> {
  showError('');
  file = f;
  scan = null;
  selected = null;
  extraScans.clear();
  $('list-section').hidden = true;
  $('detail').hidden = true;
  try {
    scan = await withProgress(`${f.name} olvasása`, f, progress =>
      readExport(f, { types: RECORD_TYPES, from: Date.now() - DETAIL_DAYS * 86400_000, to: Infinity }, progress));
  } catch (e) {
    showError(`A fájl nem olvasható: ${(e as Error).message}`);
    return;
  }
  if (!scan.workouts.length) { showError('A fájlban nincs edzés.'); return; }
  scan.workouts.sort((a, b) => b.start - a.start);
  fillTypes();
  renderList();
}

async function withProgress<T>(label: string, f: File, run: (p: (read: number, total: number) => void) => Promise<T>): Promise<T> {
  const box = $('progress'), bar = $('bar'), text = $('progress-text');
  box.hidden = false;
  const started = performance.now();
  try {
    return await run((read, total) => {
      bar.style.width = `${(read / total) * 100}%`;
      text.textContent = `${label}: ${mb(read)} / ${mb(total)} MB · ${Math.round((performance.now() - started) / 1000)} s`;
    });
  } finally {
    box.hidden = true;
  }
}

const mb = (bytes: number) => (bytes / 1e6).toFixed(0);

// ---------- workout list ----------

const typeSelect = $<HTMLSelectElement>('type');
typeSelect.addEventListener('change', renderList);

function fillTypes(): void {
  const counts = new Map<string, number>();
  for (const w of scan!.workouts) counts.set(w.activity, (counts.get(w.activity) ?? 0) + 1);
  const types = [...counts].sort((a, b) => b[1] - a[1]);
  typeSelect.innerHTML = `<option value="">Mind (${scan!.workouts.length})</option>`
    + types.map(([t, n]) => `<option value="${t}">${activityName(t)} (${n})</option>`).join('');
  typeSelect.value = counts.has('HKWorkoutActivityTypeRunning') ? 'HKWorkoutActivityTypeRunning' : '';
}

function renderList(): void {
  const type = typeSelect.value;
  const list = scan!.workouts.filter(w => !type || w.activity === type);
  $('list-hint').textContent = `${list.length} edzés, a legfrissebbel kezdve. Válassz egyet a részletekhez.`;
  const rows = $('rows');
  rows.innerHTML = '';
  for (const w of list) {
    const tr = document.createElement('tr');
    tr.tabIndex = 0;
    tr.setAttribute('aria-selected', String(w === selected));
    const ready = hasDetail(w, scan!) || extraScans.has(w);
    const dist = workoutDistance(w);
    tr.innerHTML = `<td class="mono">${dateTime(w.start)}</td><td>${activityName(w.activity)}</td>`
      + `<td class="num">${duration(w.durationS)}</td><td class="num">${dist ? km(dist) : '–'}</td>`
      + `<td class="tag">${escapeHtml(w.source)}</td>`
      + `<td class="tag${ready ? ' ok' : ''}">${ready ? 'beolvasva' : 'újraolvasással'}</td>`;
    const pick = () => select(w);
    tr.addEventListener('click', pick);
    tr.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
    rows.append(tr);
  }
  $('list-section').hidden = false;
}

function select(w: Workout): void {
  selected = w;
  renderList();
  renderDetail();
  $('detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ---------- one workout ----------

$('d-load').addEventListener('click', async () => {
  const w = selected!, btn = $<HTMLButtonElement>('d-load');
  btn.disabled = true;
  try {
    const margin = 60_000;
    const extra = await withProgress('Az edzés adatainak beolvasása', file!, progress =>
      readExport(file!, { types: RECORD_TYPES, from: w.start - margin, to: w.end + margin }, progress));
    extraScans.set(w, extra);
  } catch (e) {
    showError(`A fájl nem olvasható: ${(e as Error).message}`);
  } finally {
    btn.disabled = false;
  }
  renderList();
  renderDetail();
});

$('d-json').addEventListener('click', () => {
  const w = selected!;
  const data = workoutData(w, scanFor(w));
  download(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }), fileName(w, 'json'));
});

$('d-fit').addEventListener('click', async () => {
  const w = selected!, btn = $<HTMLButtonElement>('d-fit');
  btn.disabled = true;
  try {
    const gpx = w.routeFile ? await readRoute(file!, w.routeFile) : null;
    const scanned = scanFor(w);
    const rows = buildRows(w, scanned, gpx ? parseGpx(gpx) : []);
    const bytes = encodeActivity(w, rows, totals(w, scanned, rows));
    download(new Blob([bytes as BlobPart], { type: 'application/octet-stream' }), fileName(w, 'fit'));
  } catch (e) {
    showError(`A FIT nem készült el: ${(e as Error).message}`);
  } finally {
    btn.disabled = false;
  }
});

function download(blob: Blob, name: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const fileName = (w: Workout, ext: string) =>
  `${activityName(w.activity)}_${isoLocal(w.start)}.${ext}`.replace(/[^\p{L}\d._-]/gu, '_');

const scanFor = (w: Workout) => extraScans.get(w) ?? scan!;

function renderDetail(): void {
  const w = selected!;
  const a = analyzeWorkout(w, scanFor(w));
  const ready = a.hasDetail || extraScans.has(w);
  $('detail').hidden = false;
  $('d-title').textContent = `${activityName(w.activity)} · ${dateTime(w.start)}`;
  $('d-load').hidden = ready;
  $('d-json').hidden = !ready;
  $('d-fit').hidden = !ready || !canConvert(w);

  $('d-note').textContent = !ready
    ? `Ez az edzés ${DETAIL_DAYS} napnál régebbi; a mért adatokhoz az oldal még egyszer végigolvassa a fájlt.`
    : !a.sourceMatched && (a.metrics.length || a.steps)
      ? `Az adatok nem az edzést rögzítő eszköztől (${w.source}) származnak.`
      : ready && canConvert(w) && !w.routeFile
        ? 'Ehhez az edzéshez nincs útvonal az exportban; a FIT GPS nélkül készül.'
        : '';

  $('d-tiles').innerHTML = tiles(a, ready);
  const table = $<HTMLTableElement>('d-metrics');
  const all = [...(a.cadence ? [a.cadence] : []), ...a.metrics];
  table.hidden = !ready || !all.length;
  table.tBodies[0].innerHTML = all.map(metricRow).join('');
  $('d-charts').innerHTML = ready ? all.map(m => chartCard(m, w.durationS)).join('') : '';
}

function tiles(a: WorkoutAnalysis, ready: boolean): string {
  const w = a.workout;
  const items: [string, string, boolean?][] = [
    [duration(w.durationS), 'aktív idő'],
    [a.distanceM ? `${km(a.distanceM)} km` : '–', 'táv'],
  ];
  if (a.distanceM && /Running|Walking|Hiking/.test(w.activity)) items.push([pace(w.durationS / (a.distanceM / 1000)), 'átlagtempó /km']);
  const hr = w.stats.HKQuantityTypeIdentifierHeartRate?.average;
  if (hr) items.push([String(Math.round(hr)), 'átlagpulzus']);
  if (ready && a.steps) items.push([String(Math.round(a.steps)), 'lépés']);
  if (ready && a.cadence) items.push([String(Math.round(a.cadence.average)), 'kadencia, lépés/perc', true]);
  return items.map(([v, l, key]) => `<div class="tile${key ? ' key' : ''}"><b>${v}</b><span>${l}</span></div>`).join('');
}

function metricRow(m: MetricSummary): string {
  const f = (v: number | undefined) => (v === undefined ? '–' : m.unit === 'perc/km' ? pace(v * 60) : v.toFixed(m.digits));
  return `<tr><td>${m.label} <span class="tag">${m.unit}</span></td>`
    + `<td class="num">${f(m.average)}</td><td class="num">${f(m.appleAverage)}</td>`
    + `<td class="num">${f(m.minimum)}</td><td class="num">${f(m.maximum)}</td>`
    + `<td class="num">${m.count}</td><td class="num">${m.intervalS ? `${round(m.intervalS)} s` : '–'}</td></tr>`;
}

const COLORS: Record<string, string> = { cadence: 'var(--orange)', HKQuantityTypeIdentifierHeartRate: '#d63a4a' };

function chartCard(m: MetricSummary, durationS: number): string {
  const color = COLORS[m.key] ?? 'var(--mint)';
  return `<div class="chart"><h3>${m.label} <small>${m.unit}</small></h3>${lineChart(m.points, durationS, color, m.unit === 'perc/km')}</div>`;
}

// ---------- formatting ----------

function dateTime(ms: number): string {
  return new Date(ms).toLocaleString('hu-HU', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function isoLocal(ms: number): string {
  const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16).replace('T', '_').replace(':', '');
}

function duration(s: number): string {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = Math.round(s % 60);
  const mm = String(m).padStart(h ? 2 : 1, '0'), ss = String(sec).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

const pace = (secPerKm: number) => duration(secPerKm);
const km = (m: number) => (m / 1000).toFixed(2);
const round = (v: number) => (v < 10 ? v.toFixed(1).replace(/\.0$/, '') : String(Math.round(v)));

function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

function showError(text: string): void {
  err.textContent = text;
  err.style.display = text ? 'block' : 'none';
}

// ---------- offline ----------

if ('serviceWorker' in navigator && import.meta.env.PROD)
  navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js').catch(() => { /* offline support is optional */ });
