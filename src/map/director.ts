// The camera director: decides how the chase camera frames the road, a fix at a time.
//
//  - Cruising, it zooms out as you speed up and tilts to see further ahead.
//  - Coming up to a turn, it closes in and tilts up as you reach it, framing you, the turn and the
//    road out of it, and turns a little toward the exit so you can see the street you're turning into. As the camera closes in, the 3D buildings rise around the junction (see style.ts).
//  - Junctions that are easy to get wrong get the treatment sooner and closer, and are marked on the
//    map: forks and slight bends where the wrong road is only a few degrees off, many-armed junctions,
//    roundabouts, and turns that come straight after another.
//
// Self-contained (no app or React imports) so it can be run and tested in Node.
import type { LatLon, Route, Turn } from '@/lib/route';
import type { Road } from '@/lib/snap';

const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** 0 at `a`, 1 at `b`, smooth in between (either way round). */
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Signed difference b − a in degrees, in (−180, 180]. */
export const angleDiff = (a: number, b: number) => ((((b - a) % 360) + 540) % 360) - 180;

/** Compass bearing from a to b, degrees. */
export function bearing(a: LatLon, b: LatLon): number {
  const y = (b[1] - a[1]) * Math.cos(rad((a[0] + b[0]) / 2));
  const x = b[0] - a[0];
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

/** A point `m` metres from `p` on compass bearing `b`. */
export function offset(p: LatLon, b: number, m: number): LatLon {
  return [p[0] + (m * Math.cos(rad(b))) / 110540, p[1] + (m * Math.sin(rad(b))) / (111320 * Math.cos(rad(p[0])))];
}

/** The point `s` metres along a route. */
export function pointAt(route: Route, s: number): LatLon {
  const { shape, cum } = route;
  if (s <= 0) return shape[0];
  if (s >= route.lengthM) return shape[shape.length - 1];
  let lo = 0, hi = cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= s) lo = mid;
    else hi = mid;
  }
  const seg = cum[hi] - cum[lo];
  const t = seg > 0 ? (s - cum[lo]) / seg : 0;
  const a = shape[lo], b = shape[hi];
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/** The route between `from` and `to` metres along it. */
export function slice(route: Route, from: number, to: number): LatLon[] {
  const a = clamp(from, 0, route.lengthM);
  const b = clamp(to, 0, route.lengthM);
  const out: LatLon[] = [pointAt(route, a)];
  for (let k = 0; k < route.shape.length; k++) if (route.cum[k] > a && route.cum[k] < b) out.push(route.shape[k]);
  out.push(pointAt(route, b));
  return out;
}

/** Which way the route goes into and out of a turn, measured over ~20 m so kinks don't fool it. */
export function turnBearings(route: Route, turn: Turn) {
  const s = route.cum[turn.at];
  const at = pointAt(route, s);
  return { at, s, inB: bearing(pointAt(route, s - 20), at), outB: bearing(at, pointAt(route, s + 20)) };
}

/**
 * The roads leaving a junction, as compass bearings: for every road that passes within a few metres
 * of it, the direction of each arm, measured 25 m out. Arms within 15° of each other count once.
 */
export function junctionArms(center: LatLon, roads: Road[], within = 10, reach = 25): number[] {
  const kx = 111320 * Math.cos(rad(center[0]));
  const xy = (p: LatLon) => [(p[1] - center[1]) * kx, (p[0] - center[0]) * 110540] as const;
  const arms: number[] = [];
  const addArm = (b: number) => {
    if (!arms.some((a) => Math.abs(angleDiff(a, b)) < 15)) arms.push(b);
  };
  for (const r of roads) {
    if (r.kind === 'rail') continue;
    const pts = r.pts.map(xy);
    // Closest point of the road to the junction, and how far along the road it is.
    let best = { d: Infinity, k: 0, t: 0 };
    for (let k = 0; k < pts.length - 1; k++) {
      const [ax, ay] = pts[k];
      const [bx, by] = pts[k + 1];
      const dx = bx - ax, dy = by - ay;
      const len2 = dx * dx + dy * dy;
      const t = len2 > 0 ? clamp(-(ax * dx + ay * dy) / len2, 0, 1) : 0;
      const d = Math.hypot(ax + t * dx, ay + t * dy);
      if (d < best.d) best = { d, k, t };
    }
    if (best.d > within) continue;
    // Walk `reach` metres each way along the road from there; an arm that runs out early is a road
    // ending at the junction (it only counts if it got a few metres out).
    for (const dir of [1, -1]) {
      let [px, py] = [
        pts[best.k][0] + (pts[best.k + 1][0] - pts[best.k][0]) * best.t,
        pts[best.k][1] + (pts[best.k + 1][1] - pts[best.k][1]) * best.t,
      ];
      let left = reach;
      let k = dir > 0 ? best.k + 1 : best.k;
      let walked = 0;
      while (left > 0 && k >= 0 && k < pts.length) {
        const [qx, qy] = pts[k];
        const step = Math.hypot(qx - px, qy - py);
        if (step >= left) {
          px += ((qx - px) * left) / step;
          py += ((qy - py) * left) / step;
          walked += left;
          left = 0;
        } else {
          px = qx;
          py = qy;
          walked += step;
          left -= step;
          k += dir;
        }
      }
      if (walked >= 8) addArm((deg(Math.atan2(px, py)) + 360) % 360);
    }
  }
  return arms;
}

