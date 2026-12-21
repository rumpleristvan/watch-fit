import './style.css';
import { readExport, readRoute } from '../health/read';
import { parseGpx } from '../health/gpx';
import { buildRows, canConvert, encodeActivity, totals } from '../fit/activity';
import type { ScanResult, Workout } from '../health/export';
import { RECORD_TYPES, activityName } from '../health/names';
import { analyzeWorkout, hasDetail, workoutData, workoutDistance, type MetricSummary, type WorkoutAnalysis } from '../health/workout';
import { summarize, total } from '../health/summary';
import { chartSpan, lineChart, plotArea, type ChartSize } from './chart';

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
  $('tabs').hidden = true;
  $('summary').hidden = true;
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
  $('tabs').hidden = false;
  showTab('workouts');
  renderSummary();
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
  shownCharts = ready ? all : [];
  $('d-charts').innerHTML = shownCharts.map((m, i) => chartCard(m, w.durationS, i)).join('');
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

const chartColor = (m: MetricSummary) => COLORS[m.key] ?? 'var(--mint)';
const isPace = (m: MetricSummary) => m.unit === 'perc/km';

function chartCard(m: MetricSummary, durationS: number, index: number): string {
  return `<div class="chart" role="button" tabindex="0" data-index="${index}" aria-label="${m.label} nagyítása">`
    + `<h3>${m.label} <small>${m.unit}</small></h3>${lineChart(m.points, durationS, chartColor(m), isPace(m))}</div>`;
}

// ---------- full-screen chart ----------

let shownCharts: MetricSummary[] = [];
const zoom = $<HTMLDialogElement>('zoom');

const openZoomFrom = (target: EventTarget | null) => {
  const card = (target as HTMLElement).closest<HTMLElement>('.chart');
  if (card) openZoom(shownCharts[Number(card.dataset.index)]);
};
$('d-charts').addEventListener('click', e => openZoomFrom(e.target));
$('d-charts').addEventListener('keydown', e => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openZoomFrom(e.target); }
});
$('z-close').addEventListener('click', () => zoom.close());

function openZoom(m: MetricSummary): void {
  const durationS = selected!.durationS;
  // Wide chart in the window's proportions, leaving room for the title row.
  const size: ChartSize = { width: 1000, height: Math.round(Math.min(700, Math.max(300, 1000 * (innerHeight - 140) / innerWidth))) };
  $('z-title').innerHTML = `${m.label} <small>${m.unit}</small>`;
  $('z-value').textContent = '';
  const box = $('z-chart');
  box.innerHTML = lineChart(m.points, durationS, chartColor(m), isPace(m), size);
  const svg = box.querySelector('svg')!, cursor = svg.querySelector<SVGLineElement>('.cursor')!;
  const sorted = [...m.points].sort((a, b) => a.t - b.t);
  const span = chartSpan(m.points, durationS), { left, right } = plotArea(size);

  svg.addEventListener('pointermove', e => {
    const rect = svg.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * size.width;
    const t = ((x - left) / (right - left)) * span;
    const p = nearest(sorted, t);
    const px = left + (p.t / span) * (right - left);
    cursor.setAttribute('x1', String(px));
    cursor.setAttribute('x2', String(px));
    cursor.setAttribute('visibility', 'visible');
    const value = isPace(m) ? pace(p.v * 60) : p.v.toFixed(m.digits);
    $('z-value').textContent = `${duration(p.t)} · ${value} ${m.unit}`;
  });
  svg.addEventListener('pointerleave', () => cursor.setAttribute('visibility', 'hidden'));
  zoom.showModal();
}

/** The point closest in time to t (points sorted by time). */
function nearest(points: { t: number; v: number }[], t: number): { t: number; v: number } {
  let lo = 0, hi = points.length - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (points[mid].t < t) lo = mid + 1; else hi = mid; }
  const prev = points[lo - 1];
  return prev && t - prev.t < points[lo].t - t ? prev : points[lo];
}

// ---------- tabs ----------

$('tab-workouts').addEventListener('click', () => showTab('workouts'));
$('tab-summary').addEventListener('click', () => showTab('summary'));

function showTab(tab: 'workouts' | 'summary'): void {
  $('tab-workouts').setAttribute('aria-selected', String(tab === 'workouts'));
  $('tab-summary').setAttribute('aria-selected', String(tab === 'summary'));
  $('summary').hidden = tab !== 'summary';
  $('list-section').hidden = tab !== 'workouts';
  $('detail').hidden = tab !== 'workouts' || !selected;
}

// ---------- yearly summary ----------

const sFrom = $<HTMLInputElement>('s-from'), sTo = $<HTMLInputElement>('s-to');
const year = new Date().getFullYear();
sFrom.value = `${year}-01-01`;
sTo.value = `${year}-12-31`;
sFrom.addEventListener('change', renderSummary);
sTo.addEventListener('change', renderSummary);

/** "2026-12-31" → local midnight, epoch ms */
const localDay = (value: string) => { const [y, m, d] = value.split('-').map(Number); return new Date(y, m - 1, d).getTime(); };

function renderSummary(): void {
  if (!scan || !sFrom.value || !sTo.value) return;
  const from = localDay(sFrom.value), to = localDay(sTo.value) + 86400_000;  // the last day included
  const rows = summarize(scan.workouts, from, to);
  const t = total(rows);
  const hours = (s: number) => `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}`;
  const dist = (m: number) => (m >= 100_000 ? Math.round(m / 1000).toLocaleString('hu-HU') : (m / 1000).toFixed(m ? 1 : 0).replace('.', ','));
  $('s-total').innerHTML = [[String(t.count), 'edzés'], [hours(t.durationS), 'óra'], [dist(t.distanceM), 'km']]
    .map(([v, l]) => `<div class="tile"><b>${v}</b><span>${l}</span></div>`).join('');
  const longest = rows[0]?.durationS || 1;
  $('s-sports').innerHTML = rows.length ? rows.map(r => `<div class="sport">`
    + `<h3>${r.name}</h3>`
    + `<b>${r.count}<small>edzés</small></b><b>${hours(r.durationS)}<small>óra</small></b>`
    + `<b>${r.distanceM ? dist(r.distanceM) : '–'}<small>km</small></b>`
    + `<div class="meter"><span style="width:${(r.durationS / longest) * 100}%"></span></div></div>`).join('')
    : '<p class="hint">Ebben az időszakban nincs edzés.</p>';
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
