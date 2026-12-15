// Live road snapping, on the phone. Self-contained (no app imports) so it can be tested in plain Node.
//
// GPS puts you a few metres off the street and wobbles, so a raw track wanders across buildings and
// zig-zags along a straight road. The map already has every road near you (the vector tiles drawn for
// the 3D map), so each smoothed position is matched to the road you're most likely on and drawn there:
//  - near: the closer the road, measured against how precise the fix is;
//  - aligned: the road runs the way you're heading;
//  - continuous: the point lies where you'd be had you carried on from the last snapped point, which
//    keeps you on your road at junctions and next to parallel streets (a light form of the hidden
//    Markov map matching used by navigation apps);
//  - plausible: footpaths are unlikely at car speeds, and rails only at train speeds or once on them.
// Nothing leaves the phone. When no road fits, the position is left as it is.

export type RoadKind = 'major' | 'minor' | 'path' | 'rail';

/**
 * A road as a polyline of [lat, lon]. `oneway` is 1 when traffic runs in the order of the points, -1
 * against it, and 0 or missing both ways. Each side of a divided road is drawn as its own one-way line.
 */
export type Road = { kind: RoadKind; pts: [number, number][]; oneway?: number };

export type SnapState = {
  lat: number;
  lon: number;
  ts: number;
  kind: RoadKind;
  /** Direction of the matched segment, degrees. */
  dir: number;
  /** Fixes in a row that didn't fit the current road: two are needed before letting go of it. */
  misses: number;
} | null;

export type SnapInput = {
  lat: number;
  lon: number;
  ts: number;
  /** Accuracy in metres. */
  acc: number;
  /** Speed in m/s, 0 if unknown. */
  speed: number;
  /** Direction of travel in degrees, when known. */
  heading: number | null;
};

export type SnapResult = { lat: number; lon: number; snapped: boolean; state: SnapState };

const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;
/** Smallest angle between two directions, ignoring which way along the road. */
const across = (a: number, b: number) => {
  const d = Math.abs(((a - b + 540) % 360) - 180);
  return Math.min(d, 180 - d);
};

export function snapToRoads(p: SnapInput, roads: Road[], prev: SnapState): SnapResult {
  const kx = 111320 * Math.cos(rad(p.lat));
  const ky = 110540;
  // Everything in metres around the fix.
  const toXY = (lat: number, lon: number) => [(lon - p.lon) * kx, (lat - p.lat) * ky] as const;
  const radius = Math.min(40, Math.max(14, 1.5 * p.acc + 8));
  const sigma = Math.max(5, p.acc * 0.6);

  // Where carrying on from the last snapped point would put you.
  let expect: readonly [number, number] | null = null;
  const h = rad(p.heading ?? prev?.dir ?? 0);
  if (prev && p.ts - prev.ts < 15_000) {
    const dt = (p.ts - prev.ts) / 1000;
    const [x, y] = toXY(prev.lat, prev.lon);
    const go = p.speed * dt;
    expect = [x + go * Math.sin(h), y + go * Math.cos(h)];
  }

  let best: { cost: number; x: number; y: number; kind: RoadKind; dir: number } | null = null;
  let second = Infinity;
  for (const road of roads) {
    // Footpaths aren't driven at car speeds; rails only matter at train speeds or once you're on one.
    let prior = 0;
    if (road.kind === 'path') prior = p.speed > 8 ? 6 : p.speed > 5 ? 1.5 : 0;
    if (road.kind === 'rail') prior = prev?.kind === 'rail' ? 0 : p.speed > 20 ? 0.5 : 9;
    if (road.kind === 'major') prior = p.speed > 15 ? -0.5 : 0;
    for (let i = 0; i < road.pts.length - 1; i++) {
      const [ax, ay] = toXY(road.pts[i][0], road.pts[i][1]);
      const [bx, by] = toXY(road.pts[i + 1][0], road.pts[i + 1][1]);
      const dx = bx - ax;
      const dy = by - ay;
      const len2 = dx * dx + dy * dy;
      if (len2 < 0.01) continue;
      const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
      const fx = ax + t * dx;
      const fy = ay + t * dy;
      const d = Math.hypot(fx, fy);
      if (d > radius) continue;
      const dir = (deg(Math.atan2(dx, dy)) + 360) % 360;
      let cost = (d / sigma) ** 2 + prior;
      if (p.heading != null && p.speed > 1.5) {
        cost += (across(dir, p.heading) / 25) ** 2;
        // A one-way line running against you: usually the other side of a divided road. Mild, as
        // cyclists and runners do go against the flow.
        if (road.oneway && p.speed > 3) {
          const along = road.oneway > 0 ? dir : (dir + 180) % 360;
          if (Math.abs(((along - p.heading + 540) % 360) - 180) > 100) cost += 1.5;
        }
      }
      if (expect) {
        const ex = fx - expect[0];
        const ey = fy - expect[1];
        cost += (Math.hypot(ex, ey) / Math.max(15, p.acc)) ** 2;
        if (p.speed > 1.5) {
          // Sideways from where you were heading. Between fixes you drift a metre or two at most, so a
          // big sideways jump is GPS noise pulling toward a parallel road: the other side of a divided
          // road, a service road. Capped, so moving to a road that really is closer still wins.
          const side = Math.abs(ex * Math.cos(h) - ey * Math.sin(h));
          cost += Math.min((side / 4) ** 2, 4);
        }
      }
      if (!best || cost < best.cost) {
        if (best) second = Math.min(second, best.cost);
        best = { cost, x: fx, y: fy, kind: road.kind, dir };
      } else second = Math.min(second, cost);
    }
  }

  const unsnapped = (misses: number): SnapResult => ({
    lat: p.lat,
    lon: p.lon,
    snapped: false,
    state: prev && misses < 2 ? { ...prev, misses } : null,
  });
  if (!best || best.cost > 9) {
    // No road fits. Hold the last road through one odd fix before letting go.
    return unsnapped((prev?.misses ?? 0) + 1);
  }
  // Two roads fit about equally (a junction, parallel streets) and we weren't on either: don't guess.
  if (!prev && second - best.cost < 0.5) return unsnapped(2);

  const lat = p.lat + best.y / ky;
  const lon = p.lon + best.x / kx;
  return { lat, lon, snapped: true, state: { lat, lon, ts: p.ts, kind: best.kind, dir: best.dir, misses: 0 } };
}
