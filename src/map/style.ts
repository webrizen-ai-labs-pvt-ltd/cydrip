// CyDrip's own map, drawn from free OpenStreetMap vector tiles served by OpenFreeMap (no API key, no
// account), in day and night colours to match the app. Quiet streets and soft 3D buildings, and
// nothing blue except your route.
import type { StyleSpecification } from '@maplibre/maplibre-react-native';

import { colors, scheme } from '@/theme';

const SOURCE = 'openmaptiles';

/** Map colours for day and night, tuned to sit behind the app's own day and night themes. */
const MAP = {
  light: {
    ground: '#ECEFF4', park: '#D6EBDC', green: '#E0EEE2', water: '#BBD8F2',
    major: '#FFFFFF', minor: '#FFFFFF', path: '#C9D0DB', rail: '#AEB6C3',
    building: '#D9DEE7', buildingTall: '#F3F5F9', buildingOpacity: 0.9, light: 0.3,
  },
  dark: {
    ground: '#0A0F1A', park: '#0D1918', green: '#0C1517', water: '#0E1C31',
    major: '#2E3B52', minor: '#1F2839', path: '#283248', rail: '#30364A',
    building: '#141C2C', buildingTall: '#26324A', buildingOpacity: 0.88, light: 0.42,
  },
};

const isClass = (...classes: string[]) => ['match', ['get', 'class'], classes, true, false] as const;

/** Line width that doubles per zoom level, like real streets. */
const width = (base: number) =>
  ['interpolate', ['exponential', 2], ['zoom'], 12, base * 0.25, 16, base * 2, 19, base * 12] as const;

/** The map style for the active theme. */
export function mapStyle(): StyleSpecification {
  const m = MAP[scheme()];
  return {
  version: 8,
  name: 'CyDrip',
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {
    [SOURCE]: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' },
  },
  // Light from high up and to the left of the view, so building faces facing you are shaded apart.
  light: { anchor: 'viewport', color: '#ffffff', intensity: m.light, position: [1.15, 210, 35] },
  layers: [
    { id: 'ground', type: 'background', paint: { 'background-color': m.ground } },
    {
      id: 'park',
      type: 'fill',
      source: SOURCE,
      'source-layer': 'park',
      paint: { 'fill-color': m.park },
    },
    {
      id: 'green',
      type: 'fill',
      source: SOURCE,
      'source-layer': 'landcover',
      filter: isClass('grass', 'wood', 'farmland') as never,
      paint: { 'fill-color': m.green },
    },
    {
      id: 'water',
      type: 'fill',
      source: SOURCE,
      'source-layer': 'water',
      paint: { 'fill-color': m.water },
    },
    {
      id: 'roads-path',
      type: 'line',
      source: SOURCE,
      'source-layer': 'transportation',
      filter: isClass('path', 'track') as never,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': m.path, 'line-width': width(0.6) as never, 'line-dasharray': [2, 1.5] },
    },
    {
      id: 'roads-minor',
      type: 'line',
      source: SOURCE,
      'source-layer': 'transportation',
      filter: isClass('minor', 'service') as never,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': m.minor, 'line-width': width(1.4) as never },
    },
    {
      id: 'roads-major',
      type: 'line',
      source: SOURCE,
      'source-layer': 'transportation',
      filter: isClass('motorway', 'trunk', 'primary', 'secondary', 'tertiary') as never,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': m.major, 'line-width': width(2.2) as never },
    },
    {
      // Drawn faintly, and also what road snapping uses to keep a train on its line.
      id: 'rail',
      type: 'line',
      source: SOURCE,
      'source-layer': 'transportation',
      filter: isClass('rail', 'transit') as never,
      paint: { 'line-color': m.rail, 'line-width': width(0.7) as never, 'line-dasharray': [3, 2] },
    },
    {
      // Buildings rise out of the ground as the camera closes in (zoom 15 to 16.6), so they grow up
      // around you when the view zooms into a junction. Taller ones are lighter, catching more sky.
      id: 'buildings',
      type: 'fill-extrusion',
      source: SOURCE,
      'source-layer': 'building',
      minzoom: 14.5,
      filter: ['!', ['has', 'hide_3d']] as never,
      paint: {
        'fill-extrusion-color': [
          'interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 6],
          0, m.building, 40, m.buildingTall,
        ] as never,
        'fill-extrusion-height': [
          'interpolate', ['linear'], ['zoom'],
          15, 0, 16.6, ['coalesce', ['get', 'render_height'], 6],
        ] as never,
        'fill-extrusion-base': [
          'interpolate', ['linear'], ['zoom'],
          15, 0, 16.6, ['coalesce', ['get', 'render_min_height'], 0],
        ] as never,
        'fill-extrusion-opacity': m.buildingOpacity,
        'fill-extrusion-vertical-gradient': true,
      },
    },
    {
      id: 'street-names',
      type: 'symbol',
      source: SOURCE,
      'source-layer': 'transportation_name',
      minzoom: 14,
      layout: {
        'symbol-placement': 'line',
        'text-field': ['coalesce', ['get', 'name_en'], ['get', 'name']] as never,
        'text-font': ['Noto Sans Regular'],
        'text-size': 12,
        'text-max-angle': 30,
      },
      paint: { 'text-color': colors.fog, 'text-halo-color': colors.ink, 'text-halo-width': 1.5 },
    },
  ],
  };
}

