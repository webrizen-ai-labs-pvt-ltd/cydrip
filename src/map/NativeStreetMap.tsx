// Native 3D street map (Android/iOS) using MapLibre. Loaded only via StreetMap.tsx when the native
// module is present; the web build uses StreetMap.web.tsx.
//
// While chasing you, the camera aims a second ahead of your last fix and glides there over a second, so
// the view moves smoothly at your speed between GPS fixes. Your arrow is drawn at the fixed spot the
// camera keeps you in, so it never jumps. The map also hands the roads it draws around you to road
// snapping (lib/roads.ts).
import { Camera, GeoJSONSource, Layer, Map, type MapRef, Marker } from '@maplibre/maplibre-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { addRoadFeatures, ROAD_LAYERS } from '@/lib/roads';
import { colors, fonts, themed } from '@/theme';
import { DestPin } from './DestPin';
import { YouArrow } from './YouArrow';
import {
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
} from './style';
import type { StreetMapProps } from './types';

const ARROW = 36;

export function NativeStreetMap({ track, plan, follow, overview, interactive = false, dimmed, style }: StreetMapProps) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const map = useRef<MapRef>(null);
  const lastQuery = useRef(0);
  const route = useMemo(() => routeGeoJSON(track), [track]);
  // Built once: the app is redrawn from scratch when day turns to night.
  const paint = useMemo(() => ({ style: mapStyle(), plan: planLine(), glow: routeGlow(), line: routeLine() }), []);
  const planned = useMemo(() => (plan && plan.length > 1 ? routeGeoJSON(plan) : null), [plan]);
  const dest = plan && plan.length > 1 ? plan[plan.length - 1] : null;
  const lat = follow?.lat;
  const lon = follow?.lon;
  const chasing = follow != null && !overview;
  const bounds = useMemo(() => {
    const all = [...(plan ?? []), ...track, ...(lat != null && lon != null ? [[lat, lon] as [number, number]] : [])];
    return all.length > 1 ? trackBounds(all) : null;
    // Overview reframes as you move only when the route changes, not every fix.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, track, overview ? null : lat, overview ? null : lon]);

  // Collect the roads drawn around you for snapping, at most every 1.5 s.
  useEffect(() => {
    if (!chasing || !size.width) return;
    const now = Date.now();
    if (now - lastQuery.current < 1500) return;
    lastQuery.current = now;
    const x = size.width / 2;
    const y = size.height * FOLLOW_AT;
    map.current
      ?.queryRenderedFeatures(
        [
          [Math.max(0, x - 180), Math.max(0, y - 220)],
          [Math.min(size.width, x + 180), Math.min(size.height, y + 140)],
        ],
        { layers: ROAD_LAYERS },
      )
      .then(addRoadFeatures)
      .catch(() => {});
  }, [chasing, lat, lon, size]);

  // Chase: aim where you'll be in a second and glide there in a second, so motion never stops between
  // fixes. You sit 70% of the way down the view so most of the screen shows what's ahead.
  const lead = follow ? leadPoint(follow.lat, follow.lon, follow.heading, follow.speed) : null;
  const camera =
    chasing && lead
      ? {
          center: [lead.lon, lead.lat] as [number, number],
          zoom: FOLLOW.zoom,
          pitch: FOLLOW.pitch,
          bearing: follow.heading ?? 0,
          padding: { top: size.height * (FOLLOW_AT - 0.5) * 2, bottom: 0, left: 0, right: 0 },
          duration: 1000,
          easing: 'linear' as const,
        }
      : bounds
        ? { bounds, padding: { top: 56, bottom: 48, left: 40, right: 40 }, pitch: overview ? 30 : 40, bearing: 0, duration: 600 }
        : null;

  return (
    <View style={[styles.wrap, style]} onLayout={(e) => setSize(e.nativeEvent.layout)}>
      <Map
        ref={map}
        style={StyleSheet.absoluteFill}
        mapStyle={paint.style}
        dragPan={interactive}
        touchZoom={interactive}
        doubleTapZoom={interactive}
        doubleTapHoldZoom={interactive}
        touchRotate={interactive}
        touchPitch={interactive}
        logo={false}
        compass={false}
        attribution={false}
      >
        {camera ? <Camera {...camera} /> : null}
        {planned ? (
          <GeoJSONSource id="plan" data={planned}>
            <Layer id="plan-line" type="line" layout={ROUTE_LAYOUT} paint={paint.plan as never} />
          </GeoJSONSource>
        ) : null}
        {track.length > 1 ? (
          <GeoJSONSource id="route" data={route}>
            <Layer id="route-glow" type="line" layout={ROUTE_LAYOUT} paint={paint.glow as never} />
            <Layer id="route-line" type="line" layout={ROUTE_LAYOUT} paint={paint.line as never} />
          </GeoJSONSource>
        ) : null}
        {dest ? (
          <Marker lngLat={[dest[1], dest[0]]} anchor="center">
            <DestPin />
          </Marker>
        ) : null}
        {follow && !chasing ? (
          <Marker lngLat={[follow.lon, follow.lat]} anchor="center">
            <YouArrow />
          </Marker>
        ) : null}
      </Map>
      {chasing && size.height ? (
        <View
          pointerEvents="none"
          style={[styles.you, { left: size.width / 2 - ARROW / 2, top: size.height * FOLLOW_AT - ARROW / 2 }]}
        >
          <YouArrow />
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
  you: { position: 'absolute', width: ARROW, height: ARROW, alignItems: 'center', justifyContent: 'center' },
  dim: { backgroundColor: colors.ink, opacity: 0.45 },
  credit: { position: 'absolute', left: 8, bottom: 6, color: colors.fog, fontFamily: fonts.body, fontSize: 10, opacity: 0.8 },
}));