/** Valhalla maneuver types for roundabouts, forks, ramps, merges and keep-left/right. */
const ROUNDABOUT = new Set([26, 27]);
const FORKISH = new Set([9, 16, 17, 18, 19, 20, 21, 22, 23, 24, 37, 38]);

export type Confusion = {
  /** 0 (plain) to 1 (easy to get wrong). */
  score: number;
  /** Roads leaving the junction, not counting the one you came in on. */
  exits: number;
  /** How far, in degrees, the nearest wrong road is from the right one. */
  nearestWrong: number | null;
};

/**
 * How easy a turn is to get wrong. Uses the roads the map has drawn around the junction when it has
 * them, and the kind of turn and what follows it either way.
 */
export function confusion(route: Route, turn: Turn, roads: Road[]): Confusion {
  const { at, s, inB, outB } = turnBearings(route, turn);
  const back = (inB + 180) % 360;
  const arms = junctionArms(at, roads).filter((b) => Math.abs(angleDiff(b, back)) > 25);
  const wrong = arms.filter((b) => Math.abs(angleDiff(b, outB)) > 12);
  const nearestWrong = wrong.length ? Math.min(...wrong.map((b) => Math.abs(angleDiff(b, outB)))) : null;

  let score = 0;
  // Many ways out.
  score += clamp((arms.length - 2) * 0.15, 0, 0.45);
  // The wrong road is close in angle to the right one: a fork or a bend with a side road.
  if (nearestWrong != null) score += nearestWrong < 30 ? 0.45 : nearestWrong < 55 ? 0.25 : 0;
  if (ROUNDABOUT.has(turn.type)) score += 0.35;
  if (FORKISH.has(turn.type)) score += 0.15;
  // Another turn right after this one.
  const i = route.turns.indexOf(turn);
  const after = route.turns[i + 1];
  if (after && route.cum[after.at] - s < 80) score += 0.3;
  return { score: clamp(score, 0, 1), exits: arms.length, nearestWrong };
}

export type ShotInput = {
  lat: number;
  /** Your heading, degrees, or null when standing still. */
  heading: number | null;
  /** m/s */
  speed: number;
  /** Map view height in points. */
  height: number;
  /** Navigation, when following a planned route. */
  nav?: {
    route: Route;
    /** Metres along the route. */
    along: number;
    next: Turn | null;
    toNext: number;
    /** The turn you've just passed, if any, and its confusion score. */
    prev: Turn | null;
    prevScore: number;
    /** The next turn's confusion score. */
    score: number;
  } | null;
};

export type Shot = {
  zoom: number;
  pitch: number;
  bearing: number;
  /** 0 cruising … 1 right at a turn. */
  focus: number;
  /** Whether the next turn is close enough to draw on the map. */
  showTurn: boolean;
};

/** Highest tilt the phone's map allows. */
export const MAX_PITCH = 60;
/** MapLibre's metres per point at zoom 0 on the equator (512-point tiles). */
const M_PER_PT_Z0 = 78271.517;

/** The zoom where `metres` of road straight ahead fills `points` of screen at a tilt. */
function zoomToFit(lat: number, metres: number, points: number, pitch: number) {
  // A tilted view squeezes the road ahead by about cos(tilt).
  const mpp = (metres * Math.cos(rad(pitch))) / Math.max(points, 1);
  return Math.log2((M_PER_PT_Z0 * Math.cos(rad(lat))) / mpp);
}

