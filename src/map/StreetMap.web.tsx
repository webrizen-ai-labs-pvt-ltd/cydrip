// Browser version of the 3D street map (for `expo start --web` previews), using maplibre-gl.
// Same style, route paint and camera as the native map, including the gliding chase camera and the
// camera director's turns, the fixed 3D arrow, the turn drawn on the road, and handing the drawn
// roads to road snapping.
import 'maplibre-gl/dist/maplibre-gl.css';

import { type GeoJSONSource, Map as MapLibreMap, Marker } from 'maplibre-gl';
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { addRoadFeatures, ROAD_LAYERS } from '@/lib/roads';
import { colors, fonts, themed } from '@/theme';
import { Atmosphere } from './Atmosphere';
import { DEST_PIN_SVG } from './DestPin';
import {
  aheadCasing,
  aheadGlow,
  aheadLine,
  ATTRIBUTION,
  FOLLOW,
  FOLLOW_AT,
  leadPoint,
  mapStyle,
  planLine,
  routeGlow,
  ROUTE_LAYOUT,
  routeLine,
  routeGeoJSON,
  trackBounds,
  turnPaint,
} from './style';
import type { StreetMapProps } from './types';
import { metresPerPoint, useDirector } from './useDirector';
import { arrowSvg, ARROW_BOX, YouArrow } from './YouArrow';

const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
const lineOrEmpty = (t: [number, number][] | null | undefined) => (t && t.length > 1 ? routeGeoJSON(t) : EMPTY);
const part = (name: string) => ['==', ['get', 'part'], name] as never;

