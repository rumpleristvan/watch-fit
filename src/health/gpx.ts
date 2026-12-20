// Workout routes in the Health export are GPX files: one <trkpt> per GPS fix.

export interface TrackPoint {
  time: number;   // epoch ms
  lat: number;
  lon: number;
  ele?: number;   // metres
}

const TRKPT = /<trkpt\b([^>]*)>([\s\S]*?)<\/trkpt>/g;

export function parseGpx(text: string): TrackPoint[] {
  const points: TrackPoint[] = [];
  for (const m of text.matchAll(TRKPT)) {
    const lat = Number(/lat="([^"]+)"/.exec(m[1])?.[1]);
    const lon = Number(/lon="([^"]+)"/.exec(m[1])?.[1]);
    const time = Date.parse(/<time>([^<]+)<\/time>/.exec(m[2])?.[1] ?? '');
    const ele = /<ele>([^<]+)<\/ele>/.exec(m[2])?.[1];
    if (Number.isFinite(lat) && Number.isFinite(lon) && Number.isFinite(time))
      points.push({ time, lat, lon, ele: ele === undefined ? undefined : Number(ele) });
  }
  return points.sort((a, b) => a.time - b.time);
}

/** Position at time t, interpolated between fixes at most maxGapMs apart. */
export function positionAt(points: TrackPoint[], t: number, maxGapMs = 10_000): TrackPoint | undefined {
  let lo = 0, hi = points.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (points[mid].time <= t) lo = mid + 1; else hi = mid; }
  const a = points[lo - 1], b = points[lo];
  if (a && a.time === t) return a;
  if (!a || !b || b.time - a.time > maxGapMs) return undefined;
  const f = (t - a.time) / (b.time - a.time);
  const mix = (x: number, y: number) => x + (y - x) * f;
  return {
    time: t, lat: mix(a.lat, b.lat), lon: mix(a.lon, b.lon),
    ele: a.ele !== undefined && b.ele !== undefined ? mix(a.ele, b.ele) : undefined,
  };
}