/** Paint for the route line and its glow, shared by native and web. */
export const routeGlow = () =>
  ({
    'line-color': colors.lane,
    'line-opacity': scheme() === 'light' ? 0.18 : 0.25,
    'line-blur': 4,
    'line-width': ['interpolate', ['exponential', 2], ['zoom'], 12, 6, 17, 22, 19, 60],
  }) as const;

export const routeLine = () =>
  ({
    'line-color': colors.lane,
    'line-width': ['interpolate', ['exponential', 2], ['zoom'], 12, 2.5, 17, 7, 19, 20],
  }) as const;

/** The planned route you've already passed: quiet and neutral. */
export const planLine = () =>
  ({
    'line-color': colors.paper,
    'line-opacity': scheme() === 'light' ? 0.22 : 0.35,
    'line-width': ['interpolate', ['exponential', 2], ['zoom'], 12, 3, 17, 9, 19, 26],
  }) as const;

/** The planned route still ahead: your route's blue with a crisp edge and a soft glow under it. */
export const aheadGlow = () =>
  ({
    'line-color': colors.lane,
    'line-opacity': scheme() === 'light' ? 0.22 : 0.32,
    'line-blur': 6,
    'line-width': ['interpolate', ['exponential', 2], ['zoom'], 12, 10, 17, 30, 19, 80],
  }) as const;

export const aheadCasing = () =>
  ({
    'line-color': scheme() === 'light' ? '#1A3FA8' : '#0B1A3D',
    'line-width': ['interpolate', ['exponential', 2], ['zoom'], 12, 4.5, 17, 13, 19, 36],
  }) as const;

export const aheadLine = () =>
  ({
    'line-color': colors.lane,
    'line-width': ['interpolate', ['exponential', 2], ['zoom'], 12, 3, 17, 9, 19, 26],
  }) as const;

/**
 * The next turn painted on the road (see director.ts turnMarks): a white arrow with a dark edge, a
 * glow on the junction, and for junctions that are easy to get wrong a standing ring of light.
 */
export const turnPaint = () => {
  const edge = scheme() === 'light' ? '#0C1426' : '#05080F';
  const w = (base: number) => ['interpolate', ['exponential', 2], ['zoom'], 15, base * 0.4, 18, base * 1.6, 20, base * 6.4];
  return {
    shaftCasing: { 'line-color': edge, 'line-width': w(11), 'line-opacity': 0.85 },
    shaft: { 'line-color': '#FFFFFF', 'line-width': w(7) },
    head: { 'fill-color': '#FFFFFF', 'fill-antialias': true },
    headEdge: { 'line-color': edge, 'line-width': w(1.6), 'line-opacity': 0.85 },
    spot: {
      'circle-color': colors.accent,
      'circle-blur': 1,
      'circle-opacity': ['interpolate', ['linear'], ['get', 'score'], 0, 0.25, 1, 0.6],
      'circle-radius': w(26),
      'circle-pitch-alignment': 'map',
    },
    ring: {
      'fill-extrusion-color': colors.accent,
      'fill-extrusion-height': 7,
      'fill-extrusion-base': 0,
      'fill-extrusion-opacity': 0.55,
      'fill-extrusion-vertical-gradient': true,
    },
  } as const;
};

export const ROUTE_LAYOUT = { 'line-cap': 'round', 'line-join': 'round' } as const;

/** Chase-camera framing before the camera director has a fix to work from. */
export const FOLLOW = { zoom: 17.2, pitch: 55 };

export const ATTRIBUTION = 'OpenFreeMap  © OpenMapTiles  © OpenStreetMap contributors';

export type Track = [number, number][]; // [lat, lon]

export function routeGeoJSON(track: Track): GeoJSON.Feature<GeoJSON.LineString> {
  return {
    type: 'Feature',
    properties: {},
    geometry: { type: 'LineString', coordinates: track.map(([lat, lon]) => [lon, lat]) },
  };
}

/** [west, south, east, north] around one or more tracks. */
export function trackBounds(...tracks: Track[]): [number, number, number, number] {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const [lat, lon] of tracks.flat()) {
    w = Math.min(w, lon);
    e = Math.max(e, lon);
    s = Math.min(s, lat);
    n = Math.max(n, lat);
  }
  return [w, s, e, n];
}

/**
 * Where you'll be a moment from now: the chase camera aims here and glides there over the same time,
 * so between once-a-second GPS fixes the view keeps moving at your speed instead of stopping and
 * jumping.
 */
export function leadPoint(lat: number, lon: number, heading: number | null, speed = 0, seconds = 1) {
  if (heading == null || speed < 0.8) return { lat, lon };
  const h = (heading * Math.PI) / 180;
  const m = speed * seconds;
  return {
    lat: lat + (m * Math.cos(h)) / 110540,
    lon: lon + (m * Math.sin(h)) / (111320 * Math.cos((lat * Math.PI) / 180)),
  };
}

/** Where the chase camera keeps you on screen: centred, 70% of the way down. */
export const FOLLOW_AT = 0.7;