export function StreetMap({ track, plan, follow, nav, accuracy, overview, interactive = false, dimmed, style }: StreetMapProps) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markerRef = useRef<Marker | null>(null);
  const destRef = useRef<Marker | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [height, setHeight] = useState(0);
  const route = useMemo(() => routeGeoJSON(track), [track]);
  const planned = useMemo(() => routeGeoJSON(plan ?? []), [plan]);
  const chasing = follow != null && !overview;
  const { shot, marks, ahead } = useDirector({ follow, nav, height, active: chasing });
  const aheadData = useMemo(() => lineOrEmpty(ahead ?? plan), [ahead, plan]);

  useEffect(() => {
    if (!container.current) return;
    const map = new MapLibreMap({
      container: container.current,
      style: mapStyle() as never, // same spec, typed by the native package
      interactive,
      attributionControl: false,
      center: follow ? [follow.lon, follow.lat] : [0, 0],
      zoom: follow ? FOLLOW.zoom : 2,
      pitch: follow ? FOLLOW.pitch : 0,
      maxPitch: 70,
    });
    map.on('load', () => {
      const t = turnPaint();
      map.addSource('plan', { type: 'geojson', data: routeGeoJSON([]) });
      map.addLayer({ id: 'plan-line', type: 'line', source: 'plan', layout: ROUTE_LAYOUT, paint: planLine() as never });
      map.addSource('turn', { type: 'geojson', data: EMPTY });
      map.addLayer({ id: 'turn-spot', type: 'circle', source: 'turn', filter: part('spot'), paint: t.spot as never });
      map.addSource('ahead', { type: 'geojson', data: EMPTY });
      map.addLayer({ id: 'ahead-glow', type: 'line', source: 'ahead', layout: ROUTE_LAYOUT, paint: aheadGlow() as never });
      map.addLayer({ id: 'ahead-casing', type: 'line', source: 'ahead', layout: ROUTE_LAYOUT, paint: aheadCasing() as never });
      map.addLayer({ id: 'ahead-line', type: 'line', source: 'ahead', layout: ROUTE_LAYOUT, paint: aheadLine() as never });
      map.addSource('route', { type: 'geojson', data: routeGeoJSON([]) });
      map.addLayer({ id: 'route-glow', type: 'line', source: 'route', layout: ROUTE_LAYOUT, paint: routeGlow() as never });
      map.addLayer({ id: 'route-line', type: 'line', source: 'route', layout: ROUTE_LAYOUT, paint: routeLine() as never });
      map.addLayer({ id: 'turn-shaft-casing', type: 'line', source: 'turn', layout: ROUTE_LAYOUT, filter: part('shaft'), paint: t.shaftCasing as never });
      map.addLayer({ id: 'turn-head-edge', type: 'line', source: 'turn', layout: ROUTE_LAYOUT, filter: part('head'), paint: t.headEdge as never });
      map.addLayer({ id: 'turn-shaft', type: 'line', source: 'turn', layout: ROUTE_LAYOUT, filter: part('shaft'), paint: t.shaft as never });
      map.addLayer({ id: 'turn-head', type: 'fill', source: 'turn', filter: part('head'), paint: t.head as never });
      map.addLayer({ id: 'turn-ring', type: 'fill-extrusion', source: 'turn', filter: part('ring'), paint: t.ring as never });
      setLoaded(true);
    });
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
    };
    // The map is created once; later prop changes are applied by the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!loaded) return;
    (mapRef.current?.getSource('route') as GeoJSONSource | undefined)?.setData(route);
  }, [route, loaded]);

  useEffect(() => {
    if (!loaded) return;
    (mapRef.current?.getSource('ahead') as GeoJSONSource | undefined)?.setData(aheadData);
  }, [aheadData, loaded]);

  useEffect(() => {
    if (!loaded) return;
    (mapRef.current?.getSource('turn') as GeoJSONSource | undefined)?.setData(marks ?? EMPTY);
  }, [marks, loaded]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded) return;
    (map.getSource('plan') as GeoJSONSource | undefined)?.setData(planned);
    const end = plan && plan.length > 1 ? plan[plan.length - 1] : null;
    if (!end) {
      destRef.current?.remove();
      destRef.current = null;
    } else if (destRef.current) destRef.current.setLngLat([end[1], end[0]]);
    else {
      const el = document.createElement('div');
      el.innerHTML = DEST_PIN_SVG;
      destRef.current = new Marker({ element: el }).setLngLat([end[1], end[0]]).addTo(map);
    }
  }, [planned, plan, loaded]);

  const lat = follow?.lat;
  const lon = follow?.lon;
  const heading = follow?.heading ?? 0;
  const speed = follow?.speed ?? 0;
  const zoom = shot?.zoom ?? FOLLOW.zoom;
  const pitch = shot?.pitch ?? FOLLOW.pitch;
  const bearing = shot?.bearing ?? heading;
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded) return;
    const framed = [...(plan ?? []), ...track, ...(lat != null && lon != null ? [[lat, lon] as [number, number]] : [])];
    if (overview && framed.length > 1) {
      // The chase camera's padding sticks to the map and would add to this one: clear it first.
      map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
      map.fitBounds(trackBounds(framed), {
        padding: { top: 56, bottom: 48, left: 40, right: 40 },
        pitch: 30,
        bearing: 0,
        duration: 600,
      });
    } else if (lat != null && lon != null) {
      // Aim a second ahead and glide there in a second, so the view never stops between fixes.
      const lead = leadPoint(lat, lon, follow?.heading ?? null, speed);
      map.easeTo({
        center: [lead.lon, lead.lat],
        zoom,
        pitch,
        bearing,
        padding: { top: map.getContainer().clientHeight * (FOLLOW_AT - 0.5) * 2, bottom: 0, left: 0, right: 0 },
        duration: 1000,
        easing: (t: number) => t,
      });
      // Collect the roads drawn around you for snapping.
      const el = map.getContainer();
      const x = el.clientWidth / 2;
      const y = el.clientHeight * FOLLOW_AT;
      try {
        addRoadFeatures(
          map.queryRenderedFeatures(
            [
              [Math.max(0, x - 220), Math.max(0, el.clientHeight * 0.12)],
              [Math.min(el.clientWidth, x + 220), Math.min(el.clientHeight, y + 140)],
            ],
            { layers: ROAD_LAYERS },
          ) as never,
        );
      } catch {
        // The style may still be loading.
      }
    } else if (framed.length > 1) {
      map.fitBounds(trackBounds(framed), { padding: { top: 48, bottom: 48, left: 32, right: 32 }, pitch: 40, duration: 0 });
    }
    // In overview, moving doesn't reframe: only a new route or switching views does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overview ? null : lat, overview ? null : lon, overview ? null : heading, loaded, track, plan, overview, zoom, pitch, bearing]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded || lat == null || lon == null || chasing) {
      markerRef.current?.remove();
      markerRef.current = null;
      return;
    }
    if (!markerRef.current) {
      const el = document.createElement('div');
      el.innerHTML = arrowSvg(32);
      markerRef.current = new Marker({ element: el, rotationAlignment: 'viewport' }).setLngLat([lon, lat]).addTo(map);
    } else markerRef.current.setLngLat([lon, lat]);
  }, [lat, lon, loaded, chasing]);

  const weak = accuracy != null && accuracy > 30;
  return (
    <View style={[styles.wrap, style]} onLayout={(e) => setHeight(e.nativeEvent.layout.height)}>
      <div ref={container} style={{ position: 'absolute', inset: 0 }} />
      {chasing ? <Atmosphere pitch={pitch} /> : null}
      {chasing ? (
        <View
          pointerEvents="none"
          style={{ position: 'absolute', left: '50%', top: `${FOLLOW_AT * 100}%`, marginLeft: -ARROW_BOX / 2, marginTop: -ARROW_BOX / 2 }}
        >
          <YouArrow
            tilt={pitch}
            turn={follow?.heading != null ? follow.heading - bearing : 0}
            speed={speed}
            weak={weak}
            accuracyPx={weak && lat != null ? accuracy! / metresPerPoint(lat, zoom) : 0}
          />
        </View>
      ) : null}
      {dimmed ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.dim]} /> : null}
      {/* OpenStreetMap's licence requires this credit to stay visible. */}
      <Text style={styles.credit} pointerEvents="none">
        {ATTRIBUTION}
      </Text>
    </View>
  );
}

const styles = themed(() => ({
  wrap: { flex: 1, alignSelf: 'stretch', minHeight: 160, backgroundColor: colors.ink, overflow: 'hidden' },
  dim: { backgroundColor: colors.ink, opacity: 0.45 },
  credit: { position: 'absolute', left: 8, bottom: 6, color: colors.fog, fontFamily: fonts.body, fontSize: 10, opacity: 0.8 },
}));
