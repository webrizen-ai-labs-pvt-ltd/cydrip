// Roads near you, collected from the map's own vector tiles as it draws them, for live road snapping
// (snap.ts). Kept in memory only and pruned as you move: nothing is downloaded for this and nothing
// leaves the phone.
import type { Road, RoadKind } from './snap';

type Feature = {
  geometry?: { type: string; coordinates?: unknown } | null;
  properties?: Record<string, unknown> | null;
};

const MAX_ROADS = 1200;
const roads = new Map<string, Road & { lat: number; lon: number }>();
let version = 0;

/** Goes up whenever new roads arrive, so work that depends on them knows to redo it. */
export const roadsVersion = () => version;

/** The OpenMapTiles road class to the kinds snapping knows. */
function kindOf(cls: unknown): RoadKind | null {
  switch (cls) {
    case 'motorway':
    case 'trunk':
    case 'primary':
    case 'secondary':
    case 'tertiary':
      return 'major';
    case 'minor':
    case 'service':
      return 'minor';
    case 'path':
    case 'track':
      return 'path';
    case 'rail':
    case 'transit':
      return 'rail';
    default:
      return null;
  }
}

function add(kind: RoadKind, line: number[][], oneway: number) {
  if (line.length < 2) return;
  const pts = line.map(([lon, lat]) => [lat, lon] as [number, number]);
  // Tiles cut roads at their edges and the same piece comes back on every query: key by its ends.
  const a = pts[0];
  const b = pts[pts.length - 1];
  const key = `${kind}:${a[0].toFixed(6)},${a[1].toFixed(6)}:${b[0].toFixed(6)},${b[1].toFixed(6)}:${pts.length}`;
  if (roads.has(key)) return;
  version++;
  const mid = pts[Math.floor(pts.length / 2)];
  roads.set(key, { kind, pts, oneway, lat: mid[0], lon: mid[1] });
}

/** Adds road features returned by the map's queryRenderedFeatures. */
export function addRoadFeatures(features: Feature[]) {
  for (const f of features) {
    const kind = kindOf(f.properties?.class);
    const g = f.geometry;
    if (!kind || !g) continue;
    const oneway = Number(f.properties?.oneway) || 0;
    if (g.type === 'LineString') add(kind, g.coordinates as number[][], oneway);
    else if (g.type === 'MultiLineString') for (const l of g.coordinates as number[][][]) add(kind, l, oneway);
  }
  if (roads.size > MAX_ROADS) {
    // Oldest first: a Map keeps insertion order.
    const extra = roads.size - MAX_ROADS;
    let i = 0;
    for (const k of roads.keys()) {
      if (i++ >= extra) break;
      roads.delete(k);
    }
  }
}

/** Roads with any part within about `radius` metres of a point. */
export function roadsNear(lat: number, lon: number, radius = 120): Road[] {
  const kx = 111320 * Math.cos((lat * Math.PI) / 180);
  const out: Road[] = [];
  for (const r of roads.values()) {
    // Cheap test on the road's middle first; long roads are checked point by point.
    let near = Math.hypot((r.lon - lon) * kx, (r.lat - lat) * 110540) < radius + 400;
    if (near) {
      near = false;
      for (let i = 0; i < r.pts.length - 1 && !near; i++) {
        const [la, lo] = r.pts[i];
        const [lb, lob] = r.pts[i + 1];
        const minX = Math.min(lo, lob) * kx;
        const maxX = Math.max(lo, lob) * kx;
        const minY = Math.min(la, lb) * 110540;
        const maxY = Math.max(la, lb) * 110540;
        const x = lon * kx;
        const y = lat * 110540;
        near = x > minX - radius && x < maxX + radius && y > minY - radius && y < maxY + radius;
      }
    }
    if (near) out.push(r);
  }
  return out;
}

/** The map's layers that hold roads and rails, for queryRenderedFeatures. */
export const ROAD_LAYERS = ['roads-major', 'roads-minor', 'roads-path', 'rail'];