/** The camera for this moment. Call once per fix; the map glides from one to the next. */
export function directShot(p: ShotInput): Shot {
  const v = Math.max(0, p.speed);
  // Cruise: zoom out as you go faster (about one level each time speed doubles), tilt to see ahead.
  const cruiseZoom = clamp(18.3 - Math.log2(Math.max(v, 2.5) / 2.5), 15, 18.2);
  const cruisePitch = clamp(50 + v * 0.5, 50, 58);
  const heading = p.heading ?? 0;
  const nav = p.nav;
  if (!nav || !nav.next) return { zoom: cruiseZoom, pitch: cruisePitch, bearing: heading, focus: 0, showTurn: false };

  const { route, next, toNext, score } = nav;
  // Start framing the turn sooner the faster you are and the harder the junction.
  const engage = Math.max(110, v * 13) * (1 + 0.8 * score);
  const close = Math.max(18, v * 2.5);
  const tIn = smooth(engage, close, toNext);
  // Ease back out over the first stretch after a turn, starting from where the turn left the camera.
  const since = nav.prev ? nav.along - route.cum[nav.prev.at] : Infinity;
  const tOut = 1 - smooth(0, Math.max(35, v * 4), since);
  const focus = Math.max(tIn, tOut);
  const maxZoom = (s: number) => 18.6 + 0.4 * s;

  // Fit you, the turn and a bit of the road out of it in the top ~60% of the view.
  const exit = 35 + 30 * score;
  const fit = zoomToFit(p.lat, Math.min(toNext, engage) + exit, p.height * 0.6, MAX_PITCH);
  const turnZoom = clamp(fit, cruiseZoom - 1, maxZoom(score));
  const zoom = tIn >= tOut ? lerp(cruiseZoom, turnZoom, tIn) : lerp(cruiseZoom, maxZoom(nav.prevScore), tOut);
  const pitch = lerp(cruisePitch, MAX_PITCH, focus);

  // Close to the turn, swing the view part of the way toward the exit so the new street is in view.
  const { outB } = turnBearings(route, next);
  const swing = clamp(angleDiff(heading, outB), -100, 100) * 0.3 * smooth(0.55, 1, tIn);
  return {
    zoom,
    pitch,
    bearing: (heading + swing + 360) % 360,
    focus,
    showTurn: toNext < engage * 1.25,
  };
}

/**
 * The turn drawn on the road: a white arrow along the route through the turn, and for junctions that
 * are easy to get wrong, a glowing ring standing round it. GeoJSON features, tagged by `part`.
 */
export function turnMarks(route: Route, turn: Turn, score: number): GeoJSON.FeatureCollection {
  const s = route.cum[turn.at];
  const shaft = slice(route, s - 28, s + 18);
  const end = shaft[shaft.length - 1];
  const dir = bearing(shaft[Math.max(0, shaft.length - 2)], end);
  const head: LatLon[] = [offset(end, dir - 90, 6.5), offset(end, dir, 9), offset(end, dir + 90, 6.5)];
  const ll = (p: LatLon) => [p[1], p[0]];
  const features: GeoJSON.Feature[] = [
    { type: 'Feature', properties: { part: 'shaft' }, geometry: { type: 'LineString', coordinates: shaft.map(ll) } },
    { type: 'Feature', properties: { part: 'head' }, geometry: { type: 'Polygon', coordinates: [[...head, head[0]].map(ll)] } },
  ];
  const at = pointAt(route, s);
  features.push({ type: 'Feature', properties: { part: 'spot', score }, geometry: { type: 'Point', coordinates: ll(at) } });
  if (score >= 0.4) {
    // A thin standing ring, drawn as a 3D wall: outer edge one way round, inner edge the other.
    const ring = (r: number) => Array.from({ length: 33 }, (_, i) => ll(offset(at, (i * 360) / 32, r)));
    features.push({
      type: 'Feature',
      properties: { part: 'ring' },
      geometry: { type: 'Polygon', coordinates: [ring(17), ring(15.8).reverse()] },
    });
  }
  return { type: 'FeatureCollection', features };
}

/** The part of the route still ahead of you. */
export function ahead(route: Route, along: number): LatLon[] {
  return slice(route, along, route.lengthM);
}
